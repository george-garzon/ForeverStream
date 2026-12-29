import { spawn, type ChildProcess } from "node:child_process";
import { randomUUID } from "node:crypto";
import http from "node:http";
import type { AddressInfo } from "node:net";
import type { Env } from "./config.js";
import { killTree } from "./proc.js";

/**
 * Plays YouTube videos without saving them. yt-dlp finds the addresses of a video's picture and sound, and
 * ffmpeg reads them through a small relay on this computer. The relay is there because YouTube slows down
 * long reads and its addresses stop working after about 6 hours: it asks for one piece at a time, and gets
 * new addresses when the old ones run out, so ffmpeg sees two ordinary files.
 */

/** gone: the video itself can't be played. later: not ready yet. down: YouTube can't be reached or refuses us. */
export type YouTubeProblem = "gone" | "later" | "down";

export class YouTubeError extends Error {
  constructor(public kind: YouTubeProblem, message: string) {
    super(message);
  }
}

/** What to fetch. Files sent as they are have to be in the formats that streaming sites take. */
export interface Profile {
  height: number;
  copy: boolean;
}

interface Track {
  url: string;
  headers: Record<string, string>;
  formatId: string;
}

interface Video {
  title: string;
  durationSec: number;
  date: string | null;
  tracks: Track[]; // picture then sound, or one with both
  expiresAt: number;
}

export interface Listed {
  id: string;
  title: string;
  durationSec: number;
  date: string | null;
}

/** An opened video: addresses ffmpeg can read until `close`. `audio` is null when `video` has the sound too. */
export interface Opened {
  video: string;
  audio: string | null;
  close: () => void;
}

const FIRST_PIECE = 1 << 20; // small, so a video starts quickly
const PIECE = 8 << 20;
const RETRY_WAITS_MS = [500, 1000, 2000, 4000, 8000];
const PREPARE_AGAIN_MS = 5 * 60_000;
const EXPIRY_MARGIN_MS = 10 * 60_000;

const isYouTube = (u: URL) => /(^|\.)(youtube\.com|youtube-nocookie\.com|youtu\.be)$/i.test(u.hostname);

function parse(link: string): URL | null {
  try {
    const u = new URL(link);
    return ["http:", "https:"].includes(u.protocol) && isYouTube(u) ? u : null;
  } catch {
    return null;
  }
}

/** The video a YouTube link points at, or null when it isn't a link to one video. */
export function youtubeId(link: string): string | null {
  const u = parse(link);
  if (!u) return null;
  const id = /(^|\.)youtu\.be$/i.test(u.hostname)
    ? u.pathname.slice(1).split("/")[0]
    : u.searchParams.get("v") ?? /^\/(?:live|shorts|embed|v)\/([^/]+)/.exec(u.pathname)?.[1];
  return id && /^[\w-]{11}$/.test(id) ? id : null;
}

export const watchUrl = (id: string) => `https://www.youtube.com/watch?v=${id}`;

/** The address to list a playlist or channel from. A channel's front page becomes its Videos tab. */
export function listUrl(link: string): string | null {
  const u = parse(link);
  if (!u) return null;
  const list = u.searchParams.get("list");
  if (list) return `https://www.youtube.com/playlist?list=${encodeURIComponent(list)}`;
  // A link to one video, even a mistyped one, isn't a page of videos.
  if (/youtu\.be$/i.test(u.hostname) || /^\/(watch|live\/|shorts\/|embed\/|v\/)/.test(u.pathname)) return null;
  if (/^\/(@[^/]+|(channel|c|user)\/[^/]+)\/?$/.test(u.pathname)) return `https://www.youtube.com${u.pathname.replace(/\/$/, "")}/videos`;
  return u.pathname.length > 1 ? `https://www.youtube.com${u.pathname}` : null;
}

/** Turns yt-dlp's error into what to do about it and a sentence for the dashboard. */
export function explainYouTube(stderr: string): YouTubeError {
  const line = stderr.split("\n").filter((l) => l.startsWith("ERROR")).pop() ?? stderr.trim().split("\n").pop() ?? "";
  // Checked first: when YouTube limits a computer it can also call the video "unavailable".
  if (/not a bot|try again later|rate.?limit|HTTP Error (403|429)/i.test(line)) return new YouTubeError("down", "YouTube is refusing requests from this computer right now");
  if (/private video/i.test(line)) return new YouTubeError("gone", "This video is private on YouTube");
  if (/members.only|join this channel/i.test(line)) return new YouTubeError("gone", "This video is for channel members only");
  if (/confirm your age|age.restricted/i.test(line)) return new YouTubeError("gone", "This video is age-restricted, so it can't be streamed without signing in");
  if (/in your country|geo.?restrict/i.test(line)) return new YouTubeError("gone", "This video isn't available in your country");
  if (/video unavailable|has been removed|no longer available|been terminated|is not available|requires payment/i.test(line) && !/requested format/i.test(line)) {
    return new YouTubeError("gone", "This video isn't available on YouTube any more");
  }
  if (/requested format is not available|will begin in|premieres in|currently live|being processed/i.test(line)) return new YouTubeError("later", "YouTube hasn't finished preparing this video");
  return new YouTubeError("down", "YouTube can't be reached right now");
}

const isoDate = (seconds: unknown) => (typeof seconds === "number" && seconds > 0 ? new Date(seconds * 1000).toISOString() : null);
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

export class YouTube {
  private videos = new Map<string, Video>();
  /** When to try preparing a video again after it failed, by id. */
  private notBefore = new Map<string, number>();
  private finding = new Map<string, Promise<Video>>();
  private children = new Set<ChildProcess>();
  private open_ = new Map<string, { id: string; profile: Profile; tracks: Array<Track & { size: number | null }> }>();
  private server: http.Server | null = null;
  private listening: Promise<number> | null = null;
  private closed = false;
  /** Exposed for tests. */
  pictures = "https://i.ytimg.com";

  constructor(private env: Pick<Env, "ytdlp" | "ytdlpElectron">) {}

  /** Look a video up ahead of time, so it starts without a pause. Cheap to call often: it only asks YouTube when needed. */
  prepare(id: string, profile: Profile): void {
    if (Date.now() < (this.notBefore.get(id) ?? 0)) return;
    this.find(id, profile).then(
      () => this.notBefore.delete(id),
      () => this.notBefore.set(id, Date.now() + PREPARE_AGAIN_MS), // reported if it still fails when it's due to play
    );
  }

  /** Look the video up again next time, because what we have stopped working. */
  forget(id: string): void {
    for (const key of this.videos.keys()) if (key.startsWith(`${id}|`)) this.videos.delete(key);
  }

  async details(id: string, profile: Profile): Promise<Listed> {
    const v = await this.find(id, profile);
    return { id, title: v.title, durationSec: v.durationSec, date: v.date };
  }

  /** Make a video readable by ffmpeg. */
  async open(id: string, profile: Profile): Promise<Opened> {
    const video = await this.find(id, profile);
    const port = await this.listen();
    const token = randomUUID();
    this.open_.set(token, { id, profile, tracks: video.tracks.map((t) => ({ ...t, size: null })) });
    const at = (n: number) => `http://127.0.0.1:${port}/${token}/${n}`;
    return { video: at(0), audio: video.tracks.length > 1 ? at(1) : null, close: () => void this.open_.delete(token) };
  }

  /** The first `max` videos of a playlist or channel page, in its order. Live, upcoming and hidden ones are left out. */
  async list(url: string, max: number): Promise<Listed[]> {
    const res = await this.ytdlp(["--flat-playlist", "--extractor-args", "youtubetab:approximate_date", "--playlist-end", String(max), "-J", "--", url], 5 * 60_000);
    if (res.code !== 0) throw explainYouTube(res.stderr);
    const entries = (JSON.parse(res.stdout) as { entries?: any[] }).entries ?? [];
    return entries
      .filter((e) => /^[\w-]{11}$/.test(e?.id) && e.duration > 0 && !["is_live", "is_upcoming"].includes(e.live_status))
      .map((e) => ({ id: e.id, title: String(e.title ?? e.id).slice(0, 200), durationSec: Math.floor(e.duration), date: isoDate(e.timestamp) }));
  }

  /** YouTube's own picture for a video: the large one, or the small one every video has. */
  async thumbnail(id: string): Promise<Buffer | null> {
    for (const size of ["hq720", "mqdefault"]) {
      try {
        const res = await fetch(`${this.pictures}/vi/${id}/${size}.jpg`, { signal: AbortSignal.timeout(5000) });
        if (res.ok && res.headers.get("content-type")?.startsWith("image/")) return Buffer.from(await res.arrayBuffer());
        await res.body?.cancel();
      } catch {
        return null;
      }
    }
    return null;
  }

  close(): void {
    this.closed = true;
    for (const child of this.children) killTree(child, "SIGKILL");
    this.open_.clear();
    this.server?.close();
    this.server?.closeAllConnections();
    this.server = null;
  }

  private find(id: string, profile: Profile, fresh = false): Promise<Video> {
    const key = `${id}|${profile.height}|${profile.copy}`;
    const running = this.finding.get(key);
    if (running) return running;
    const known = this.videos.get(key);
    if (!fresh && known && Date.now() < known.expiresAt - EXPIRY_MARGIN_MS) return Promise.resolve(known);
    const job = this.lookUp(id, profile)
      .then((video) => {
        for (const [k, v] of this.videos) if (v.expiresAt < Date.now()) this.videos.delete(k);
        this.videos.set(key, video);
        return video;
      })
      .finally(() => this.finding.delete(key));
    this.finding.set(key, job);
    return job;
  }

  private async lookUp(id: string, { height, copy }: Profile): Promise<Video> {
    // Whole files only (https): playlists of segments can't be read a piece at a time.
    const format = copy
      ? `bv[vcodec^=avc1][height<=${height}][protocol=https]+ba[ext=m4a][protocol=https]/b[vcodec^=avc1][protocol=https]`
      : `bv[height<=${height}][protocol=https]+ba[protocol=https]/b[height<=${height}][protocol=https]`;
    const res = await this.ytdlp(["--no-playlist", "-f", format, "-J", "--", watchUrl(id)], 60_000);
    if (res.code !== 0) throw explainYouTube(res.stderr);
    const data = JSON.parse(res.stdout);
    if (data.live_status === "is_live" || data.live_status === "is_upcoming") throw new YouTubeError("later", "This video is still live on YouTube");
    const formats: any[] = data.requested_formats ?? [data];
    const expires = formats.map((f) => Number(/[?&/]expire[=/](\d+)/.exec(f.url)?.[1]) * 1000).filter(Boolean);
    return {
      title: String(data.title ?? id).slice(0, 200),
      durationSec: Math.floor(Number(data.duration) || 0),
      date: isoDate(data.release_timestamp ?? data.timestamp),
      tracks: formats.map((f) => ({ url: f.url, headers: f.http_headers ?? {}, formatId: String(f.format_id) })),
      expiresAt: expires.length ? Math.min(...expires) : Date.now() + 3600_000,
    };
  }

  private async ytdlp(args: string[], timeoutMs: number): Promise<{ code: number; stdout: string; stderr: string }> {
    // yt-dlp needs a JavaScript runtime for YouTube: the desktop app's own, or the Node this server runs on.
    const js = ["--js-runtimes", `node:${this.env.ytdlpElectron || process.execPath}`];
    const res = await this.exec([...js, ...args], timeoutMs);
    return /no such option: --js-runtimes/.test(res.stderr) ? this.exec(args, timeoutMs) : res; // an older yt-dlp
  }

  private exec(args: string[], timeoutMs: number): Promise<{ code: number; stdout: string; stderr: string }> {
    if (this.closed) return Promise.reject(new YouTubeError("down", "Stopped"));
    return new Promise((resolve, reject) => {
      const child = spawn(this.env.ytdlp, ["--ignore-config", "--no-warnings", ...args], {
        stdio: ["ignore", "pipe", "pipe"], windowsHide: true, detached: process.platform !== "win32",
        env: this.env.ytdlpElectron ? { ...process.env, ELECTRON_RUN_AS_NODE: "1" } : process.env,
      });
      this.children.add(child);
      const out: Buffer[] = [];
      let stderr = "";
      const timer = setTimeout(() => killTree(child, "SIGKILL"), timeoutMs);
      const done = () => {
        clearTimeout(timer);
        this.children.delete(child);
      };
      child.stdout.on("data", (d: Buffer) => out.push(d));
      child.stderr.on("data", (d: Buffer) => (stderr = (stderr + d).slice(-8000)));
      child.on("error", (err) => {
        done();
        reject(new YouTubeError("down", `Could not run yt-dlp (${err.message}). Install it or use the Docker image.`));
      });
      child.on("close", (code) => {
        done();
        resolve({ code: code ?? -1, stdout: Buffer.concat(out).toString("utf8"), stderr });
      });
    });
  }

  // ---------- The relay ----------
  private listen(): Promise<number> {
    this.listening ??= new Promise((resolve, reject) => {
      const server = http.createServer((req, res) => {
        this.serve(req, res).catch(() => res.destroy()); // ffmpeg stops, and the streamer decides what's next
      });
      this.server = server;
      server.on("error", reject);
      server.listen(0, "127.0.0.1", () => resolve((server.address() as AddressInfo).port));
    });
    return this.listening;
  }

  private async serve(req: http.IncomingMessage, res: http.ServerResponse): Promise<void> {
    const [, token, n] = (req.url ?? "").split("/");
    const track = this.open_.get(token)?.tracks[Number(n)];
    if (!track) {
      res.writeHead(404).end();
      return;
    }
    const gone = new AbortController();
    res.on("close", () => gone.abort());
    const range = /^bytes=(\d+)-(\d*)$/.exec(req.headers.range ?? "");
    let at = Number(range?.[1] ?? 0);
    if (track.size !== null && at >= track.size) {
      res.writeHead(416, { "Content-Range": `bytes */${track.size}` }).end();
      return;
    }
    let next = this.piece(token, Number(n), at, FIRST_PIECE, gone.signal);
    let end = Infinity;
    while (at < end && !gone.signal.aborted) {
      const { data, size } = await next;
      if (!res.headersSent) {
        end = range?.[2] ? Math.min(size, Number(range[2]) + 1) : size;
        res.writeHead(range ? 206 : 200, {
          "Content-Type": "application/octet-stream", "Accept-Ranges": "bytes", "Content-Length": end - at,
          ...(range ? { "Content-Range": `bytes ${at}-${end - 1}/${size}` } : {}),
        });
      }
      const chunk = data.subarray(0, end - at);
      at += chunk.length;
      // Fetch the next piece while ffmpeg works through this one.
      if (at < end) {
        next = this.piece(token, Number(n), at, PIECE, gone.signal);
        next.catch(() => undefined); // handled when it's awaited
      }
      if (!res.write(chunk)) {
        await new Promise<void>((resolve) => {
          res.once("drain", resolve);
          res.once("close", resolve);
        });
      }
    }
    res.end();
  }

  /** One piece of a track. Waits out short network trouble and gets new addresses when YouTube turns the old ones down. */
  private async piece(token: string, n: number, from: number, length: number, signal: AbortSignal): Promise<{ data: Buffer; size: number }> {
    for (let attempt = 0; ; attempt++) {
      const opened = this.open_.get(token);
      const track = opened?.tracks[n];
      if (!track) throw new Error("closed");
      let status = 0;
      try {
        const res = await fetch(track.url, {
          headers: { ...track.headers, Range: `bytes=${from}-${from + length - 1}` },
          signal: AbortSignal.any([signal, AbortSignal.timeout(20_000)]),
        });
        status = res.status;
        const size = Number(/\/(\d+)$/.exec(res.headers.get("content-range") ?? "")?.[1]);
        if (status === 206 && size) {
          if (track.size !== null && track.size !== size) throw new Error("the video changed");
          const data = Buffer.from(await res.arrayBuffer());
          if (data.length) {
            track.size = size;
            return { data, size };
          }
        } else await res.body?.cancel();
      } catch (err) {
        if (signal.aborted) throw err;
      }
      if (attempt >= RETRY_WAITS_MS.length) throw new YouTubeError("down", "YouTube stopped sending the video");
      if (status === 403 || status === 410 || status === 404) await this.renew(opened, track.url).catch(() => undefined);
      await wait(RETRY_WAITS_MS[attempt]);
      if (signal.aborted) throw new Error("closed");
    }
  }

  private async renew(opened: { id: string; profile: Profile; tracks: Track[] }, failed: string): Promise<void> {
    // The other track may have renewed both already.
    if (!opened.tracks.some((t) => t.url === failed)) return;
    const video = await this.find(opened.id, opened.profile, true);
    // Only the same files will do: ffmpeg is part-way through them.
    if (video.tracks.length !== opened.tracks.length || video.tracks.some((t, i) => t.formatId !== opened.tracks[i].formatId)) return;
    video.tracks.forEach((t, i) => Object.assign(opened.tracks[i], { url: t.url, headers: t.headers }));
  }
}

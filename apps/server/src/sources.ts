import { spawn, type ChildProcess } from "node:child_process";
import { randomUUID } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, renameSync, statSync, writeFileSync } from "node:fs";
import path from "node:path";
import { MASK } from "./config.js";
import type { Library } from "./library.js";
import { logger } from "./log.js";
import { killTree } from "./proc.js";
import * as s3 from "./vod/s3.js";
import { listUrl } from "./youtube.js";

/**
 * Automatic sources: footage that arrives in a channel's library on its own.
 *   playlist: a YouTube playlist or channel page (anything yt-dlp lists)
 *   platform: a platform and username, for that channel's own past broadcasts page
 *   s3:       a folder in S3-compatible storage
 *   rclone:   a folder on any rclone remote, such as Google Drive or Dropbox
 * Files land in sync/<source>/ in the channel's download folder (its media folder unless changed) and are scanned into the library.
 * Nothing is ever deleted locally when it disappears from the source.
 * YouTube sources can also stream: their videos are listed in the library and play straight from YouTube, with no files.
 */
export type SourceKind = "playlist" | "platform" | "s3" | "rclone";
export type Platform = "twitch" | "youtube" | "kick";

export interface Source {
  id: string;
  name: string;
  kind: SourceKind;
  enabled: boolean;
  /** playlist: the playlist or channel link. */
  url: string;
  /** platform: which site and the channel name on it. */
  platform: Platform;
  username: string;
  /** s3 */
  s3: s3.S3Config;
  /** rclone: remote:path, as set up with `rclone config`. */
  remote: string;
  /** How often to check, in minutes. */
  everyMinutes: number;
  /** Newest videos to keep in step with (playlist and platform), or most files per run (s3). */
  maxItems: number;
  /** playlist and platform: list the videos and play them from YouTube instead of downloading them. */
  stream: boolean;
  lastRunAt: string | null;
  lastOk: boolean | null;
  lastResult: string;
}

export const VIDEO_EXT = [".mp4", ".mkv", ".mov", ".flv", ".webm", ".ts", ".m4v", ".avi"];
const EMPTY_S3: s3.S3Config = { endpoint: "", region: "auto", bucket: "", accessKeyId: "", secretAccessKey: "", prefix: "", pathStyle: true };

/** The past broadcasts page yt-dlp reads for each platform, or why there isn't one. */
export function platformUrl(platform: Platform, username: string): string {
  const user = username.trim().replace(/^@/, "");
  if (!/^[A-Za-z0-9_.-]{2,50}$/.test(user)) throw new Error("That doesn't look like a channel name");
  switch (platform) {
    case "twitch":
      return `https://www.twitch.tv/${user.toLowerCase()}/videos?filter=archives&sort=time`;
    case "youtube":
      return `https://www.youtube.com/@${user}/streams`;
    case "kick":
      throw new Error("Kick has no past broadcasts page that tools can read. Download your Kick VODs one at a time with the link import, or record your streams on the Uploads tab.");
  }
}

const str = (v: unknown, max = 500) => (typeof v === "string" ? v.trim().slice(0, max) : "");
const num = (v: unknown, def: number, min: number, max: number) => {
  const n = Number(v);
  return Number.isFinite(n) ? Math.min(max, Math.max(min, Math.round(n))) : def;
};

/** A file name that is safe inside our folder: no path parts, no leading dots. */
function safeName(s: string): string {
  return s.replace(/[\\/:*?"<>|\x00-\x1f]+/g, " ").replace(/^\.+/, "").replace(/\s+/g, " ").trim().slice(0, 150) || "file";
}

export function folderFor(src: Source): string {
  return safeName(src.name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "")) || src.id;
}

/** Where an object key lands, relative to the source folder. Returns null for keys that would escape it. */
export function localPathForKey(key: string, prefix: string): string | null {
  const rel = key.startsWith(prefix) ? key.slice(prefix.length) : key;
  const parts = rel.split("/").filter(Boolean);
  if (!parts.length || parts.some((p) => p === "." || p === "..")) return null;
  return parts.map(safeName).join(path.sep);
}

export class SourceSync {
  sources: Source[] = [];
  private file: string;
  private log;
  private timer: NodeJS.Timeout | null = null;
  private running = new Set<string>();
  private queue: string[] = [];
  private busy = false;
  private stopped = false;
  private child: ChildProcess | null = null;
  /** Exposed for tests. */
  ytdlp = process.env.YTDLP_PATH ?? "yt-dlp";
  rclone = process.env.RCLONE_PATH ?? "rclone";

  constructor(private dataDir: string, private library: Library, scope = "sources") {
    this.log = logger(scope);
    this.file = path.join(dataDir, "sources.json");
    if (existsSync(this.file)) {
      try {
        this.sources = (JSON.parse(readFileSync(this.file, "utf8")) as unknown[]).map((s) => this.clean(s, undefined));
      } catch (err) {
        this.log.error(`Could not read sources.json: ${(err as Error).message}`);
      }
    }
  }

  start(): void {
    this.stopped = false;
    if (!this.timer) this.timer = setInterval(() => this.tick(), 60_000);
    this.tick();
  }

  /** Also ends a download in progress. Left running, it would write to the same files as the next start's download. */
  stop(): void {
    this.stopped = true;
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
    this.queue = [];
    if (this.child) killTree(this.child, "SIGTERM");
  }

  isRunning(id: string): boolean {
    return this.running.has(id);
  }

  redacted(): Array<Source & { running: boolean; folder: string }> {
    return this.sources.map((s) => ({
      ...s,
      s3: { ...s.s3, secretAccessKey: s.s3.secretAccessKey ? MASK : "" },
      running: this.running.has(s.id) || this.queue.includes(s.id),
      folder: `sync/${folderFor(s)}`,
    }));
  }

  /** Replace the list. Secrets sent back masked keep their saved value. */
  replace(list: unknown): Source[] {
    if (!Array.isArray(list)) throw new Error("Send a list of sources");
    if (list.length > 50) throw new Error("At most 50 sources per channel");
    const next = list.map((raw) => {
      const id = str((raw as any)?.id, 40);
      return this.clean(raw, this.sources.find((s) => s.id === id));
    });
    for (const s of next) this.check(s);
    this.sources = next;
    this.save();
    // Streamed videos belong to their source: they go when it's removed or switched to downloading.
    this.library.dropListed(next.filter((s) => s.stream).map((s) => s.id));
    return this.sources;
  }

  private clean(raw: any, prev: Source | undefined): Source {
    const kind: SourceKind = ["playlist", "platform", "s3", "rclone"].includes(raw?.kind) ? raw.kind : "playlist";
    const platform: Platform = ["twitch", "youtube", "kick"].includes(raw?.platform) ? raw.platform : "twitch";
    const stream = raw?.stream === true && (kind === "playlist" || (kind === "platform" && platform === "youtube"));
    const rs = raw?.s3 ?? {};
    const secret = str(rs.secretAccessKey);
    return {
      id: prev?.id ?? (str(raw?.id, 40) || randomUUID().slice(0, 8)),
      name: str(raw?.name, 80) || "Source",
      kind,
      enabled: raw?.enabled === true,
      url: str(raw?.url, 1000),
      platform,
      username: str(raw?.username, 60),
      s3: {
        endpoint: str(rs.endpoint, 300), region: str(rs.region, 40) || "auto", bucket: str(rs.bucket, 100),
        accessKeyId: str(rs.accessKeyId, 200), secretAccessKey: secret === MASK ? prev?.s3.secretAccessKey ?? "" : secret,
        prefix: str(rs.prefix, 500).replace(/^\/+/, ""), pathStyle: rs.pathStyle !== false,
      },
      remote: str(raw?.remote, 500),
      everyMinutes: num(raw?.everyMinutes, 360, 15, 10_080),
      maxItems: num(raw?.maxItems, 20, 1, stream ? 5000 : 500),
      stream,
      lastRunAt: prev?.lastRunAt ?? (typeof raw?.lastRunAt === "string" ? raw.lastRunAt : null),
      lastOk: prev?.lastOk ?? (typeof raw?.lastOk === "boolean" ? raw.lastOk : null),
      lastResult: prev?.lastResult ?? str(raw?.lastResult, 300),
    };
  }

  /** Reject settings that can't work, so mistakes show when saving instead of hours later. */
  private check(s: Source): void {
    if (s.kind === "playlist") {
      let u: URL;
      try {
        u = new URL(s.url);
      } catch {
        throw new Error(`${s.name}: paste a full playlist or channel link`);
      }
      if (u.protocol !== "https:" && u.protocol !== "http:") throw new Error(`${s.name}: only http and https links work`);
      if (s.stream && !listUrl(s.url)) throw new Error(`${s.name}: only YouTube playlists and channels can be streamed without downloading`);
    }
    if (s.kind === "platform") platformUrl(s.platform, s.username);
    if (s.kind === "rclone" && !/^[A-Za-z0-9_.-]+:/.test(s.remote)) throw new Error(`${s.name}: use remote:path, for example gdrive:Streams`);
    if (s.kind === "s3" && s.s3.endpoint) {
      const u = new URL(s.s3.endpoint);
      if (u.protocol !== "https:" && u.protocol !== "http:") throw new Error(`${s.name}: the storage endpoint must be an http or https address`);
    }
  }

  private save(): void {
    const tmp = this.file + ".tmp";
    writeFileSync(tmp, JSON.stringify(this.sources, null, 2), { mode: 0o600 });
    renameSync(tmp, this.file);
  }

  private tick(): void {
    const now = Date.now();
    for (const s of this.sources) {
      if (!s.enabled || this.running.has(s.id) || this.queue.includes(s.id)) continue;
      const last = s.lastRunAt ? Date.parse(s.lastRunAt) : 0;
      if (now - last >= s.everyMinutes * 60_000) this.queue.push(s.id);
    }
    void this.drain();
  }

  /** Run one source now. Runs one at a time per channel so downloads don't fight over bandwidth. */
  runNow(id: string): void {
    if (!this.sources.some((s) => s.id === id)) throw new Error("Not found");
    if (!this.running.has(id) && !this.queue.includes(id)) this.queue.push(id);
    void this.drain();
  }

  /** Resolves once the queue is empty. For tests. */
  async idle(): Promise<void> {
    while (this.busy || this.queue.length) await new Promise((r) => setTimeout(r, 100));
  }

  private async drain(): Promise<void> {
    if (this.busy) return;
    this.busy = true;
    try {
      while (this.queue.length) {
        const id = this.queue.shift()!;
        const src = this.sources.find((s) => s.id === id);
        if (!src) continue;
        const problem = src.stream ? null : await this.library.downloadProblem();
        if (this.stopped) break;
        if (problem) {
          // Not counted as a check, so it runs within a minute of the drive coming back.
          if (src.lastResult !== problem) {
            src.lastRunAt = null;
            src.lastOk = false;
            src.lastResult = problem;
            this.save();
            this.log.warn(`${src.name}: ${problem}`);
          }
          continue;
        }
        this.running.add(id);
        try {
          const msg = await this.runSource(src);
          src.lastOk = true;
          src.lastResult = msg;
          this.log.info(`${src.name}: ${msg}`);
        } catch (err) {
          if (this.stopped) continue;
          src.lastOk = false;
          src.lastResult = (err as Error).message.slice(0, 300);
          this.log.warn(`${src.name}: ${src.lastResult}`);
        } finally {
          this.running.delete(id);
          // A run cut short by stop() doesn't count as a check, so it picks up again on the next start.
          if (!this.stopped) {
            src.lastRunAt = new Date().toISOString();
            this.save();
          }
        }
      }
    } finally {
      this.busy = false;
    }
  }

  /** Bring the library in step with a YouTube playlist or channel page. Nothing is downloaded. */
  private async listSource(src: Source): Promise<string> {
    const url = listUrl(src.kind === "platform" ? platformUrl(src.platform, src.username) : src.url)!;
    const videos = await this.library.youtube.list(url, src.maxItems);
    // The source may have been removed or switched to downloading while YouTube answered.
    if (!this.sources.some((s) => s.id === src.id && s.stream)) return "Changed while checking";
    if (!videos.length) throw new Error("No videos found. A playlist has to be public or unlisted.");
    const { added, removed } = this.library.syncListed(src.id, videos);
    return `Streaming ${videos.length} ${videos.length === 1 ? "video" : "videos"} from YouTube (${added} added, ${removed} removed)`;
  }

  private async runSource(src: Source): Promise<string> {
    if (src.stream) return this.listSource(src);
    const dir = path.join(this.library.downloadDir, "sync", folderFor(src));
    mkdirSync(dir, { recursive: true });
    let fetched: number;
    switch (src.kind) {
      case "playlist":
        fetched = await this.ytdlpSync(src, src.url, dir);
        break;
      case "platform":
        fetched = await this.ytdlpSync(src, platformUrl(src.platform, src.username), dir);
        break;
      case "s3":
        fetched = await this.s3Sync(src, dir);
        break;
      case "rclone":
        fetched = await this.rcloneSync(src, dir);
        break;
    }
    const { added } = await this.library.scan();
    return fetched ? `Fetched ${fetched} new ${fetched === 1 ? "video" : "videos"}, ${added} added to the library` : "Up to date";
  }

  /**
   * yt-dlp keeps an archive of what it has already downloaded, so each run only fetches new videos.
   * Live and upcoming streams are skipped (the ? lets through sites that don't say); they are picked up once they become past broadcasts.
   */
  private async ytdlpSync(src: Source, url: string, dir: string): Promise<number> {
    const archive = path.join(this.dataDir, `sync-${src.id}.archive`);
    const before = existsSync(archive) ? readFileSync(archive, "utf8").split("\n").filter(Boolean).length : 0;
    const res = await this.exec(this.ytdlp, [
      "--yes-playlist",
      "--download-archive", archive,
      "--playlist-end", String(src.maxItems),
      "--match-filter", "!is_live & live_status!=?is_upcoming",
      "--no-abort-on-error", "--ignore-errors",
      "--write-subs", "--sub-langs", "live_chat,rechat",
      "--restrict-filenames",
      "-f", "bv*[height<=1080]+ba/b[height<=1080]/b",
      "--merge-output-format", "mp4",
      "-o", path.join(dir, "%(upload_date>%Y-%m-%d)s %(title).120s [%(id)s].%(ext)s"),
      "--newline", "--no-progress",
      "--",
      url,
    ], 12 * 3600_000);
    const after = existsSync(archive) ? readFileSync(archive, "utf8").split("\n").filter(Boolean).length : 0;
    // yt-dlp exits with 1 when any single video failed. That's fine as long as something came through.
    if (res.code === -1) throw new Error(`Could not run yt-dlp (${res.stderr.trim()}). Install it or use the Docker image.`);
    if (res.code !== 0 && after === before) {
      const err = res.stderr.trim().split("\n").filter((l) => l.startsWith("ERROR")).pop();
      if (err) throw new Error(err.replace(/^ERROR:\s*/, "").slice(0, 300));
    }
    return after - before;
  }

  /** This source's folders from before the download folder was changed. What's in them isn't fetched again. */
  private earlierDirs(src: Source, dir: string): string[] {
    return this.library.downloadDirs.map((d) => path.join(d, "sync", folderFor(src))).filter((d) => d !== dir && existsSync(d));
  }

  private async s3Sync(src: Source, dir: string): Promise<number> {
    const objects = await s3.listObjects(src.s3, src.s3.prefix);
    const earlier = this.earlierDirs(src, dir);
    let fetched = 0;
    for (const o of objects) {
      if (fetched >= src.maxItems) break;
      if (!VIDEO_EXT.includes(path.extname(o.key).toLowerCase())) continue;
      const rel = localPathForKey(o.key, src.s3.prefix);
      if (!rel) continue;
      const dest = path.join(dir, rel);
      if (!dest.startsWith(dir + path.sep)) continue;
      if ([dir, ...earlier].some((d) => statSync(path.join(d, rel), { throwIfNoEntry: false })?.size === o.size)) continue;
      mkdirSync(path.dirname(dest), { recursive: true });
      await s3.downloadObject(src.s3, o.key, dest);
      fetched++;
    }
    return fetched;
  }

  /** rclone copies only what's new or changed, and never deletes here. */
  private async rcloneSync(src: Source, dir: string): Promise<number> {
    const args = ["copy", "--stats-one-line", "-v", "--max-transfer", "200G", "--max-depth", "8"];
    for (const ext of VIDEO_EXT) args.push("--include", `*${ext}`, "--include", `*${ext.toUpperCase()}`);
    for (const d of this.earlierDirs(src, dir)) args.push("--compare-dest", d);
    // The rclone config lives next to the server's data, at data/rclone.conf, unless RCLONE_CONFIG says otherwise.
    const conf = path.join(this.dataDir, "..", "..", "rclone.conf");
    if (!process.env.RCLONE_CONFIG && existsSync(conf)) args.push("--config", conf);
    args.push("--", src.remote, dir);
    const res = await this.exec(this.rclone, args, 24 * 3600_000);
    if (res.code !== 0) {
      if (res.code === -1) throw new Error("Could not run rclone. Install it or use the Docker image.");
      throw new Error(res.stderr.trim().split("\n").pop() || `rclone exit ${res.code}`);
    }
    return (res.stderr.match(/: Copied \(/g) ?? []).length;
  }

  private exec(cmd: string, args: string[], timeoutMs: number): Promise<{ code: number; stdout: string; stderr: string }> {
    return new Promise((resolve) => {
      const child = spawn(cmd, args, { stdio: ["ignore", "pipe", "pipe"], windowsHide: true, detached: process.platform !== "win32" });
      this.child = child; // its own process group on Mac and Linux, so killTree reaches all of it
      let stdout = "";
      let stderr = "";
      const timer = setTimeout(() => killTree(child, "SIGKILL"), timeoutMs);
      child.stdout.on("data", (d) => (stdout = (stdout + d).slice(-20000)));
      child.stderr.on("data", (d) => (stderr = (stderr + d).slice(-20000)));
      child.on("error", (err) => {
        clearTimeout(timer);
        this.child = null;
        resolve({ code: -1, stdout, stderr: err.message });
      });
      child.on("close", (code) => {
        clearTimeout(timer);
        this.child = null;
        resolve({ code: code ?? -1, stdout, stderr });
      });
    });
  }
}

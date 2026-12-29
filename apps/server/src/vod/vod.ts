import { spawn, type ChildProcess } from "node:child_process";
import { randomBytes, randomUUID } from "node:crypto";
import { copyFile, mkdir, readdir, rename, stat, unlink, writeFile } from "node:fs/promises";
import { existsSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import path from "node:path";
import type { Destination, Env, Settings } from "../config.js";
import { mergeKnown, normalizeDestinations, MASK } from "../config.js";
import { fill } from "../format.js";
import type { Library } from "../library.js";
import { run } from "../library.js";
import { logger } from "../log.js";
import { destinationTarget } from "../streamer.js";
import { Helix } from "../twitch.js";
import * as s3 from "./s3.js";
import * as yt from "./youtube.js";

export interface VodSettings {
  enabled: boolean;
  ingest: {
    /** UDP port the SRT listener uses. Each channel needs its own. */
    port: number;
    /** SRT passphrase OBS must send (10 to 79 characters). Anyone without it is refused. */
    passphrase: string;
    latencyMs: number;
  };
  /** Forward the live stream to these while it records, so you stream once from OBS. */
  relay: Destination[];
  minDurationSec: number;
  titleTemplate: string;
  /** Re-encode to H.264/AAC 1080p30 for smooth 24/7 playback. Off means remux only, which is fast and lossless. */
  normalize: boolean;
  library: boolean;
  /** Look in media/<channel>/inbox for videos you drop in, such as ones you downloaded from Twitch or Kick yourself. */
  inbox: boolean;
  deleteLocalAfterUpload: boolean;
  youtube: {
    enabled: boolean;
    clientId: string;
    clientSecret: string;
    refreshToken: string;
    playlistId: string;
    privacy: "private" | "unlisted" | "public";
    titleTemplate: string;
    descriptionTemplate: string;
    categoryId: string;
  };
  s3: s3.S3Config & { enabled: boolean };
}

export const DEFAULT_VOD: VodSettings = {
  enabled: false,
  ingest: { port: 9000, passphrase: "", latencyMs: 300 },
  relay: [],
  minDurationSec: 120,
  titleTemplate: "{title}",
  normalize: false,
  library: true,
  inbox: true,
  deleteLocalAfterUpload: false,
  youtube: {
    enabled: false, clientId: "", clientSecret: "", refreshToken: "", playlistId: "", privacy: "private",
    titleTemplate: "{title} | {date}", descriptionTemplate: "Streamed live on {date}.", categoryId: "20",
  },
  s3: { enabled: false, endpoint: "", region: "auto", bucket: "", accessKeyId: "", secretAccessKey: "", prefix: "vods/", pathStyle: true },
};

type StepStatus = "pending" | "running" | "done" | "failed" | "skipped";
export interface VodRecord {
  id: string;
  source: "recording" | "inbox";
  title: string;
  startedAt: string;
  endedAt: string | null;
  durationSec: number;
  sizeBytes: number;
  file: string | null;
  status: "recording" | "queued" | "processing" | "done" | "failed" | "too-short";
  steps: Record<"mp4" | "library" | "youtube" | "storage", { status: StepStatus; detail: string; url?: string }>;
}

let srtCheck: Promise<boolean> | null = null;
/** Whether ffmpeg can listen for SRT. Checked once. */
function hasSrt(ffmpeg: string): Promise<boolean> {
  srtCheck ??= run(ffmpeg, ["-hide_banner", "-protocols"], 15_000).then((r) => /^\s*srt\s*$/m.test(r.stdout)).catch(() => false);
  return srtCheck;
}

const VIDEO_EXT = new Set([".mp4", ".mkv", ".mov", ".flv", ".ts", ".m4v", ".webm"]);
const slugTitle = (s: string) => s.replace(/[\\/:*?"<>|]+/g, "").replace(/\s+/g, " ").trim().slice(0, 120) || "Stream";

/** Records your own live stream with ffmpeg, then turns it into an MP4 and sends it where you choose. */
export class VodManager {
  settings: VodSettings;
  history: VodRecord[] = [];
  live: { id: string; since: number; bytes: number } | null = null;

  private log;
  private settingsFile: string;
  private historyFile: string;
  private recDir: string;
  private inboxDir: string;
  private listener: ChildProcess | null = null;
  private stopped = true;
  private queue: string[] = [];
  private busy = false;
  private inboxTimer: NodeJS.Timeout | null = null;
  private inboxSeen = new Map<string, number>();
  private lastWarning = "";
  private feedPort: number | null = null;

  constructor(
    private env: Env,
    private dataDir: string,
    private mediaDir: string,
    private slug: string,
    private library: Library,
    private channelSettings: () => Settings,
  ) {
    this.log = logger(`vod:${slug}`);
    this.settingsFile = path.join(dataDir, "vod.json");
    this.historyFile = path.join(dataDir, "vods.json");
    this.recDir = path.join(mediaDir, ".recordings");
    this.inboxDir = path.join(mediaDir, "inbox");
    this.settings = structuredClone(DEFAULT_VOD);
    if (existsSync(this.settingsFile)) {
      try {
        const raw = JSON.parse(readFileSync(this.settingsFile, "utf8"));
        this.settings = mergeKnown(this.settings, raw);
        this.settings.relay = normalizeDestinations(raw.relay, []);
      } catch (err) {
        this.log.error(`Could not read vod.json: ${(err as Error).message}`);
      }
    }
    if (!this.settings.ingest.passphrase) {
      this.settings.ingest.passphrase = randomBytes(18).toString("base64url");
      this.save();
    }
    if (existsSync(this.historyFile)) {
      try {
        this.history = JSON.parse(readFileSync(this.historyFile, "utf8"));
      } catch { /* start fresh */ }
    }
    // Anything cut off by a restart is picked up again.
    for (const r of this.history) {
      if (r.status === "recording") r.status = "queued";
      if (r.status === "queued" || r.status === "processing") this.queue.push(r.id);
    }
  }

  start(): void {
    void this.processNext();
    this.apply();
  }

  /** Start or stop the listener and inbox watcher to match the settings. */
  apply(): void {
    const s = this.settings;
    if (s.enabled && this.stopped) {
      this.stopped = false;
      this.listen();
    } else if (!s.enabled && !this.stopped) {
      this.stopped = true;
      this.listener?.kill("SIGINT");
    }
    if (s.enabled && s.inbox && !this.inboxTimer) {
      this.inboxTimer = setInterval(() => void this.scanInbox(), 30_000);
      void mkdir(this.inboxDir, { recursive: true });
    } else if ((!s.enabled || !s.inbox) && this.inboxTimer) {
      clearInterval(this.inboxTimer);
      this.inboxTimer = null;
    }
  }

  shutdown(): void {
    this.stopped = true;
    this.listener?.kill("SIGINT");
    if (this.inboxTimer) clearInterval(this.inboxTimer);
  }

  update(patch: any): VodSettings {
    const prev = this.settings;
    const next = mergeKnown(prev, patch);
    if (patch && "relay" in patch) next.relay = normalizeDestinations(patch.relay, prev.relay);
    for (const [group, key] of [["youtube", "clientSecret"], ["youtube", "refreshToken"], ["s3", "secretAccessKey"]] as const) {
      if ((patch?.[group] as any)?.[key] === MASK) (next[group] as any)[key] = (prev[group] as any)[key];
    }
    if (patch?.ingest?.passphrase === MASK) next.ingest.passphrase = prev.ingest.passphrase;
    if (next.ingest.passphrase.length < 10 || next.ingest.passphrase.length > 79) throw new Error("The SRT passphrase must be 10 to 79 characters");
    next.ingest.port = Math.round(next.ingest.port);
    if (next.ingest.port < 1024 || next.ingest.port > 65535) throw new Error("Pick a port from 1024 to 65535");
    next.ingest.latencyMs = Math.min(Math.max(Math.round(next.ingest.latencyMs), 20), 8000);
    if (!["private", "unlisted", "public"].includes(next.youtube.privacy)) next.youtube.privacy = "private";
    next.minDurationSec = Math.max(0, Math.round(next.minDurationSec));
    const restart = JSON.stringify([prev.ingest, prev.relay]) !== JSON.stringify([next.ingest, next.relay]);
    this.settings = next;
    this.save();
    if (restart && !this.stopped && !this.live) this.listener?.kill("SIGINT");
    this.apply();
    return this.redacted();
  }

  redacted(): VodSettings {
    const s = structuredClone(this.settings);
    s.relay = s.relay.map((d) => ({ ...d, key: d.key ? MASK : "" }));
    if (s.youtube.clientSecret) s.youtube.clientSecret = MASK;
    if (s.youtube.refreshToken) s.youtube.refreshToken = MASK;
    if (s.s3.secretAccessKey) s.s3.secretAccessKey = MASK;
    return s;
  }

  /**
   * A local UDP port that gets a copy of what OBS sends, for the live relay on the 24/7 channel.
   * Changing it restarts the listener when nothing is recording.
   */
  get liveFeed(): number | null {
    return this.feedPort;
  }

  set liveFeed(port: number | null) {
    if (port === this.feedPort) return;
    this.feedPort = port;
    if (!this.stopped && !this.live) this.listener?.kill("SIGINT");
  }

  /** ffmpeg prints input and output URLs in its errors; keep the passphrase and stream keys out of the log. */
  redact(text: string): string {
    let out = text;
    const secrets = [this.settings.ingest.passphrase, encodeURIComponent(this.settings.ingest.passphrase), ...this.settings.relay.map((d) => d.key)];
    for (const v of secrets) if (v && v.length >= 4) out = out.split(v).join("****");
    return out.replace(/passphrase=[^&\s]+/g, "passphrase=****");
  }

  /** History without file paths on the server. */
  publicHistory(): Array<Omit<VodRecord, "file"> & { file: string | null }> {
    return this.history.map((r) => ({ ...r, file: r.file ? path.basename(r.file) : null }));
  }

  /** The address to put in OBS. The host is whatever address OBS uses to reach this server. */
  obsUrl(host: string): string {
    const i = this.settings.ingest;
    return `srt://${host}:${i.port}?passphrase=${encodeURIComponent(i.passphrase)}&pbkeylen=32&latency=${i.latencyMs * 1000}`;
  }

  private save(): void {
    const tmp = this.settingsFile + ".tmp";
    writeFileSync(tmp, JSON.stringify(this.settings, null, 2), { mode: 0o600 });
    renameSync(tmp, this.settingsFile);
  }

  private saveHistory(): void {
    this.history = this.history.slice(0, 200);
    const tmp = this.historyFile + ".tmp";
    writeFileSync(tmp, JSON.stringify(this.history, null, 2));
    renameSync(tmp, this.historyFile);
  }

  private newRecord(source: VodRecord["source"], title: string, file: string): VodRecord {
    const r: VodRecord = {
      id: randomUUID().slice(0, 8),
      source,
      title,
      startedAt: new Date().toISOString(),
      endedAt: null,
      durationSec: 0,
      sizeBytes: 0,
      file,
      status: "recording",
      steps: {
        mp4: { status: "pending", detail: "" },
        library: { status: "pending", detail: "" },
        youtube: { status: "pending", detail: "" },
        storage: { status: "pending", detail: "" },
      },
    };
    this.history.unshift(r);
    this.saveHistory();
    return r;
  }

  // ------------------------------------------------------------ live recording

  private async liveTitle(): Promise<string> {
    const t = this.channelSettings().twitch;
    const date = new Date().toLocaleDateString("en-US", { year: "numeric", month: "short", day: "numeric" });
    if (t.enabled && t.clientId && t.oauthToken && t.mainChannel) {
      try {
        const live = await new Helix(t.clientId, t.oauthToken).liveStatus(t.mainChannel);
        if (live.live && live.title) return live.title;
      } catch { /* fall back to the date */ }
    }
    return `Stream ${date}`;
  }

  /**
   * One ffmpeg process waits for OBS on an SRT port protected by the passphrase. It writes everything it gets
   * to an MPEG-TS file without re-encoding and, when relays are set, sends the same packets on to them.
   * When OBS stops, ffmpeg exits, the recording is queued for processing, and a new listener starts.
   */
  private async listen(): Promise<void> {
    if (this.stopped || this.listener) return;
    if (!(await hasSrt(this.env.ffmpeg))) {
      this.log.error("This FFmpeg was built without SRT, so recording from OBS can't start. Install an FFmpeg with libsrt.");
      this.stopped = true;
      return;
    }
    await mkdir(this.recDir, { recursive: true });
    const s = this.settings;
    const id = `${new Date().toISOString().replace(/[:.]/g, "-")}`;
    const file = path.join(this.recDir, `${id}.ts`);
    const srt = `srt://0.0.0.0:${s.ingest.port}?mode=listener&passphrase=${encodeURIComponent(s.ingest.passphrase)}&pbkeylen=32&latency=${s.ingest.latencyMs * 1000}`;
    const relays = s.relay.filter((d) => d.enabled && d.url);
    const esc = (v: string) => v.replace(/[\\|[\]]/g, (c) => "\\" + c);
    const outputs = [`[f=mpegts]${esc(file)}`, ...relays.map((d) => `[f=flv:onfail=ignore:flvflags=no_duration_filesize:bsfs/a=aac_adtstoasc]${esc(destinationTarget(d))}`)];
    // A copy for the live relay. UDP on localhost never blocks the recording if nothing reads it.
    if (this.feedPort) outputs.push(`[f=mpegts:onfail=ignore]udp://127.0.0.1:${this.feedPort}?pkt_size=1316`);
    const tee = outputs.join("|");
    const args = ["-hide_banner", "-loglevel", "warning", "-nostdin", "-i", srt, "-map", "0:v:0?", "-map", "0:a:0?", "-c", "copy",
      "-tag:v", "7", "-tag:a", "10", "-f", "tee", tee];
    const child = spawn(this.env.ffmpeg, args, { stdio: ["ignore", "ignore", "pipe"], windowsHide: true });
    this.listener = child;
    let rec: VodRecord | null = null;
    let lastErr = "";
    const sizeTimer = setInterval(async () => {
      try {
        const st = await stat(file);
        if (!rec && st.size > 0) {
          rec = this.newRecord("recording", await this.liveTitle(), file);
          this.live = { id: rec.id, since: Date.now(), bytes: st.size };
          this.log.info(`Recording started: ${rec.title}${relays.length ? `, relaying to ${relays.map((d) => d.name).join(", ")}` : ""}`);
        }
        if (this.live) this.live.bytes = st.size;
      } catch { /* nothing written yet */ }
    }, 3000);
    child.stderr!.on("data", (d: Buffer) => (lastErr = this.redact(d.toString().trim().split("\n").pop() ?? lastErr)));
    child.on("error", (err) => this.log.error(`Could not start ffmpeg: ${err.message}`));
    child.on("exit", async () => {
      clearInterval(sizeTimer);
      this.listener = null;
      const size = await stat(file).then((st) => st.size).catch(() => 0);
      if (!rec && size > 0) rec = this.newRecord("recording", await this.liveTitle(), file);
      if (rec) {
        rec.endedAt = new Date().toISOString();
        rec.sizeBytes = size;
        rec.status = "queued";
        this.saveHistory();
        this.queue.push(rec.id);
        this.log.info(`Recording ended: ${rec.title}`);
        void this.processNext();
      } else {
        await unlink(file).catch(() => undefined);
        // The listener comes back every few seconds, so only log a problem when it changes.
        if (lastErr && !this.stopped && lastErr !== this.lastWarning) this.log.warn(`Listener stopped: ${lastErr}`);
        this.lastWarning = lastErr;
      }
      this.live = null;
      if (!this.stopped) setTimeout(() => void this.listen(), rec ? 500 : 3000);
    });
  }

  // ------------------------------------------------------------ inbox

  private async scanInbox(): Promise<void> {
    let names: string[];
    try {
      names = await readdir(this.inboxDir);
    } catch {
      return;
    }
    for (const name of names) {
      if (name.startsWith(".") || !VIDEO_EXT.has(path.extname(name).toLowerCase())) continue;
      const full = path.join(this.inboxDir, name);
      const st = await stat(full).catch(() => null);
      if (!st || !st.isFile()) continue;
      // Only take a file once its size has stopped changing, so a copy in progress isn't picked up.
      if (this.inboxSeen.get(full) !== st.size) {
        this.inboxSeen.set(full, st.size);
        continue;
      }
      this.inboxSeen.delete(full);
      await mkdir(this.recDir, { recursive: true });
      const moved = path.join(this.recDir, `${Date.now()}-${name}`);
      await rename(full, moved);
      const rec = this.newRecord("inbox", path.basename(name, path.extname(name)), moved);
      rec.endedAt = rec.startedAt;
      rec.sizeBytes = st.size;
      rec.status = "queued";
      this.saveHistory();
      this.queue.push(rec.id);
      this.log.info(`Picked up ${name} from the inbox`);
    }
    void this.processNext();
  }

  // ------------------------------------------------------------ processing

  retry(id: string): VodRecord {
    const r = this.history.find((x) => x.id === id);
    if (!r) throw new Error("Not found");
    if (r.status !== "failed" && r.status !== "done") throw new Error("Only finished or failed uploads can be retried");
    for (const step of Object.values(r.steps)) if (step.status === "failed") step.status = "pending";
    r.status = "queued";
    this.saveHistory();
    this.queue.push(r.id);
    void this.processNext();
    return r;
  }

  private async processNext(): Promise<void> {
    if (this.busy) return;
    const id = this.queue.shift();
    if (!id) return;
    const r = this.history.find((x) => x.id === id);
    if (!r) return void this.processNext();
    this.busy = true;
    try {
      await this.process(r);
    } catch (err) {
      r.status = "failed";
      this.log.error(`Processing ${r.title} failed: ${(err as Error).message}`);
    } finally {
      this.saveHistory();
      this.busy = false;
      void this.processNext();
    }
  }

  /**
   * Stores the title, date and a still picture beside the video, as <name>.json and <name>.jpg. The website's
   * channel pages read them. They go up before the video, so a video that is there already has both.
   */
  private async uploadDetails(r: VodRecord, mp4: string, key: string): Promise<void> {
    const local = path.join(this.recDir, r.id);
    try {
      await writeFile(`${local}.json`, JSON.stringify({ title: r.title, startedAt: r.startedAt, durationSec: r.durationSec }));
      await s3.uploadFile(this.settings.s3, `${local}.json`, key.replace(/\.mp4$/, ".json"), undefined, "application/json");
      // A fifth of the way in is usually past the "starting soon" screen.
      const still = await run(this.env.ffmpeg, ["-hide_banner", "-loglevel", "error", "-y", "-ss", String(Math.floor(r.durationSec / 5)), "-i", mp4,
        "-frames:v", "1", "-vf", "scale=960:-2", "-q:v", "4", `${local}.jpg`], 60_000);
      if (still.code !== 0) throw new Error(still.stderr.trim().split("\n").pop() || "ffmpeg made no picture");
      await s3.uploadFile(this.settings.s3, `${local}.jpg`, key.replace(/\.mp4$/, ".jpg"), undefined, "image/jpeg");
    } finally {
      for (const ext of ["json", "jpg"]) await unlink(`${local}.${ext}`).catch(() => undefined);
    }
  }

  private async process(r: VodRecord): Promise<void> {
    const s = this.settings;
    r.status = "processing";
    this.saveHistory();
    const step = async (name: keyof VodRecord["steps"], enabled: boolean, fn: () => Promise<{ detail: string; url?: string } | void>) => {
      const st = r.steps[name];
      if (st.status === "done" || st.status === "skipped") return;
      if (!enabled) {
        st.status = "skipped";
        st.detail = "Off";
        return;
      }
      st.status = "running";
      st.detail = "";
      this.saveHistory();
      try {
        const out = await fn();
        st.status = "done";
        if (out) Object.assign(st, out);
      } catch (err) {
        st.status = "failed";
        st.detail = (err as Error).message.slice(0, 300);
      }
      this.saveHistory();
    };

    const date = new Date(r.startedAt);
    const values = {
      title: r.title,
      date: date.toLocaleDateString("en-US", { year: "numeric", month: "short", day: "numeric" }),
      channel: this.channelSettings().channelName,
    };
    // After the library step the MP4 lives in the media folder; a retry uses it from there.
    const mp4 = r.file && r.file.endsWith(".mp4") && r.steps.mp4.status === "done" ? r.file : path.join(this.recDir, `${r.id}.mp4`);

    // 1. ffmpeg: copy the packets into an MP4 (no quality loss), or re-encode when normalizing is on.
    await step("mp4", true, async () => {
      if (!r.file || !existsSync(r.file)) {
        if (existsSync(mp4)) return { detail: "Already made" };
        throw new Error("The recording file is missing");
      }
      const args = ["-hide_banner", "-loglevel", "error", "-y", "-fflags", "+genpts", "-i", r.file, "-map", "0:v:0", "-map", "0:a:0?"];
      if (s.normalize) {
        args.push(
          "-vf", "scale=1920:1080:force_original_aspect_ratio=decrease,pad=1920:1080:(ow-iw)/2:(oh-ih)/2,fps=30,format=yuv420p",
          "-c:v", "libx264", "-preset", "veryfast", "-crf", "20", "-g", "60", "-keyint_min", "60", "-sc_threshold", "0",
          "-c:a", "aac", "-b:a", "160k", "-ar", "48000", "-ac", "2", "-af", "aresample=async=1",
        );
      } else {
        args.push("-c", "copy");
      }
      args.push("-movflags", "+faststart", mp4);
      const res = await run(this.env.ffmpeg, args, 12 * 3600_000);
      if (res.code !== 0) throw new Error(res.stderr.trim().split("\n").pop() || "ffmpeg failed");
      const probe = await run(this.env.ffprobe, ["-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", mp4], 60_000);
      r.durationSec = Math.floor(Number(probe.stdout.trim()) || 0);
      r.sizeBytes = (await stat(mp4)).size;
      if (r.file !== mp4) await unlink(r.file).catch(() => undefined);
      r.file = mp4;
      return { detail: s.normalize ? "Re-encoded to 1080p30 H.264" : "Copied into MP4 without re-encoding" };
    });
    if (r.steps.mp4.status === "failed") {
      r.status = "failed";
      return;
    }
    if (r.durationSec < s.minDurationSec) {
      r.status = "too-short";
      for (const k of ["library", "youtube", "storage"] as const) r.steps[k] = { status: "skipped", detail: `Shorter than ${s.minDurationSec}s` };
      return;
    }

    await step("youtube", s.youtube.enabled, async () => {
      const token = await yt.accessToken(s.youtube);
      const id = await yt.uploadVideo(mp4, {
        title: fill(s.youtube.titleTemplate, values) || r.title,
        description: fill(s.youtube.descriptionTemplate, values),
        privacy: s.youtube.privacy,
        categoryId: s.youtube.categoryId,
      }, token, (f) => {
        r.steps.youtube.detail = `Uploading ${Math.round(f * 100)}%`;
      });
      let detail = `Uploaded as ${s.youtube.privacy}`;
      if (s.youtube.playlistId) {
        await yt.addToPlaylist(s.youtube.playlistId, id, token);
        detail += " and added to the playlist";
      }
      return { detail, url: `https://www.youtube.com/watch?v=${id}` };
    });

    await step("storage", s.s3.enabled, async () => {
      const key = `${s.s3.prefix.replace(/^\/+/, "")}${this.slug}/${date.toISOString().slice(0, 10)}-${r.id}.mp4`;
      await this.uploadDetails(r, mp4, key).catch((err) => this.log.warn(`No title or picture stored for ${r.title}: ${(err as Error).message}`));
      await s3.uploadFile(s.s3, mp4, key, (f) => {
        r.steps.storage.detail = `Uploading ${Math.round(f * 100)}%`;
      });
      return { detail: `Saved as ${key} in ${s.s3.bucket}` };
    });

    // Last, so the uploads above can read the file first: move it into the channel's media folder for the 24/7 loop.
    await step("library", s.library, async () => {
      const dir = path.join(this.mediaDir, "vods");
      await mkdir(dir, { recursive: true });
      const target = path.join(dir, `${date.toISOString().slice(0, 10)} ${slugTitle(r.title)} [${r.id}].mp4`);
      await rename(mp4, target).catch(async () => {
        await copyFile(mp4, target);
        await unlink(mp4);
      });
      r.file = target;
      await this.library.scan();
      return { detail: `Added to the 24/7 library as vods/${path.basename(target)}` };
    });

    const failed = Object.values(r.steps).some((x) => x.status === "failed");
    r.status = failed ? "failed" : "done";
    const uploadedSomewhere = r.steps.youtube.status === "done" || r.steps.storage.status === "done";
    if (!failed && !s.library && s.deleteLocalAfterUpload && uploadedSomewhere) {
      await unlink(mp4).catch(() => undefined);
      r.file = null;
    }
  }
}

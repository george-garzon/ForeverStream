import { spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, lstatSync, mkdirSync, readdirSync, readFileSync, renameSync, statSync, writeFileSync } from "node:fs";
import path from "node:path";
import type { Env } from "./config.js";
import { logger } from "./log.js";


const VIDEO_EXT = new Set([".mp4", ".mkv", ".mov", ".flv", ".webm", ".ts", ".m4v", ".avi"]);

export interface LibraryItem {
  id: string;
  title: string;
  source: { type: "file"; path: string } | { type: "url"; url: string };
  durationSec: number;
  addedAt: string;
  /** When the video was first streamed or made, if known. Used for "newest" order. */
  originalDate: string | null;
  enabled: boolean;
  plays: number;
  lastPlayedAt: string | null;
  error: string | null;
}

export interface ImportJob {
  id: string;
  url: string;
  status: "running" | "done" | "failed";
  message: string;
  startedAt: string;
}

/** Files yt-dlp writes while it downloads and merges, such as "x.f137.mp4" and "x.temp.mp4". */
export function isPartial(name: string): boolean {
  return /\.f\d+(-\d+)?\.[a-z0-9]+$|\.temp\.[a-z0-9]+$|\.part$/i.test(name);
}

function idFor(key: string): string {
  return createHash("sha1").update(key).digest("hex").slice(0, 12);
}

function titleFromFile(file: string): string {
  return path
    .basename(file, path.extname(file))
    .replace(/[_.]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

export function run(cmd: string, args: string[], timeoutMs = 120_000): Promise<{ code: number; stdout: string; stderr: string }> {
  return new Promise((resolve) => {
    const child = spawn(cmd, args, { stdio: ["ignore", "pipe", "pipe"] });
    let stdout = "";
    let stderr = "";
    const timer = setTimeout(() => child.kill("SIGKILL"), timeoutMs);
    child.stdout.on("data", (d) => (stdout += d));
    child.stderr.on("data", (d) => (stderr = (stderr + d).slice(-8000)));
    child.on("error", (err) => {
      clearTimeout(timer);
      resolve({ code: -1, stdout, stderr: err.message });
    });
    child.on("close", (code) => {
      clearTimeout(timer);
      resolve({ code: code ?? -1, stdout, stderr });
    });
  });
}

export class Library {
  items: LibraryItem[] = [];
  jobs: ImportJob[] = [];
  private file: string;

  private log: ReturnType<typeof logger>;

  constructor(private env: Env, scope = "library") {
    this.log = logger(scope);
    this.file = path.join(env.dataDir, "library.json");
    if (existsSync(this.file)) {
      try {
        this.items = JSON.parse(readFileSync(this.file, "utf8"));
      } catch (err) {
        this.log.error(`Could not read library: ${(err as Error).message}`);
      }
    }
  }

  get(id: string): LibraryItem | undefined {
    return this.items.find((i) => i.id === id);
  }

  playable(): LibraryItem[] {
    return this.items.filter((i) => i.enabled && !i.error && i.durationSec > 0);
  }

  save(): void {
    const tmp = this.file + ".tmp";
    writeFileSync(tmp, JSON.stringify(this.items, null, 2));
    renameSync(tmp, this.file);
  }

  async probe(input: string): Promise<{ durationSec: number; date: string | null; title: string | null }> {
    const res = await run(this.env.ffprobe, [
      "-v", "error",
      "-show_entries", "format=duration:format_tags=creation_time,date,title",
      "-of", "json",
      input,
    ], 60_000);
    if (res.code !== 0) throw new Error(res.stderr.trim().split("\n").pop() || "ffprobe failed");
    const data = JSON.parse(res.stdout) as { format?: { duration?: string; tags?: Record<string, string> } };
    const tags = data.format?.tags ?? {};
    const rawDate = tags.creation_time ?? tags.date ?? null;
    const date = rawDate && !Number.isNaN(Date.parse(rawDate)) ? new Date(rawDate).toISOString() : null;
    return { durationSec: Math.floor(Number(data.format?.duration ?? 0)), date, title: tags.title ?? null };
  }

  private walk(dir: string, out: string[] = []): string[] {
    for (const name of readdirSync(dir)) {
      // Hidden folders hold recordings in progress; the inbox holds files waiting to be processed.
      if (name.startsWith(".") || name === "inbox") continue;
      const full = path.join(dir, name);
      let st;
      try {
        st = lstatSync(full);
      } catch {
        continue;
      }
      // Symlinked folders are skipped so a link loop can't hang the scan.
      if (st.isSymbolicLink()) {
        try {
          if (statSync(full).isFile() && VIDEO_EXT.has(path.extname(name).toLowerCase())) out.push(full);
        } catch { /* broken link */ }
        continue;
      }
      if (st.isDirectory()) this.walk(full, out);
      else if (VIDEO_EXT.has(path.extname(name).toLowerCase()) && !isPartial(name)) out.push(full);
    }
    return out;
  }

  /** Find new video files in the media folder and probe them. Missing files are flagged, not removed. */
  async scan(): Promise<{ added: number; missing: number }> {
    const files = this.walk(this.env.mediaDir);
    let added = 0;
    for (const file of files) {
      const rel = path.relative(this.env.mediaDir, file);
      const id = idFor("file:" + rel);
      if (this.get(id)) continue;
      try {
        const meta = await this.probe(file);
        const st = statSync(file);
        this.items.push({
          id,
          title: meta.title || titleFromFile(file),
          source: { type: "file", path: rel },
          durationSec: meta.durationSec,
          addedAt: new Date().toISOString(),
          originalDate: meta.date ?? st.mtime.toISOString(),
          enabled: true,
          plays: 0,
          lastPlayedAt: null,
          error: meta.durationSec > 0 ? null : "Could not read the length of this file",
        });
        added++;
      } catch (err) {
        this.log.warn(`Skipping ${rel}: ${(err as Error).message}`);
      }
    }
    let missing = 0;
    for (const item of this.items) {
      if (item.source.type !== "file") continue;
      const exists = existsSync(path.join(this.env.mediaDir, item.source.path));
      if (!exists) {
        item.error = "File not found in the media folder";
        missing++;
      } else if (item.error === "File not found in the media folder") {
        item.error = null;
      }
    }
    this.save();
    if (added || missing) this.log.info(`Scan: ${added} added, ${missing} missing`);
    return { added, missing };
  }

  /** Add a direct video URL (HTTP, HLS) that ffmpeg can read. */
  async addUrl(url: string, title?: string): Promise<LibraryItem> {
    const parsed = new URL(url);
    if (!["http:", "https:"].includes(parsed.protocol)) throw new Error("Only http and https links are supported");
    const id = idFor("url:" + url);
    const existing = this.get(id);
    if (existing) return existing;
    const meta = await this.probe(url);
    const item: LibraryItem = {
      id,
      title: title || meta.title || parsed.pathname.split("/").pop() || url,
      source: { type: "url", url },
      durationSec: meta.durationSec,
      addedAt: new Date().toISOString(),
      originalDate: meta.date,
      enabled: true,
      plays: 0,
      lastPlayedAt: null,
      error: meta.durationSec > 0 ? null : "Live or unknown-length streams can't be scheduled",
    };
    this.items.push(item);
    this.save();
    return item;
  }

  /**
   * Download a past broadcast (YouTube, Twitch VOD and anything yt-dlp supports) into media/imports,
   * then scan it in. Runs in the background; progress is in `jobs`.
   */
  startImport(url: string): ImportJob {
    const parsed = new URL(url);
    if (!["http:", "https:"].includes(parsed.protocol)) throw new Error("Only http and https links are supported");
    const job: ImportJob = { id: idFor(url + Date.now()), url, status: "running", message: "Starting download", startedAt: new Date().toISOString() };
    this.jobs.unshift(job);
    this.jobs = this.jobs.slice(0, 20);
    const dir = path.join(this.env.mediaDir, "imports");
    mkdirSync(dir, { recursive: true });
    const child = spawn(this.env.ytdlp, [
      "--no-playlist",
      // Keep the chat replay next to the video when the site has one, so auto clips can read it.
      "--write-subs", "--sub-langs", "live_chat,rechat", "--no-abort-on-error",
      "--restrict-filenames",
      "-f", "bv*[height<=1080]+ba/b[height<=1080]/b",
      "--merge-output-format", "mp4",
      "-o", path.join(dir, "%(upload_date>%Y-%m-%d)s %(title).120s [%(id)s].%(ext)s"),
      "--newline",
      "--",
      url,
    ], { stdio: ["ignore", "pipe", "pipe"] });
    child.stdout.on("data", (d: Buffer) => {
      const line = d.toString().trim().split("\n").pop();
      if (line) job.message = line.slice(0, 200);
    });
    child.stderr.on("data", (d: Buffer) => {
      const line = d.toString().trim().split("\n").pop();
      if (line) job.message = line.slice(0, 200);
    });
    child.on("error", (err) => {
      job.status = "failed";
      job.message = `Could not run yt-dlp (${err.message}). Install it or use the Docker image.`;
    });
    child.on("close", async (code) => {
      if (job.status === "failed") return;
      if (code === 0) {
        const { added } = await this.scan();
        job.status = "done";
        job.message = added ? "Imported and added to the library" : "Downloaded (already in the library)";
        this.log.info(`Imported ${url}`);
      } else {
        job.status = "failed";
        this.log.warn(`Import failed for ${url}: ${job.message}`);
      }
    });
    return job;
  }

  inputFor(item: LibraryItem): string {
    return item.source.type === "file" ? path.join(this.env.mediaDir, item.source.path) : item.source.url;
  }

  update(id: string, patch: { title?: unknown; enabled?: unknown; originalDate?: unknown }): LibraryItem {
    const item = this.get(id);
    if (!item) throw new Error("Not found");
    if (typeof patch.title === "string" && patch.title.trim()) item.title = patch.title.trim().slice(0, 200);
    if (typeof patch.enabled === "boolean") {
      item.enabled = patch.enabled;
      // Turning a video back on gives it another try after a playback error. A missing file stays flagged.
      if (patch.enabled && item.error && item.error !== "File not found in the media folder") item.error = null;
    }
    if (typeof patch.originalDate === "string" && !Number.isNaN(Date.parse(patch.originalDate))) {
      item.originalDate = new Date(patch.originalDate).toISOString();
    }
    this.save();
    return item;
  }

  /** Turn many videos on or off at once. Returns how many changed. */
  setEnabled(ids: unknown, enabled: boolean): number {
    if (!Array.isArray(ids)) throw new Error("ids must be a list");
    const want = new Set(ids.filter((x): x is string => typeof x === "string"));
    let changed = 0;
    for (const item of this.items) {
      if (!want.has(item.id) || item.enabled === enabled) continue;
      item.enabled = enabled;
      if (enabled && item.error && item.error !== "File not found in the media folder") item.error = null;
      changed++;
    }
    if (changed) this.save();
    return changed;
  }

  /** Removes the entry only. Files in the media folder are never deleted. */
  remove(id: string): boolean {
    const before = this.items.length;
    this.items = this.items.filter((i) => i.id !== id);
    this.save();
    return this.items.length < before;
  }

  markPlayed(id: string): void {
    const item = this.get(id);
    if (!item) return;
    item.plays++;
    item.lastPlayedAt = new Date().toISOString();
    this.save();
  }

  markError(id: string, message: string): void {
    const item = this.get(id);
    if (!item) return;
    item.error = message.slice(0, 300);
    this.save();
  }
}

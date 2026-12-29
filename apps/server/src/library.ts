import { spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync, type Stats } from "node:fs";
import { access, constants, mkdir, readdir, stat } from "node:fs/promises";
import path from "node:path";
import { createInterface } from "node:readline";
import type { Env } from "./config.js";
import { logger } from "./log.js";
import { listUrl, watchUrl, YouTube, youtubeId, type Listed } from "./youtube.js";


const VIDEO_EXT = new Set([".mp4", ".mkv", ".mov", ".flv", ".webm", ".ts", ".m4v", ".avi"]);
/** Pieces yt-dlp leaves next to a download until it has merged them, e.g. "Title [id].f137.mp4". */
const DOWNLOAD_PART = /\]\.(f[\w-]+|temp)\.\w+$/;
/** Files changed this recently may still be growing. Longer than the longest recording we expect. */
const RECENT_MS = 48 * 3600_000;
/** How long a recent file's size must hold still before it is added. */
const SETTLE_MS = 50_000;
const MISSING = "File not found in the media folder";
const MISSING_IN_FOLDER = "File not found. If it's on an external drive, check that it's plugged in.";
/** How ffmpeg says a file or its drive is gone. */
const NOT_THERE = /No such file or directory|Device not configured/i;
const isMissing = (error: string | null) => error === MISSING || error === MISSING_IN_FOLDER || NOT_THERE.test(error ?? "");

/** Windows and macOS treat paths that differ only by case as the same file. */
const pathKey = (p: string) => (process.platform === "linux" ? p : p.toLowerCase());

function isInside(root: string, target: string): boolean {
  const rel = path.relative(root, target);
  return rel !== ".." && !rel.startsWith(".." + path.sep) && !path.isAbsolute(rel);
}

export interface ScanResult {
  added: number;
  missing: number;
  /** New files that look like they are still being recorded or copied. */
  waiting: number;
}

export interface LibraryItem {
  id: string;
  title: string;
  /** File paths are relative to the media folder, or absolute for videos in an added folder. */
  source: { type: "file"; path: string } | { type: "url"; url: string } | { type: "youtube"; id: string; url: string };
  /** The automatic source that lists this video, for videos streamed from YouTube. */
  listedBy?: string;
  /** Size when it was last probed. Missing on entries from older versions and links. */
  sizeBytes?: number;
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
  /** The video's title, once yt-dlp knows it. */
  title: string | null;
  /** 0 to 100 for the whole import. Only ever goes up. */
  percent: number;
  bytesPerSec: number | null;
  etaSec: number | null;
}

const PROGRESS_TAG = "FSPROGRESS ";
const PROGRESS_TEMPLATE =
  `download:${PROGRESS_TAG}{"p":%(progress.{downloaded_bytes,total_bytes,total_bytes_estimate,fragment_index,fragment_count,speed,eta})j,"i":%(info.{title,vcodec,acodec})j}`;

/**
 * Update a job from one line of yt-dlp output. Video and audio usually download one after the other,
 * each from 0 to 100%, so they're weighted into a single percentage: video to 90, audio to 98, then merging.
 */
export function readImportLine(job: ImportJob, line: string): void {
  if (line.startsWith("[Merger]")) {
    Object.assign(job, { message: "Joining video and audio", percent: Math.max(job.percent, 98), bytesPerSec: null, etaSec: null });
    return;
  }
  if (!line.startsWith(PROGRESS_TAG)) return;
  let p: Record<string, number | undefined>;
  let i: Record<string, string | undefined>;
  try {
    ({ p, i } = JSON.parse(line.slice(PROGRESS_TAG.length)));
  } catch {
    return;
  }
  if (!p || !i) return;
  if (i.title) job.title = i.title;
  job.bytesPerSec = p.speed ?? null;
  job.etaSec = p.eta ?? null;
  const has = (codec?: string) => !!codec && codec !== "none";
  // Chat replays have no codecs and no known size, so they don't move the bar.
  if (i.vcodec === undefined && i.acodec === undefined) {
    job.message = "Downloading chat replay";
    return;
  }
  const audioOnly = i.vcodec === "none" && has(i.acodec);
  const [from, to] = audioOnly ? [90, 98] : i.acodec === "none" ? [0, 90] : [0, 98];
  job.message = audioOnly ? "Downloading audio" : "Downloading video";
  const total = p.total_bytes ?? p.total_bytes_estimate;
  const done = p.fragment_count ? (p.fragment_index ?? 0) / p.fragment_count : total ? (p.downloaded_bytes ?? 0) / total : 0;
  job.percent = Math.max(job.percent, Math.round((from + (to - from) * Math.min(1, done)) * 10) / 10);
}

/** Files yt-dlp writes while it downloads and merges, such as "x.f137.mp4" and "x.temp.mp4". */
export function isPartial(name: string): boolean {
  return /\.f\d+(-\d+)?\.[a-z0-9]+$|\.temp\.[a-z0-9]+$|\.part$/i.test(name);
}

/** YouTube and Twitch links open a web page, not a video file, so ffmpeg can't read them. */
export function isVideoPage(url: URL): boolean {
  return /(^|\.)(youtube\.com|youtube-nocookie\.com|youtu\.be|twitch\.tv)$/i.test(url.hostname);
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
    const child = spawn(cmd, args, { stdio: ["ignore", "pipe", "pipe"], windowsHide: true });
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
  /** Folders outside the media folder that belong to this channel. */
  folders: string[] = [];
  /** Where new downloads go when it isn't the media folder (desktop app). */
  private customDownloads: string | null = null;
  /** Every folder downloads were ever sent to, so files in them are still known as downloads. */
  private pastDownloads: string[] = [];
  /** Called after a scan added videos or changed which ones can play. */
  onScanChange: (() => void) | null = null;
  /** Files the user removed, by id, so automatic scans don't bring them back. */
  private removed: Record<string, string> = {};
  private sizes = new Map<string, { size: number; since: number }>();
  private unreadable = new Map<string, string>();
  private lastScan: Promise<unknown> = Promise.resolve();
  private pendingScans = 0;
  private lastThumb: Promise<unknown> = Promise.resolve();
  private noThumb = new Set<string>();
  /** Plays videos from YouTube without saving them. */
  readonly youtube: YouTube;
  private file: string;
  private foldersFile: string;

  private log: ReturnType<typeof logger>;

  constructor(private env: Env, scope = "library") {
    this.log = logger(scope);
    this.youtube = new YouTube(env);
    this.file = path.join(env.dataDir, "library.json");
    if (existsSync(this.file)) {
      try {
        this.items = JSON.parse(readFileSync(this.file, "utf8"));
      } catch (err) {
        this.log.error(`Could not read library: ${(err as Error).message}`);
      }
    }
    this.foldersFile = path.join(env.dataDir, "folders.json");
    if (existsSync(this.foldersFile)) {
      try {
        const saved = JSON.parse(readFileSync(this.foldersFile, "utf8"));
        this.removed = saved.removed ?? {};
        if (env.desktop) {
          this.folders = saved.folders ?? [];
          this.customDownloads = saved.downloads ?? null;
          this.pastDownloads = saved.pastDownloads ?? [];
        }
      } catch (err) {
        this.log.error(`Could not read folders: ${(err as Error).message}`);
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

  /** Reads folders without blocking: the live stream passes through this process, and a sleepy drive can take seconds to answer. */
  private async walk(dir: string, out: string[] = []): Promise<string[]> {
    let entries;
    try {
      entries = await readdir(dir, { withFileTypes: true });
    } catch {
      return out; // unplugged drive or no permission
    }
    for (const entry of entries) {
      const name = entry.name;
      // Hidden folders hold recordings in progress; the inbox holds files waiting to be processed.
      if (name.startsWith(".") || name === "inbox" || name.startsWith("$") || name === "System Volume Information") continue;
      const full = path.join(dir, name);
      const isVideo = VIDEO_EXT.has(path.extname(name).toLowerCase()) && !DOWNLOAD_PART.test(name) && !isPartial(name);
      // Symlinked folders are skipped so a link loop can't hang the scan.
      if (entry.isSymbolicLink()) {
        if (isVideo && (await stat(full).catch(() => null))?.isFile()) out.push(full);
      } else if (entry.isDirectory()) await this.walk(full, out);
      else if (isVideo) out.push(full);
    }
    return out;
  }

  /**
   * False while a file may still be recording or copying. Windows can report an old modified time for a file that is
   * still open, so a recent file must also keep the same size for a minute.
   */
  private settled(file: string, st: Stats): boolean {
    const now = Date.now();
    if (now - st.mtimeMs > RECENT_MS) return true;
    const seen = this.sizes.get(file);
    if (!seen || seen.size !== st.size) {
      this.sizes.set(file, { size: st.size, since: now });
      return false;
    }
    return now - seen.since >= SETTLE_MS;
  }

  /**
   * Find new video files in the media folder and any added folders, and probe them. Missing files are flagged, not removed.
   * An automatic scan leaves out videos the user removed; asking for a scan brings them back.
   */
  scan(opts: { auto?: boolean } = {}): Promise<ScanResult> {
    this.pendingScans++;
    const result = this.lastScan.then(() => this.doScan(opts.auto === true)).finally(() => this.pendingScans--);
    this.lastScan = result.catch(() => undefined);
    return result;
  }

  get scanning(): boolean {
    return this.pendingScans > 0;
  }

  private async doScan(auto: boolean): Promise<ScanResult> {
    if (!auto && Object.keys(this.removed).length) {
      this.removed = {};
      this.saveFolders();
    }
    const known = new Map<string, LibraryItem>();
    for (const item of this.items) if (item.source.type === "file") known.set(pathKey(this.inputFor(item)), item);
    let added = 0;
    let waiting = 0;
    let changed = false;
    for (const root of [this.env.mediaDir, ...this.folders]) {
      const watched = root !== this.env.mediaDir;
      for (const file of await this.walk(root)) {
        // The folder can be taken away while its videos are being read.
        if (watched && !this.folders.includes(root)) break;
        const st = await stat(file).catch(() => null);
        if (!st) continue;
        const existing = known.get(pathKey(file));
        if (existing && (existing.sizeBytes === undefined || existing.sizeBytes === st.size)) continue;
        const ref = watched ? file : path.relative(root, file);
        const id = existing?.id ?? idFor("file:" + ref);
        if (!existing && this.removed[id]) continue;
        const version = `${st.size}:${st.mtimeMs}`;
        if (auto && this.unreadable.get(file) === version) continue;
        // A scan asked for after a download finished adds it right away, wherever downloads go.
        const mayGrow = watched && !isInside(this.downloadDir, file);
        if ((auto || mayGrow) && !this.settled(file, st)) {
          waiting++;
          continue;
        }
        this.sizes.delete(file);
        try {
          const meta = await this.probe(file);
          const error = meta.durationSec > 0 ? null : "Could not read the length of this file";
          if (existing) {
            // The file grew after it was added, for example a recording that was paused.
            Object.assign(existing, { durationSec: meta.durationSec, sizeBytes: st.size, error });
          } else {
            if (this.removed[id] || (watched && !this.folders.includes(root))) continue;
            const item: LibraryItem = {
              id,
              title: meta.title || titleFromFile(file),
              source: { type: "file", path: ref },
              sizeBytes: st.size,
              durationSec: meta.durationSec,
              addedAt: new Date().toISOString(),
              originalDate: meta.date ?? st.mtime.toISOString(),
              enabled: true,
              plays: 0,
              lastPlayedAt: null,
              error,
            };
            this.items.push(item);
            known.set(pathKey(file), item);
            added++;
          }
          changed = true;
          this.unreadable.delete(file);
        } catch (err) {
          this.unreadable.set(file, version);
          this.log.warn(`Skipping ${ref}: ${(err as Error).message}`);
        }
      }
    }
    let missing = 0;
    for (const item of [...this.items]) {
      if (item.source.type !== "file") continue;
      const exists = await stat(this.inputFor(item)).then(() => true, () => false);
      const before = item.error;
      if (!exists) {
        item.error = path.isAbsolute(item.source.path) ? MISSING_IN_FOLDER : MISSING;
        missing++;
      } else if (isMissing(item.error)) {
        item.error = null;
      }
      if (item.error !== before) changed = true;
    }
    if (changed) {
      this.save();
      this.onScanChange?.();
    }
    if (added || (missing && changed)) this.log.info(`Scan: ${added} added, ${missing} missing`);
    return { added, missing, waiting };
  }

  // ---------- Folders outside the media folder (desktop app) ----------
  get allowFolders(): boolean {
    return this.env.desktop;
  }

  async addFolder(folder: unknown): Promise<void> {
    if (typeof folder !== "string" || !path.isAbsolute(folder)) throw new Error("Choose a folder on this computer");
    const dir = path.resolve(folder);
    if (!(await stat(dir).catch(() => null))?.isDirectory()) throw new Error("That folder can't be opened");
    if ([this.env.mediaDir, ...this.folders].some((root) => isInside(root, dir))) throw new Error("That folder is already in this channel");
    this.folders.push(dir);
    this.saveFolders();
    this.log.info(`Added folder ${dir}`);
    this.scan({ auto: true }).catch((err) => this.log.error(`Scan failed: ${(err as Error).message}`));
  }

  /** Forgets a folder and its videos. The files stay where they are. */
  removeFolder(folder: unknown): boolean {
    const dir = this.folders.find((f) => f === folder);
    if (!dir) return false;
    if (isInside(dir, this.downloadDir)) throw new Error("Downloads go to this folder. Choose another place for them first.");
    this.folders = this.folders.filter((f) => f !== dir);
    const gone = (file: string) => isInside(dir, file) && ![this.env.mediaDir, ...this.folders].some((root) => isInside(root, file));
    this.items = this.items.filter((i) => i.source.type !== "file" || !gone(this.inputFor(i)));
    for (const [id, file] of Object.entries(this.removed)) if (gone(file)) delete this.removed[id];
    this.saveFolders();
    this.save();
    return true;
  }

  /** Where new downloads go: imports from links and automatic sources. */
  get downloadDir(): string {
    return this.customDownloads ?? this.env.mediaDir;
  }

  /** Every place downloads have gone, the current one first. */
  get downloadDirs(): string[] {
    return [...new Set([this.downloadDir, this.env.mediaDir, ...this.pastDownloads])];
  }

  /**
   * Null when downloads can start. A missing folder is never created again here: with the drive unplugged,
   * that could quietly fill the computer's own disk instead.
   */
  async downloadProblem(): Promise<string | null> {
    if (!this.customDownloads) return null;
    if ((await stat(this.customDownloads).catch(() => null))?.isDirectory()) return null;
    return "Downloads are paused: the download folder can't be found. If it's on an external drive, check that it's plugged in.";
  }

  /**
   * Sends new downloads to a folder of this channel's own inside the chosen one, so picking a whole drive doesn't
   * put everything on it in the library. Null goes back to the media folder. Earlier downloads stay where they are.
   */
  async setDownloads(folder: unknown): Promise<void> {
    let next: string | null = null;
    if (folder !== null) {
      if (typeof folder !== "string" || !path.isAbsolute(folder)) throw new Error("Choose a folder on this computer");
      const picked = path.resolve(folder);
      if (!(await stat(picked).catch(() => null))?.isDirectory()) throw new Error("That folder can't be opened");
      const own = path.basename(this.env.mediaDir);
      const base = path.basename(picked);
      if (this.customDownloads && pathKey(picked) === pathKey(this.customDownloads)) next = picked;
      else next = base === "ForeverStream" ? path.join(picked, own) : path.join(picked, "ForeverStream", own);
      if (pathKey(next) === pathKey(this.env.mediaDir)) next = null;
    }
    if (next) {
      try {
        await mkdir(next, { recursive: true });
        await access(next, constants.W_OK);
      } catch {
        throw new Error("ForeverStream can't save files in that folder. Choose another one.");
      }
      const dir = next;
      // An ordinary folder of the channel from here on, so its videos stay when downloads move again.
      if (![this.env.mediaDir, ...this.folders].some((root) => isInside(root, dir))) this.folders.push(dir);
      if (!this.pastDownloads.includes(dir)) this.pastDownloads.push(dir);
    }
    this.customDownloads = next;
    this.saveFolders();
    this.log.info(`Downloads go to ${this.downloadDir}`);
    this.scan({ auto: true }).catch((err) => this.log.error(`Scan failed: ${(err as Error).message}`));
  }

  /** A file's path inside the media or download folder it is in, such as "imports/a.mp4". Schedules and stats go by this. */
  placeOf(item: LibraryItem): string {
    if (item.source.type !== "file") return "";
    const file = this.inputFor(item);
    const root = this.downloadDirs.find((d) => isInside(d, file));
    return (root ? path.relative(root, file) : item.source.path).replace(/\\/g, "/");
  }

  private saveFolders(): void {
    const tmp = this.foldersFile + ".tmp";
    writeFileSync(tmp, JSON.stringify({
      folders: this.folders, removed: this.removed, downloads: this.customDownloads, pastDownloads: this.pastDownloads,
    }, null, 2));
    renameSync(tmp, this.foldersFile);
  }

  /** Add a direct video URL (HTTP, HLS) that ffmpeg can read. */
  async addUrl(url: string, title?: string): Promise<LibraryItem> {
    const parsed = new URL(url);
    if (!["http:", "https:"].includes(parsed.protocol)) throw new Error("Only http and https links are supported");
    const video = youtubeId(url);
    if (video) return this.addYouTube(video, title);
    if (listUrl(url)) throw new Error("That's a link to a playlist or channel. Add it under Automatic sources to stream all of it.");
    if (isVideoPage(parsed)) {
      throw new Error("This link is a web page, so it can't be streamed directly. Choose \"Download (YouTube, Twitch VOD)\" instead.");
    }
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

  private async addYouTube(video: string, title?: string): Promise<LibraryItem> {
    const id = idFor("youtube:" + video);
    if (this.get(id)) return this.get(id)!;
    const v = await this.youtube.details(video, { height: 1080, copy: false });
    if (v.durationSec <= 0) throw new Error("Live or unknown-length streams can't be scheduled");
    const item = this.get(id) ?? this.youtubeItem({ ...v, title: title || v.title });
    if (!this.items.includes(item)) this.items.push(item);
    if (this.removed[id]) {
      delete this.removed[id];
      this.saveFolders();
    }
    this.save();
    return item;
  }

  private youtubeItem(v: Listed, listedBy?: string): LibraryItem {
    return {
      id: idFor("youtube:" + v.id), title: v.title, source: { type: "youtube", id: v.id, url: watchUrl(v.id) }, ...(listedBy ? { listedBy } : {}),
      durationSec: v.durationSec, addedAt: new Date().toISOString(), originalDate: v.date, enabled: true, plays: 0, lastPlayedAt: null, error: null,
    };
  }

  /** Match a streaming source's videos to what YouTube lists now. Videos added by hand, or by another source, stay as they are. */
  syncListed(sourceId: string, videos: Listed[]): { added: number; removed: number } {
    const have = new Map(this.items.map((i) => [i.id, i]));
    const listed = new Set<string>();
    let added = 0;
    for (const v of videos) {
      const id = idFor("youtube:" + v.id);
      if (listed.has(id)) continue;
      listed.add(id);
      const item = have.get(id);
      if (item) item.error = null; // it's on the page, so give it another try
      else if (!this.removed[id]) {
        this.items.push(this.youtubeItem(v, sourceId));
        added++;
      }
    }
    const before = this.items.length;
    this.items = this.items.filter((i) => i.listedBy !== sourceId || listed.has(i.id));
    const removed = before - this.items.length;
    this.save();
    if (added || removed) this.onScanChange?.();
    return { added, removed };
  }

  /** Forget streamed videos whose source isn't in the list any more. */
  dropListed(keep: string[]): void {
    const before = this.items.length;
    this.items = this.items.filter((i) => !i.listedBy || keep.includes(i.listedBy));
    if (this.items.length === before) return;
    this.save();
    this.onScanChange?.();
  }

  /**
   * Download a past broadcast (YouTube, Twitch VOD and anything yt-dlp supports) into the download folder,
   * then scan it in. Runs in the background; progress is in `jobs`.
   */
  async startImport(url: string): Promise<ImportJob> {
    const parsed = new URL(url);
    if (!["http:", "https:"].includes(parsed.protocol)) throw new Error("Only http and https links are supported");
    const problem = await this.downloadProblem();
    if (problem) throw new Error(problem);
    const job: ImportJob = { id: idFor(url + Date.now()), url, status: "running", message: "Starting download", startedAt: new Date().toISOString(), title: null, percent: 0, bytesPerSec: null, etaSec: null };
    this.jobs.unshift(job);
    this.jobs = this.jobs.slice(0, 20);
    const dir = path.join(this.downloadDir, "imports");
    mkdirSync(dir, { recursive: true });
    const child = spawn(this.env.ytdlp, [
      "--no-playlist",
      ...(this.env.ytdlpElectron ? ["--js-runtimes", `node:${this.env.ytdlpElectron}`] : []),
      // Keep the chat replay next to the video when the site has one, so auto clips can read it.
      "--write-subs", "--sub-langs", "live_chat,rechat", "--no-abort-on-error",
      "--restrict-filenames",
      "-f", "bv*[height<=1080]+ba/b[height<=1080]/b",
      "--merge-output-format", "mp4",
      "-o", path.join(dir, "%(upload_date>%Y-%m-%d)s %(title).120s [%(id)s].%(ext)s"),
      "--newline",
      "--progress-template", PROGRESS_TEMPLATE,
      "--",
      url,
    ], {
      stdio: ["ignore", "pipe", "pipe"],
      windowsHide: true,
      env: this.env.ytdlpElectron ? { ...process.env, ELECTRON_RUN_AS_NODE: "1" } : process.env,
    });
    createInterface({ input: child.stdout }).on("line", (line) => readImportLine(job, line));
    let error = "";
    createInterface({ input: child.stderr }).on("line", (line) => {
      if (line.startsWith("ERROR:")) error = line.slice(6).trim().slice(0, 300);
    });
    child.on("error", (err) => {
      job.status = "failed";
      job.message = `Could not run yt-dlp (${err.message}). Install it or use the Docker image.`;
    });
    child.on("close", async (code) => {
      if (job.status === "failed") return;
      job.bytesPerSec = job.etaSec = null;
      if (code === 0) {
        job.message = "Adding to the library";
        job.percent = Math.max(job.percent, 99);
        const { added } = await this.scan();
        job.status = "done";
        job.percent = 100;
        job.message = added ? "Added to the library" : "Downloaded (already in the library)";
        this.log.info(`Imported ${url}`);
      } else {
        job.status = "failed";
        job.message = error || `yt-dlp stopped before the download finished (exit ${code ?? "unknown"})`;
        this.log.warn(`Import failed for ${url}: ${job.message}`);
      }
    });
    return job;
  }

  /** A still from the video for the desktop app's library grid, made once and kept. Null when there isn't one. */
  thumb(id: string): Promise<string | null> {
    // One at a time: a big library must not take the CPU from the stream.
    const result = this.lastThumb.then(() => this.makeThumb(id));
    this.lastThumb = result.catch(() => undefined);
    return result;
  }

  private async makeThumb(id: string): Promise<string | null> {
    const item = this.get(id);
    if (!item || item.source.type === "url" || item.error) return null;
    const dir = path.join(this.env.dataDir, "thumbs");
    const name = `${id}-${item.sizeBytes ?? 0}.jpg`;
    const file = path.join(dir, name);
    if (existsSync(file)) return file;
    if (this.noThumb.has(name)) return null;
    mkdirSync(dir, { recursive: true });
    const tmp = path.join(dir, `${id}.tmp.jpg`);
    if (item.source.type === "youtube") {
      const picture = await this.youtube.thumbnail(item.source.id);
      if (!picture) return null; // asked again next time, since it may only be the connection
      writeFileSync(tmp, picture);
      renameSync(tmp, file);
      return file;
    }
    const res = await run(this.env.ffmpeg, [
      "-v", "error", "-y",
      // Past the "starting soon" screen most streams open with.
      "-ss", String(Math.floor(item.durationSec * 0.2)), "-i", this.inputFor(item),
      "-frames:v", "1", "-vf", "scale=640:-2", "-q:v", "4", "-threads", "1",
      tmp,
    ], 30_000);
    if (res.code !== 0 || !existsSync(tmp)) {
      this.noThumb.add(name);
      return null;
    }
    renameSync(tmp, file);
    return file;
  }

  inputFor(item: LibraryItem): string {
    return item.source.type === "file" ? path.resolve(this.env.mediaDir, item.source.path) : item.source.url;
  }

  update(id: string, patch: { title?: unknown; enabled?: unknown; originalDate?: unknown }): LibraryItem {
    const item = this.get(id);
    if (!item) throw new Error("Not found");
    if (typeof patch.title === "string" && patch.title.trim()) item.title = patch.title.trim().slice(0, 200);
    if (typeof patch.enabled === "boolean") {
      item.enabled = patch.enabled;
      // Turning a video back on gives it another try after a playback error. A missing file stays flagged.
      if (patch.enabled && item.error && !isMissing(item.error)) item.error = null;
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
      if (enabled && item.error && !isMissing(item.error)) item.error = null;
      changed++;
    }
    if (changed) this.save();
    return changed;
  }

  /** Removes the entry only. Files in the media folder are never deleted. */
  remove(id: string): boolean {
    const before = this.items.length;
    const item = this.get(id);
    if (item?.source.type === "file" || item?.listedBy) {
      this.removed[id] = this.inputFor(item);
      this.saveFolders();
    }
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
    // A drive that went away during playback counts as missing, so the next scan clears it once it's back.
    const gone = item.source.type === "file" && NOT_THERE.test(message);
    item.error = gone && item.source.type === "file" ? (path.isAbsolute(item.source.path) ? MISSING_IN_FOLDER : MISSING) : message.slice(0, 300);
    this.save();
  }
}

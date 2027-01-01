import { spawn } from "node:child_process";
import { randomUUID } from "node:crypto";
import { existsSync, mkdirSync, readdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import path from "node:path";
import type { Env, PlayOrder, Settings } from "./config.js";
import type { Library, LibraryItem } from "./library.js";
import { isOn } from "./features.js";
import { logger } from "./log.js";
import type { Playlist } from "./playlist.js";
import type { Overlay, Streamer } from "./streamer.js";
import type { VodManager } from "./vod/vod.js";

/**
 * What the channel shows besides the loop itself:
 *   live:      relay your real live stream while you're on, then go back to the loop
 *   schedule:  blocks of the week that play only videos from one folder, in their own order
 *   overlays:  now playing title, a countdown to your next live stream, and an image slot (such as a sponsor)
 */
export type Corner = "top-left" | "top-right" | "bottom-left" | "bottom-right";
export interface Block {
  id: string;
  name: string;
  /** 0 = Sunday ... 6 = Saturday */
  days: number[];
  /** "HH:MM" in the server's time zone (TZ). A block that ends before it starts runs past midnight. */
  start: string;
  end: string;
  /** Folder inside the channel's media folder, such as "highlights". Empty means the whole library. */
  folder: string;
  order: PlayOrder | "";
  /** Cut to the block when it starts, instead of waiting for the current video to end. */
  cutIn: boolean;
}

export interface OnAirSettings {
  live: {
    enabled: boolean;
    /** obs: the stream you send to the Uploads tab's SRT address. link: a page like twitch.tv/you, read with yt-dlp. */
    source: "obs" | "link";
    link: string;
    checkSec: number;
    title: string;
  };
  schedule: { enabled: boolean; blocks: Block[] };
  overlays: {
    nowPlaying: { enabled: boolean; text: string; corner: Corner; size: number };
    countdown: {
      enabled: boolean;
      text: string;
      /** "Mon 19:00" for weekly, or a full date and time for one-offs. */
      times: string[];
      /** Only show it when the next live stream is this close. */
      withinHours: number;
      corner: Corner;
      size: number;
    };
    image: { enabled: boolean; file: string; corner: Corner; widthPct: number; everyMin: number; forSec: number };
  };
}

export const DEFAULT_ONAIR: OnAirSettings = {
  live: { enabled: false, source: "obs", link: "", checkSec: 60, title: "🔴 LIVE now" },
  schedule: { enabled: false, blocks: [] },
  overlays: {
    nowPlaying: { enabled: false, text: "{title}", corner: "bottom-left", size: 34 },
    countdown: { enabled: false, text: "Live in {countdown}", times: [], withinHours: 24, corner: "top-right", size: 34 },
    image: { enabled: false, file: "", corner: "top-left", widthPct: 18, everyMin: 10, forSec: 20 },
  },
};

const CORNERS: Corner[] = ["top-left", "top-right", "bottom-left", "bottom-right"];
const ORDERS = ["sequential", "newest", "shuffle", "smart-shuffle"];
const DAYS = ["sun", "mon", "tue", "wed", "thu", "fri", "sat"];
const IMAGE_EXT = [".png", ".jpg", ".jpeg", ".webp"];
const FONTS = [
  process.env.OVERLAY_FONT ?? "",
  "/usr/share/fonts/dejavu/DejaVuSans-Bold.ttf",
  "/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf",
  "/usr/share/fonts/TTF/DejaVuSans-Bold.ttf",
  "/System/Library/Fonts/Supplemental/Arial Bold.ttf",
  "C:/Windows/Fonts/arialbd.ttf",
];

const str = (v: unknown, max = 200) => (typeof v === "string" ? v.slice(0, max) : "");
const num = (v: unknown, def: number, min: number, max: number) => {
  const n = Number(v);
  return Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : def;
};
const corner = (v: unknown, def: Corner): Corner => (CORNERS.includes(v as Corner) ? (v as Corner) : def);
const hhmm = (v: unknown, def: string) => (typeof v === "string" && /^([01]\d|2[0-3]):[0-5]\d$/.test(v) ? v : def);
const minutes = (t: string) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3, 5));

/** Clean settings from the dashboard. Unknown keys are dropped and every value is checked. */
export function cleanOnAir(raw: any, prev: OnAirSettings = DEFAULT_ONAIR): OnAirSettings {
  const r = raw ?? {};
  const l = r.live ?? {};
  const o = r.overlays ?? {};
  const np = o.nowPlaying ?? {};
  const cd = o.countdown ?? {};
  const im = o.image ?? {};
  const live: OnAirSettings["live"] = {
    enabled: l.enabled === true,
    source: l.source === "link" ? "link" : "obs",
    link: str(l.link, 500).trim(),
    checkSec: Math.round(num(l.checkSec, 60, 20, 900)),
    title: str(l.title, 140).trim() || DEFAULT_ONAIR.live.title,
  };
  if (live.source === "link" && live.link) {
    let u: URL;
    try {
      u = new URL(live.link);
    } catch {
      throw new Error("Paste the full link to your live channel, for example https://www.twitch.tv/yourname");
    }
    if (u.protocol !== "https:" && u.protocol !== "http:") throw new Error("The live link must start with https://");
  }
  const blocks: Block[] = (Array.isArray(r.schedule?.blocks) ? r.schedule.blocks : []).slice(0, 50).map((b: any) => {
    const folder = str(b?.folder, 200).trim().replace(/\\/g, "/").replace(/^\/+|\/+$/g, "");
    if (folder.split("/").some((p: string) => p === "..")) throw new Error("A block's folder must be inside the channel's media folder");
    return {
      id: str(b?.id, 40) || randomUUID().slice(0, 8),
      name: str(b?.name, 80).trim() || "Block",
      days: (Array.isArray(b?.days) ? b.days : []).map(Number).filter((d: number) => Number.isInteger(d) && d >= 0 && d <= 6).filter((d: number, i: number, a: number[]) => a.indexOf(d) === i).sort(),
      start: hhmm(b?.start, "00:00"),
      end: hhmm(b?.end, "00:00"),
      folder,
      order: ORDERS.includes(b?.order) ? b.order : "",
      cutIn: b?.cutIn === true,
    };
  });
  const times = (Array.isArray(cd.times) ? cd.times : []).map((t: unknown) => str(t, 40).trim()).filter(Boolean).slice(0, 30);
  for (const t of times) if (parseLiveTime(t, new Date()) === null) throw new Error(`"${t}" isn't a time I can read. Use "Mon 19:00" or "2027-01-05 19:00".`);
  const file = path.basename(str(im.file, 200));
  if (file && !IMAGE_EXT.includes(path.extname(file).toLowerCase())) throw new Error("The overlay image must be a PNG, JPG or WebP");
  void prev;
  return {
    live,
    schedule: { enabled: r.schedule?.enabled === true, blocks },
    overlays: {
      nowPlaying: { enabled: np.enabled === true, text: str(np.text, 140) || "{title}", corner: corner(np.corner, "bottom-left"), size: Math.round(num(np.size, 34, 12, 120)) },
      countdown: {
        enabled: cd.enabled === true, text: str(cd.text, 140) || "Live in {countdown}", times,
        withinHours: num(cd.withinHours, 24, 1, 24 * 14), corner: corner(cd.corner, "top-right"), size: Math.round(num(cd.size, 34, 12, 120)),
      },
      image: {
        enabled: im.enabled === true, file, corner: corner(im.corner, "top-left"), widthPct: Math.round(num(im.widthPct, 18, 5, 60)),
        everyMin: num(im.everyMin, 10, 1, 240), forSec: Math.round(num(im.forSec, 20, 3, 600)),
      },
    },
  };
}

/** The next time (ms) for "Mon 19:00" (weekly) or "2027-01-05 19:00" (once), after `now`. Null if unreadable. */
export function parseLiveTime(text: string, now: Date): number | null {
  const weekly = /^(sun|mon|tue|wed|thu|fri|sat)[a-z]*\.?\s+([01]?\d|2[0-3]):([0-5]\d)$/i.exec(text.trim());
  if (weekly) {
    const day = DAYS.indexOf(weekly[1].toLowerCase());
    const d = new Date(now);
    d.setHours(Number(weekly[2]), Number(weekly[3]), 0, 0);
    let add = (day - d.getDay() + 7) % 7;
    if (add === 0 && d.getTime() <= now.getTime()) add = 7;
    d.setDate(d.getDate() + add);
    return d.getTime();
  }
  const once = /^(\d{4})-(\d{2})-(\d{2})[ T]([01]?\d|2[0-3]):([0-5]\d)$/.exec(text.trim());
  if (once) {
    const d = new Date(Number(once[1]), Number(once[2]) - 1, Number(once[3]), Number(once[4]), Number(once[5]));
    return Number.isNaN(d.getTime()) ? null : d.getTime();
  }
  return null;
}

/** The soonest upcoming live time, or null. */
export function nextLive(times: string[], now: Date): number | null {
  let best: number | null = null;
  for (const t of times) {
    const at = parseLiveTime(t, now);
    if (at !== null && at > now.getTime() && (best === null || at < best)) best = at;
  }
  return best;
}

export function formatCountdown(ms: number): string {
  const sec = Math.max(0, Math.floor(ms / 1000));
  const d = Math.floor(sec / 86400), h = Math.floor((sec % 86400) / 3600), m = Math.floor((sec % 3600) / 60), s = sec % 60;
  if (d) return `${d}d ${h}h`;
  if (h) return `${h}h ${String(m).padStart(2, "0")}m`;
  return `${m}:${String(s).padStart(2, "0")}`;
}

/** The block on air at `now`, if any. Blocks that end before they start run past midnight into the next day. */
export function activeBlock(blocks: Block[], now: Date): Block | null {
  const day = now.getDay();
  const t = now.getHours() * 60 + now.getMinutes();
  for (const b of blocks) {
    const s = minutes(b.start), e = minutes(b.end);
    if (s === e) continue;
    if (s < e) {
      if (b.days.includes(day) && t >= s && t < e) return b;
    } else {
      if (b.days.includes(day) && t >= s) return b;
      if (b.days.includes((day + 6) % 7) && t < e) return b;
    }
  }
  return null;
}

/** Quote a value for an ffmpeg filter graph option. */
export function filterQuote(v: string): string {
  return "'" + v.replace(/\\/g, "/").replace(/'/g, "'\\''").replace(/:/g, "\\:") + "'";
}

/** Where drawtext puts text: a corner, `margin` pixels in. */
function textAt(c: Corner, margin: number): string {
  return `x=${c.endsWith("left") ? margin : `w-text_w-${margin}`}:y=${c.startsWith("top") ? margin : `h-text_h-${margin}`}`;
}

/** Where overlay puts an image: a corner, `margin` pixels in. */
function imageAt(c: Corner, margin: number): string {
  return `x=${c.endsWith("left") ? margin : `W-w-${margin}`}:y=${c.startsWith("top") ? margin : `H-h-${margin}`}`;
}

/** Atomic write, so ffmpeg's drawtext never reads a half-written file. */
function writeText(file: string, text: string): void {
  const tmp = file + ".tmp";
  writeFileSync(tmp, text);
  renameSync(tmp, file);
}

export class OnAir {
  settings: OnAirSettings = structuredClone(DEFAULT_ONAIR);
  /** The block on air right now, for the dashboard. */
  block: Block | null = null;
  private file: string;
  private overlayDir: string;
  private textDir: string;
  private log;
  private timer: NodeJS.Timeout | null = null;
  private liveTimer: NodeJS.Timeout | null = null;
  private checking = false;
  private lastBlockId: string | null = null;
  private font: string | null;
  /** Exposed for tests. */
  ytdlp: string;
  liveFeedPort: number;

  constructor(
    private env: Env,
    private dataDir: string,
    private mediaDir: string,
    private library: Library,
    private playlist: Playlist,
    private streamer: Streamer,
    private vod: VodManager | null,
    private channelSettings: () => Settings,
    scope = "onair",
  ) {
    this.log = logger(scope);
    this.ytdlp = env.ytdlp;
    this.file = path.join(dataDir, "onair.json");
    this.overlayDir = path.join(mediaDir, "overlays");
    this.textDir = path.join(dataDir, "overlay");
    mkdirSync(this.textDir, { recursive: true });
    this.font = FONTS.find((f) => f && existsSync(f)) ?? null;
    if (existsSync(this.file)) {
      try {
        this.settings = cleanOnAir(JSON.parse(readFileSync(this.file, "utf8")));
      } catch (err) {
        this.log.error(`Could not read onair.json: ${(err as Error).message}`);
      }
    }
    // The recorder sends a copy of what OBS sends to this local port, for the live relay.
    this.liveFeedPort = (vod?.settings.ingest.port ?? 9000) + 10000;
    streamer.overlayFor = (now, size) => this.overlay(now, size);
    // After a restart or a reconnect, go back to the live stream at once if you're still live.
    streamer.on("session", () => setTimeout(() => void this.checkLive(), 500));
  }

  start(): void {
    this.apply();
    if (!this.timer) this.timer = setInterval(() => this.tick(), 1000);
    this.tick();
  }

  stop(): void {
    if (this.timer) clearInterval(this.timer);
    if (this.liveTimer) clearInterval(this.liveTimer);
    this.timer = this.liveTimer = null;
  }

  update(raw: unknown): OnAirSettings {
    const next = cleanOnAir(raw, this.settings);
    const prevLive = JSON.stringify(this.settings.live);
    this.settings = next;
    const tmp = this.file + ".tmp";
    writeFileSync(tmp, JSON.stringify(next, null, 2));
    renameSync(tmp, this.file);
    this.lastBlockId = "changed";
    if (prevLive !== JSON.stringify(next.live)) {
      if (!next.live.enabled && this.streamer.isLive) this.streamer.endLive("The live relay was turned off");
      this.apply();
    }
    this.tick();
    return this.settings;
  }

  /** Images you can pick for the image slot: files in media/<channel>/overlays. */
  images(): string[] {
    try {
      return readdirSync(this.overlayDir).filter((f) => IMAGE_EXT.includes(path.extname(f).toLowerCase())).sort();
    } catch {
      return [];
    }
  }

  get fontFound(): boolean {
    return !!this.font;
  }

  /** The live relay runs only when it's ticked and the LIVE_RELAY feature is on. */
  private get liveOn(): boolean {
    return this.settings.live.enabled && isOn("LIVE_RELAY");
  }

  private apply(): void {
    if (this.vod) this.vod.liveFeed = this.liveOn && this.settings.live.source === "obs" ? this.liveFeedPort : null;
    if (this.liveTimer) clearInterval(this.liveTimer);
    this.liveTimer = null;
    if (!this.liveOn) return;
    // OBS is checked often because it's only a look at the recorder. A link needs yt-dlp, so it's checked less often.
    const every = this.settings.live.source === "obs" ? 3000 : this.settings.live.checkSec * 1000;
    this.liveTimer = setInterval(() => void this.checkLive(), every);
  }

  private tick(): void {
    // Schedule: switch the rotation when the block changes.
    const s = this.settings.schedule;
    const block = s.enabled && isOn("SCHEDULE") ? activeBlock(s.blocks, new Date()) : null;
    this.block = block;
    const id = block?.id ?? null;
    if (id !== this.lastBlockId) {
      const first = this.lastBlockId === null;
      this.lastBlockId = id;
      if (block) {
        const prefix = block.folder ? block.folder + "/" : "";
        const filter = (i: LibraryItem) => !prefix || (i.source.type === "file" && this.library.placeOf(i).startsWith(prefix));
        this.playlist.setBlock({ key: `${block.id}:${block.folder}:${block.order}`, filter, order: block.order || null });
        if (!first) this.log.info(`Schedule: ${block.name} is on now${block.folder ? ` (videos in ${block.folder})` : ""}`);
        if (block.cutIn && !first && this.streamer.state === "on-air" && !this.streamer.isLive) this.streamer.skip();
      } else {
        this.playlist.setBlock(null);
      }
    }
    // Countdown text, written every second for ffmpeg to read.
    const cd = this.settings.overlays.countdown;
    if (cd.enabled && isOn("OVERLAYS")) {
      const now = new Date();
      const at = nextLive(cd.times, now);
      const show = !this.streamer.isLive && at !== null && at - now.getTime() <= cd.withinHours * 3600_000;
      writeText(path.join(this.textDir, "countdown.txt"), show ? cd.text.replace(/\{countdown\}/g, formatCountdown(at! - now.getTime())) : "");
    }
  }

  /** Is your live stream on? Returns the input for ffmpeg, or null. */
  private async liveInput(): Promise<{ input: string; realtime: boolean } | null> {
    const l = this.settings.live;
    if (l.source === "obs") {
      return this.vod?.live && this.vod.live.bytes > 0 ? { input: `udp://127.0.0.1:${this.liveFeedPort}?timeout=5000000&overrun_nonfatal=1&fifo_size=1000000`, realtime: false } : null;
    }
    if (!l.link) return null;
    // is_live: a link to an ordinary video or past broadcast prints nothing, so it never interrupts the loop.
    const res = await new Promise<{ code: number; out: string }>((resolve) => {
      const child = spawn(this.ytdlp, ["-g", "--no-warnings", "--no-playlist", "--match-filters", "is_live", "-f", "best[height<=1080]/best", "--", l.link], { stdio: ["ignore", "pipe", "ignore"], windowsHide: true });
      let out = "";
      const timer = setTimeout(() => child.kill("SIGKILL"), 45_000);
      child.stdout.on("data", (d) => (out += d));
      child.on("error", () => { clearTimeout(timer); resolve({ code: -1, out: "" }); });
      child.on("close", (code) => { clearTimeout(timer); resolve({ code: code ?? -1, out }); });
    });
    const url = res.out.trim().split("\n")[0];
    return res.code === 0 && /^https?:\/\//.test(url) ? { input: url, realtime: true } : null;
  }

  async checkLive(): Promise<void> {
    if (this.checking || !this.liveOn) return;
    if (this.streamer.state === "stopped") return;
    this.checking = true;
    try {
      const live = await this.liveInput();
      if (live && !this.streamer.isLive) await this.streamer.goLive(live.input, this.settings.live.title, live.realtime);
      else if (!live && this.streamer.isLive) this.streamer.endLive();
    } finally {
      this.checking = false;
    }
  }

  /** Layers for one producer. Text comes from files, so titles never need escaping and the countdown can tick. */
  overlay(now: { item: LibraryItem; isStinger: boolean; isLive: boolean }, size: { w: number; h: number }): Overlay | null {
    if (!isOn("OVERLAYS")) return null;
    const o = this.settings.overlays;
    const scale = size.h / 1080;
    const steps: Array<(inp: string, out: string, images: string[]) => string> = [];
    const inputs: string[][] = [];
    const font = this.font ? `fontfile=${filterQuote(this.font)}:` : "";
    const textStyle = (px: number) => `${font}fontsize=${Math.round(px * scale)}:fontcolor=white:box=1:boxcolor=black@0.55:boxborderw=${Math.round(14 * scale)}:expansion=none:reload=1`;
    const margin = Math.round(40 * scale);
    if (o.nowPlaying.enabled && !now.isStinger) {
      const file = path.join(this.textDir, "now.txt");
      const title = now.isLive ? now.item.title : o.nowPlaying.text.replace(/\{title\}/g, now.item.title).replace(/\{date\}/g, now.item.originalDate ? new Date(now.item.originalDate).toLocaleDateString("en-US", { year: "numeric", month: "short", day: "numeric" }) : "");
      writeText(file, title);
      steps.push((inp, out) => `${inp}drawtext=${textStyle(o.nowPlaying.size)}:textfile=${filterQuote(file)}:${textAt(o.nowPlaying.corner, margin)}${out}`);
    }
    if (o.countdown.enabled && !now.isLive) {
      const file = path.join(this.textDir, "countdown.txt");
      if (!existsSync(file)) writeText(file, "");
      steps.push((inp, out) => `${inp}drawtext=${textStyle(o.countdown.size)}:textfile=${filterQuote(file)}:${textAt(o.countdown.corner, margin)}${out}`);
    }
    if (o.image.enabled && o.image.file) {
      const img = path.join(this.overlayDir, path.basename(o.image.file));
      if (existsSync(img)) {
        inputs.push(["-loop", "1", "-framerate", "1", "-i", img]);
        const w = Math.round((size.w * o.image.widthPct) / 100 / 2) * 2;
        const every = Math.round(o.image.everyMin * 60);
        steps.push((inp, out, images) =>
          `${images[0]}scale=${w}:-2,format=rgba[img];${inp}[img]overlay=${imageAt(o.image.corner, margin)}:eof_action=pass:enable=${filterQuote(`lt(mod(t,${every}),${o.image.forSec})`)}${out}`);
      }
    }
    if (!steps.length) return null;
    return {
      inputs,
      graph: (base, out, images) => {
        const parts: string[] = [];
        let cur = base;
        steps.forEach((step, i) => {
          const next = i === steps.length - 1 ? out : `[ov${i}]`;
          parts.push(step(cur, next, images));
          cur = next;
        });
        return parts.join(";");
      },
    };
  }
}

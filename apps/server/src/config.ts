import { randomBytes, randomUUID } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import path from "node:path";
import { logger } from "./log.js";

const log = logger("config");

export type PlayOrder = "sequential" | "newest" | "shuffle" | "smart-shuffle";
export type Quality = "copy" | "720p30" | "1080p30" | "1080p60";
export type Platform = "twitch" | "youtube" | "kick" | "custom";

export interface Destination {
  id: string;
  name: string;
  platform: Platform;
  /** RTMP(S) server address, e.g. rtmp://live.twitch.tv/app */
  url: string;
  /** Stream key, appended to url. Never returned by the API. */
  key: string;
  enabled: boolean;
}

export interface Settings {
  channelName: string;
  /** Public page where viewers watch the rerun channel. */
  watchUrl: string;
  autoStart: boolean;
  playback: {
    order: PlayOrder;
    /** Library id of a short clip to play between items, or null. */
    stingerId: string | null;
    /** In smart-shuffle, an item can't repeat until this share of the library has played (0-1). */
    repeatGap: number;
  };
  output: {
    quality: Quality;
    videoBitrateKbps: number;
    audioBitrateKbps: number;
    /** Restart the broadcast after this many hours. Twitch ends broadcasts at 48h. */
    restartAfterHours: number;
    /** Seconds to stay off air during a scheduled restart, so the platform starts a new broadcast. */
    restartGapSec: number;
    preset: string;
  };
  destinations: Destination[];
  titleTemplate: string;
  twitch: {
    enabled: boolean;
    /** Login of the 24/7 rerun channel. The bot speaks as this account. */
    rerunChannel: string;
    /** User access token for the rerun account (chat:read chat:edit channel:manage:broadcast). */
    oauthToken: string;
    clientId: string;
    /** Login of the streamer's main channel to watch for go-live. */
    mainChannel: string;
    updateTitle: boolean;
    commands: boolean;
    liveAlerts: boolean;
  };
  discordWebhookUrl: string;
  votes: {
    enabled: boolean;
    options: number;
  };
  messages: {
    liveAlert: string;
    now: string;
    next: string;
    live: string;
    offline: string;
    voteOpen: string;
    voteCounted: string;
    commands: string;
  };
}

export const DEFAULT_SETTINGS: Settings = {
  channelName: "My 24/7 channel",
  watchUrl: "",
  autoStart: false,
  playback: { order: "sequential", stingerId: null, repeatGap: 0.5 },
  output: { quality: "1080p30", videoBitrateKbps: 4500, audioBitrateKbps: 160, restartAfterHours: 47.5, restartGapSec: 45, preset: "veryfast" },
  destinations: [],
  titleTemplate: "[24/7 Rerun] {title}",
  twitch: {
    enabled: false,
    rerunChannel: "",
    oauthToken: "",
    clientId: "",
    mainChannel: "",
    updateTitle: true,
    commands: true,
    liveAlerts: true,
  },
  discordWebhookUrl: "",
  votes: { enabled: false, options: 3 },
  messages: {
    liveAlert: "🔴 {main} is live right now: {liveTitle}. Come say hi at {liveUrl}",
    now: "Now playing: {title}. {remaining} left.",
    next: "Up next: {next}. Starts in {remaining}.",
    live: "{main} has been live for {liveFor}: {liveUrl}",
    offline: "{main} is offline right now. You're watching a rerun. Follow to get notified!",
    voteOpen: "Vote for what plays next! {options}. Type !vote and a number.",
    voteCounted: "Vote counted. Option {leader} leads with {votes} votes.",
    commands: "Commands: !now, !next, !live, !vote <number>, !clip",
  },
};

export interface Env {
  port: number;
  host: string;
  dataDir: string;
  mediaDir: string;
  ffmpeg: string;
  ffprobe: string;
  ytdlp: string;
  /** Path to an Electron program yt-dlp can use as Node, which it needs for YouTube. Set by the desktop app. */
  ytdlpElectron: string;
  adminToken: string;
  /** Client ID of a public Twitch application, for "Sign in with Twitch". Empty hides the button. */
  twitchClientId: string;
  /** Running inside the desktop app: folders anywhere on the PC can be added, and they are watched for new videos. */
  desktop: boolean;
}

function ensureDir(dir: string): string {
  if (!existsSync(dir)) mkdirSync(dir, { recursive: true });
  return dir;
}

export function loadEnv(): Env {
  const dataDir = ensureDir(path.resolve(process.env.DATA_DIR ?? "./data"));
  const mediaDir = ensureDir(path.resolve(process.env.MEDIA_DIR ?? "./media"));
  let adminToken = process.env.ADMIN_TOKEN?.trim() ?? "";
  const tokenFile = path.join(dataDir, "admin-token");
  if (!adminToken) {
    if (existsSync(tokenFile)) {
      adminToken = readFileSync(tokenFile, "utf8").trim();
    } else {
      adminToken = randomBytes(24).toString("base64url");
      writeFileSync(tokenFile, adminToken + "\n", { mode: 0o600 });
      log.warn(`No ADMIN_TOKEN set. Generated one and saved it to ${tokenFile} (the token itself is never logged)`);
    }
  }
  return {
    port: Number(process.env.PORT ?? 8080),
    host: process.env.HOST ?? "0.0.0.0",
    dataDir,
    mediaDir,
    ffmpeg: process.env.FFMPEG_PATH ?? "ffmpeg",
    ffprobe: process.env.FFPROBE_PATH ?? "ffprobe",
    ytdlp: process.env.YTDLP_PATH ?? "yt-dlp",
    ytdlpElectron: process.env.YTDLP_ELECTRON ?? "",
    adminToken,
    twitchClientId: process.env.TWITCH_CLIENT_ID?.trim() ?? "",
    desktop: process.env.FOREVERSTREAM_DESKTOP === "1",
  };
}

function isObject(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

/** Deep-merge known keys only, so stale or unknown fields in a file or request are ignored. */
export function mergeKnown<T>(base: T, patch: unknown): T {
  if (!isObject(base) || !isObject(patch)) {
    if (patch === undefined) return base;
    if (Array.isArray(base)) return (Array.isArray(patch) ? patch : base) as T;
    if (typeof patch === "number" && !Number.isFinite(patch)) return base;
    if (typeof patch === typeof base || (base === null && (typeof patch === "string" || patch === null))) return patch as T;
    return base;
  }
  const out: Record<string, unknown> = { ...base };
  for (const key of Object.keys(base)) {
    if (key in patch) out[key] = mergeKnown((base as Record<string, unknown>)[key], patch[key]);
  }
  return out as T;
}

/**
 * Only streaming addresses are accepted as destinations. A plain file path would let anyone who can edit settings
 * make ffmpeg write over files on the server. Set ALLOW_FILE_DESTINATIONS=1 to allow paths for local testing.
 */
export function validDestinationUrl(url: string): boolean {
  if (/^(rtmps?|srt):\/\//i.test(url)) return true;
  return process.env.ALLOW_FILE_DESTINATIONS === "1" && path.isAbsolute(url);
}

export function normalizeDestinations(list: unknown, previous: Destination[]): Destination[] {
  if (!Array.isArray(list)) return previous;
  const bad = list.filter(isObject).map((d) => (typeof d.url === "string" ? d.url.trim() : "")).filter((u) => u && !validDestinationUrl(u));
  if (bad.length) throw new Error(`Destinations must start with rtmp://, rtmps:// or srt:// (got ${bad[0].slice(0, 60)})`);
  return list.filter(isObject).map((d) => {
    const prev = previous.find((p) => p.id === d.id);
    const platform = (["twitch", "youtube", "kick", "custom"] as const).includes(d.platform as Platform)
      ? (d.platform as Platform)
      : "custom";
    const key = typeof d.key === "string" && d.key !== "" && d.key !== MASK ? d.key : prev?.key ?? "";
    return {
      id: typeof d.id === "string" && d.id ? d.id : randomUUID(),
      name: typeof d.name === "string" && d.name ? d.name : platform,
      platform,
      url: typeof d.url === "string" ? d.url.trim() : "",
      key,
      enabled: d.enabled !== false,
    };
  });
}

export const MASK = "••••••••";
const PRESETS = ["ultrafast", "superfast", "veryfast", "faster", "fast", "medium", "slow"];

export class SettingsStore {
  private file: string;
  settings: Settings;
  private listeners: Array<(s: Settings, prev: Settings) => void> = [];

  constructor(dataDir: string) {
    this.file = path.join(dataDir, "settings.json");
    this.settings = structuredClone(DEFAULT_SETTINGS);
    if (existsSync(this.file)) {
      try {
        const raw = JSON.parse(readFileSync(this.file, "utf8"));
        this.settings = mergeKnown(this.settings, raw);
        try {
          this.settings.destinations = normalizeDestinations(raw.destinations, []);
        } catch (err) {
          log.warn(`Ignoring destinations in ${this.file}: ${(err as Error).message}`);
        }
      } catch (err) {
        log.error(`Could not read ${this.file}: ${(err as Error).message}. Using defaults.`);
      }
    }
  }

  onChange(fn: (s: Settings, prev: Settings) => void): void {
    this.listeners.push(fn);
  }

  update(patch: unknown): Settings {
    const prev = this.settings;
    const next = mergeKnown(prev, patch);
    if (isObject(patch) && "destinations" in patch) {
      next.destinations = normalizeDestinations(patch.destinations, prev.destinations);
    }
    if (isObject(patch) && isObject(patch.twitch) && patch.twitch.oauthToken === MASK) {
      next.twitch.oauthToken = prev.twitch.oauthToken;
    }
    if (isObject(patch) && patch.discordWebhookUrl === MASK) next.discordWebhookUrl = prev.discordWebhookUrl;
    if (isObject(patch) && isObject(patch.playback) && patch.playback.stingerId === null) next.playback.stingerId = null;
    next.output.restartAfterHours = Math.min(Math.max(next.output.restartAfterHours, 0.5), 47.9);
    // Values that go straight into ffmpeg arguments are checked against known choices.
    if (!(["copy", "720p30", "1080p30", "1080p60"] as const).includes(next.output.quality)) next.output.quality = prev.output.quality;
    if (!PRESETS.includes(next.output.preset)) next.output.preset = prev.output.preset;
    if (!(["sequential", "newest", "shuffle", "smart-shuffle"] as const).includes(next.playback.order)) next.playback.order = prev.playback.order;
    next.output.videoBitrateKbps = Math.min(Math.max(Math.round(next.output.videoBitrateKbps), 300), 20000);
    next.output.audioBitrateKbps = Math.min(Math.max(Math.round(next.output.audioBitrateKbps), 64), 320);
    next.output.restartGapSec = Math.min(Math.max(next.output.restartGapSec, 0), 600);
    next.votes.options = Math.min(Math.max(Math.round(next.votes.options), 2), 5);
    next.playback.repeatGap = Math.min(Math.max(next.playback.repeatGap, 0), 0.95);
    this.settings = next;
    this.save();
    for (const fn of this.listeners) fn(next, prev);
    return next;
  }

  /** Settings safe to send to the dashboard: secrets replaced by a mask. */
  redacted(): Settings {
    const s = structuredClone(this.settings);
    s.destinations = s.destinations.map((d) => ({ ...d, key: d.key ? MASK : "" }));
    if (s.twitch.oauthToken) s.twitch.oauthToken = MASK;
    if (s.discordWebhookUrl) s.discordWebhookUrl = MASK;
    return s;
  }

  private save(): void {
    const tmp = this.file + ".tmp";
    writeFileSync(tmp, JSON.stringify(this.settings, null, 2), { mode: 0o600 });
    renameSync(tmp, this.file);
  }
}

import { randomUUID } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, readdirSync, renameSync, writeFileSync } from "node:fs";
import path from "node:path";
import { Analytics } from "./analytics.js";
import { clipper } from "./clipper.js";
import { Community } from "./community.js";
import { isOn } from "./features.js";
import { SettingsStore, type Env } from "./config.js";
import { Library } from "./library.js";
import { logger } from "./log.js";
import { OnAir } from "./onair.js";
import { Playlist } from "./playlist.js";
import { SourceSync } from "./sources.js";
import { Streamer } from "./streamer.js";
import { TwitchLogin } from "./twitch-login.js";
import { VodManager } from "./vod/vod.js";

const log = logger("channels");

export interface ChannelMeta {
  id: string;
  /** URL-safe name, also the channel's media folder name. */
  slug: string;
  name: string;
  createdAt: string;
}

/** Everything one 24/7 channel needs. Each channel has its own media folder, library, settings and stream. */
export class Channel {
  settings: SettingsStore;
  library: Library;
  playlist: Playlist;
  streamer: Streamer;
  analytics: Analytics;
  community: Community;
  onair: OnAir;
  vod: VodManager;
  sources: SourceSync;
  twitchLogin: TwitchLogin;
  dataDir: string;
  mediaDir: string;
  private autoStartPending = false;
  private closed = false;

  constructor(public meta: ChannelMeta, env: Env) {
    this.dataDir = path.join(env.dataDir, "channels", meta.id);
    this.mediaDir = path.join(env.mediaDir, meta.slug);
    mkdirSync(this.dataDir, { recursive: true });
    mkdirSync(this.mediaDir, { recursive: true });
    const chEnv: Env = { ...env, dataDir: this.dataDir, mediaDir: this.mediaDir };
    const tag = meta.slug;
    this.settings = new SettingsStore(this.dataDir);
    if (this.settings.settings.channelName === "My 24/7 channel") this.settings.update({ channelName: meta.name });
    // Older versions renamed only one of the two when the name was changed in Settings.
    const name = this.settings.settings.channelName.trim().slice(0, 80);
    if (name) meta.name = name;
    this.library = new Library(chEnv, `library:${tag}`);
    this.playlist = new Playlist(this.library, this.dataDir, () => this.settings.settings.playback.order, () => this.settings.settings.playback.repeatGap);
    this.library.onScanChange = () => this.playlist.refresh(this.streamer.placeId);
    this.streamer = new Streamer(chEnv, this.library, this.playlist, () => this.settings.settings, `stream:${tag}`);
    this.analytics = new Analytics(this.dataDir);
    this.community = new Community(() => this.settings.settings, this.streamer, this.playlist, this.analytics, `community:${tag}`);
    this.vod = new VodManager(env, this.dataDir, this.mediaDir, meta.slug, this.library, () => this.settings.settings);
    this.sources = new SourceSync(this.dataDir, this.library, `sources:${tag}`);

    this.twitchLogin = new TwitchLogin(this.dataDir, this.settings, env.twitchClientId, `twitch-login:${tag}`);

    this.settings.onChange((next, prev) => {
      this.community.configure();
      if (next.playback.order !== prev.playback.order) this.playlist.rebuild();
      const destsChanged = JSON.stringify(next.destinations) !== JSON.stringify(prev.destinations);
      // These two only matter at the next new broadcast, so they don't interrupt this one.
      const picture = (o: typeof next.output) => JSON.stringify({ ...o, restartAfterHours: 0, restartGapSec: 0 });
      const outputChanged = picture(next.output) !== picture(prev.output);
      if ((destsChanged || outputChanged) && this.streamer.state !== "stopped") void this.streamer.restart("output settings changed", 2);
    });
    this.streamer.on("item", (now: { isStinger: boolean; isLive?: boolean }) => !now.isStinger && !now.isLive && this.analytics.count("plays"));
    if (clipper.configured && isOn("AUTO_CLIPS")) {
      this.community.onClip = async (user) => {
        const now = this.streamer.now;
        if (!now) return;
        if (now.isLive) throw new Error("Clips of the live relay aren't supported yet");
        if (now.item.source.type === "youtube") throw new Error("Clips of videos streamed from YouTube aren't supported yet");
        const { status, data } = await clipper.json("POST", `/channels/${meta.id}/marker`, {
          itemId: now.item.id, title: now.item.title, path: this.library.inputFor(now.item),
          t: Math.floor(this.streamer.positionSec), reason: `!clip from ${user}`,
        });
        if (status >= 300) throw new Error(data.error ?? `clipper answered ${status}`);
      };
    }
    this.streamer.on("restart", () => this.analytics.count("restarts"));
    this.streamer.on("failure", () => this.analytics.count("errors"));
    this.onair = new OnAir(chEnv, this.dataDir, this.mediaDir, this.library, this.playlist, this.streamer, this.vod, () => this.settings.settings, `onair:${tag}`);
  }

  async init(): Promise<void> {
    // The saved token may have run out while the server was off, so renew it before chat connects.
    void this.twitchLogin.start().finally(() => !this.closed && this.community.configure());
    this.autoStartPending = this.settings.settings.autoStart;
    if (this.library.allowFolders) {
      this.startServices();
      // Added folders can be big or on a slow drive. Open the dashboard now and read them in the background.
      void this.watch();
      return;
    }
    await this.library.scan();
    this.startServices();
    this.tryAutoStart();
  }

  private startServices(): void {
    // Before the recorder starts, so it knows whether to send a copy to the live relay.
    this.onair.start();
    // Switched-off features don't run in the background either.
    if (isOn("UPLOADS")) this.vod.start();
    if (isOn("SOURCES")) this.sources.start();
  }

  /** Desktop app: pick up new recordings. Also starts a channel whose drive wasn't ready when the app opened. */
  async watch(): Promise<void> {
    if (this.library.scanning) return;
    try {
      await this.library.scan({ auto: true });
    } catch (err) {
      log.warn(`${this.meta.slug}: scan failed: ${(err as Error).message}`);
    }
    if (!this.closed) this.tryAutoStart();
  }

  private tryAutoStart(): void {
    if (!this.autoStartPending) return;
    if (!this.settings.settings.autoStart || this.streamer.state !== "stopped") {
      this.autoStartPending = false;
      return;
    }
    this.streamer.start().then(
      () => (this.autoStartPending = false),
      (err) => log.warn(`${this.meta.slug}: auto start skipped: ${(err as Error).message}`),
    );
  }

  tick(): void {
    if (this.streamer.state === "on-air") {
      const now = this.streamer.now;
      this.analytics.onAir(10, now && !now.isStinger && !now.isLive ? now.item.id : null);
    }
  }

  shutdown(): void {
    this.closed = true;
    this.streamer.stop();
    this.onair.stop();
    this.vod.shutdown();
    this.sources.stop();
    this.library.youtube.close();
    this.analytics.close();
    this.twitchLogin.close();
    this.community.close();
  }
}

export function slugify(name: string): string {
  return name.toLowerCase().normalize("NFKD").replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 40) || "channel";
}

export class ChannelManager {
  channels: Channel[] = [];
  private file: string;

  constructor(private env: Env) {
    this.file = path.join(env.dataDir, "channels.json");
  }

  async load(): Promise<void> {
    let metas: ChannelMeta[] = [];
    if (existsSync(this.file)) {
      try {
        metas = JSON.parse(readFileSync(this.file, "utf8"));
      } catch (err) {
        log.error(`Could not read channels.json: ${(err as Error).message}`);
      }
    }
    if (metas.length === 0) metas = [this.migrateOrDefault()];
    for (const meta of metas) {
      const ch = new Channel(meta, this.env);
      this.channels.push(ch);
      await ch.init();
    }
    this.save();
  }

  /**
   * First start: make a "main" channel. A single-channel install from before channels existed keeps
   * its settings, library and position, and its videos are moved into the channel's media folder.
   */
  private migrateOrDefault(): ChannelMeta {
    const meta: ChannelMeta = { id: randomUUID(), slug: "my-channel", name: "My 24/7 channel", createdAt: new Date().toISOString() };
    const chData = path.join(this.env.dataDir, "channels", meta.id);
    const old = ["settings.json", "library.json", "playlist.json", "analytics.json"].filter((f) => existsSync(path.join(this.env.dataDir, f)));
    const looseVideos = readdirSync(this.env.mediaDir).some((n) => /\.(mp4|mkv|mov|flv|webm|ts|m4v|avi)$/i.test(n));
    if (old.length || looseVideos) {
      mkdirSync(chData, { recursive: true });
      for (const f of old) renameSync(path.join(this.env.dataDir, f), path.join(chData, f));
      const target = path.join(this.env.mediaDir, meta.slug);
      mkdirSync(target, { recursive: true });
      for (const name of readdirSync(this.env.mediaDir)) {
        if (name === meta.slug || name.startsWith(".")) continue;
        renameSync(path.join(this.env.mediaDir, name), path.join(target, name));
      }
      try {
        const s = JSON.parse(readFileSync(path.join(chData, "settings.json"), "utf8"));
        if (typeof s.channelName === "string") meta.name = s.channelName;
      } catch { /* keep default name */ }
      log.info(`Moved the existing setup into the channel "${meta.name}"`);
    }
    return meta;
  }

  save(): void {
    const tmp = this.file + ".tmp";
    writeFileSync(tmp, JSON.stringify(this.channels.map((c) => c.meta), null, 2));
    renameSync(tmp, this.file);
  }

  find(idOrSlug: string): Channel | undefined {
    return this.channels.find((c) => c.meta.id === idOrSlug || c.meta.slug === idOrSlug);
  }

  async create(name: unknown, slug?: unknown): Promise<Channel> {
    if (typeof name !== "string" || !name.trim()) throw new Error("Give the channel a name");
    let base = slugify(typeof slug === "string" && slug.trim() ? slug : name);
    if (["deleted", "public"].includes(base)) base = `${base}-channel`;
    let candidate = base;
    for (let i = 2; this.find(candidate); i++) candidate = `${base}-${i}`;
    const meta: ChannelMeta = { id: randomUUID(), slug: candidate, name: name.trim().slice(0, 80), createdAt: new Date().toISOString() };
    const ch = new Channel(meta, this.env);
    this.channels.push(ch);
    await ch.init();
    this.save();
    log.info(`Created channel ${meta.name} (${meta.slug})`);
    return ch;
  }

  rename(ch: Channel, name: unknown): void {
    if (typeof name !== "string" || !name.trim()) throw new Error("Give the channel a name");
    ch.meta.name = name.trim().slice(0, 80);
    ch.settings.update({ channelName: ch.meta.name });
    this.save();
  }

  /**
   * Removes a stopped channel from the server. Its settings and stats are moved to data/channels/deleted,
   * and its media folder is left untouched, so nothing is lost by mistake.
   */
  remove(ch: Channel): void {
    if (this.channels.length <= 1) throw new Error("A server needs at least one channel");
    if (ch.streamer.state !== "stopped") throw new Error("Stop the channel before you remove it");
    ch.shutdown();
    const trash = path.join(this.env.dataDir, "channels", "deleted");
    mkdirSync(trash, { recursive: true });
    renameSync(ch.dataDir, path.join(trash, `${ch.meta.slug}-${Date.now()}`));
    this.channels = this.channels.filter((c) => c !== ch);
    this.save();
    log.info(`Removed channel ${ch.meta.name}; its videos are still in ${ch.mediaDir}`);
  }
}

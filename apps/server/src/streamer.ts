import { spawn, type ChildProcess } from "node:child_process";
import { EventEmitter } from "node:events";
import type { Destination, Env, Settings } from "./config.js";
import { Link, type LinkState } from "./link.js";
import { run, type Library, type LibraryItem } from "./library.js";
import { logger } from "./log.js";
import type { Playlist } from "./playlist.js";
import { YouTubeError, type Opened, type Profile } from "./youtube.js";

const QUALITY: Record<Exclude<Settings["output"]["quality"], "copy">, { w: number; h: number; fps: number }> = {
  "720p30": { w: 1280, h: 720, fps: 30 },
  "1080p30": { w: 1920, h: 1080, fps: 30 },
  "1080p60": { w: 1920, h: 1080, fps: 60 },
};

const TICK_MS = 10_000;
const SLEEP_GAP_MS = 60_000;
/** A broadcast that was connected this long starts over with short waits after it fails. */
const GOOD_MS = 30_000;
/** A YouTube video that ends this much early was cut off, not finished. */
const CUT_OFF_SEC = 20;

/** One broadcast: a connection to each destination. */
interface Session {
  links: Link[];
  /** When the first destination connected. Until then nothing has aired. */
  connectedAt: number | null;
}

export interface NowPlaying {
  item: LibraryItem;
  isStinger: boolean;
  /** Your live stream, relayed in place of the loop. `item` is a stand-in that isn't in the library. */
  isLive?: boolean;
  startedAt: number;
  seekSec: number;
}

/** Extra video layers for a producer: more inputs (such as an image) and filters drawn over the scaled video. */
export interface Overlay {
  /** ffmpeg input arguments, for example ["-loop", "1", "-i", "/media/ch/overlays/ad.png"]. */
  inputs: string[][];
  /** Filters from [base] to [vout]. Input images are [img0], [img1], and so on. */
  graph: (base: string, out: string, images: string[]) => string;
}

export type OverlayFor = (now: { item: LibraryItem; isStinger: boolean; isLive: boolean }, size: { w: number; h: number }) => Overlay | null;

export type StreamState = "stopped" | "starting" | "on-air" | "restarting" | "error";

/**
 * Two-stage pipeline so the outgoing connection never drops between videos:
 *   producer (one per video, real-time, normalised MPEG-TS on stdout)
 *     -> links (one per destination, each copies the same encode and reconnects by itself)
 * The links are restarted on a timer (platform broadcast limits) or when every destination is down, and
 * the current video resumes from where it was.
 */
export class Streamer extends EventEmitter {
  private log: ReturnType<typeof logger>;
  state: StreamState = "stopped";
  now: NowPlaying | null = null;
  sessionStartedAt: number | null = null;
  lastError: string | null = null;

  private session: Session | null = null;
  /** Changes with every Start, so a wait left over from before a Stop can't touch the new run. */
  private run: object | null = null;
  private retryTimer: NodeJS.Timeout | null = null;
  /** Where the loop picks up again while nothing is playing: between broadcasts and while reconnecting. */
  private held: { resume: { item: LibraryItem; seekSec: number } | null } | null = null;
  /** How each destination is doing, by id. Kept while reconnecting. */
  private health = new Map<string, { state: LinkState; problem: string | null }>();
  /** The video started before any destination was connected, so nobody has been told about it yet. */
  private unannounced = false;
  private producer: ChildProcess | null = null;
  private expectedExit = new WeakSet<ChildProcess>();
  private timer: NodeJS.Timeout | null = null;
  private retryDelayMs = 2000;
  private lastWasStinger = false;
  /** A video that is about to play but isn't running yet. Opening one from YouTube takes a few seconds. */
  private opening: { item: LibraryItem; seekSec: number } | null = null;
  /** The YouTube video to go back to, while a saved one fills in because YouTube can't be reached. */
  private waiting: { item: LibraryItem; seekSec: number } | null = null;
  /** Why a saved video is filling in, for the dashboard. */
  youtubeProblem: string | null = null;
  /** Times in a row YouTube cut the current video off within seconds. */
  private cutOffs = 0;
  private wantRunning = false;
  private restarting = false;
  /** Videos in a row that failed within seconds. Several in a row means the problem isn't the videos. */
  private quickFails = 0;
  /** When the timer last ran. A long gap means the computer was asleep. */
  private lastTick = Date.now();
  /** Set by the channel: layers to draw over the video (only when re-encoding). */
  overlayFor: OverlayFor | null = null;
  /** Your live stream while it's being relayed, and where the loop picks up again afterwards. */
  private live: { input: string; title: string; realtime: boolean; fails: number } | null = null;
  private resumeAfterLive: { item: LibraryItem; seekSec: number } | null = null;

  constructor(
    private env: Env,
    private library: Library,
    private playlist: Playlist,
    private getSettings: () => Settings,
    scope = "stream",
  ) {
    super();
    this.log = logger(scope);
  }

  /** What to resume after a restart: the library video, never the live stand-in. */
  private resumePoint(): { item: LibraryItem; seekSec: number } | null {
    if (this.opening) return this.opening;
    if (this.held) return this.held.resume;
    if (this.now?.isLive) return this.resumeAfterLive;
    if (!this.now || this.now.isStinger) return null;
    // Until a destination connects nobody has seen any of it, so failed tries don't use up the video.
    return { item: this.now.item, seekSec: this.session?.connectedAt ? this.positionSec : this.now.seekSec };
  }

  /** Whether the channel is relaying your live stream (or about to). */
  get isLive(): boolean {
    return !!this.live;
  }

  /** The library video the rotation is at: the one playing, or the one a saved video is filling in for. */
  get placeId(): string | undefined {
    return this.waiting?.item.id ?? (this.now?.isStinger ? undefined : this.now?.item.id);
  }

  /** The video being opened to play next, while there is one. */
  get loading(): LibraryItem | null {
    return this.opening?.item ?? null;
  }

  get positionSec(): number {
    if (!this.now) return 0;
    if (this.held) return this.held.resume?.seekSec ?? 0;
    // Time spent asleep doesn't count, or a video would resume hours past where it stopped.
    const until = this.timer ? Math.min(Date.now(), this.lastTick + TICK_MS * 2) : Date.now();
    return this.now.seekSec + Math.max(0, until - this.now.startedAt) / 1000;
  }

  get nextRestartAt(): number | null {
    if (!this.sessionStartedAt) return null;
    return this.sessionStartedAt + this.getSettings().output.restartAfterHours * 3600_000;
  }

  enabledDestinations(): Destination[] {
    return this.getSettings().destinations.filter((d) => d.enabled && d.url);
  }

  /** Each enabled destination with how it's doing. The problem is safe to show publicly. */
  destinationHealth(): Array<{ name: string; platform: string; state: LinkState | null; problem: string | null }> {
    return this.enabledDestinations().map((d) => ({ name: d.name, platform: d.platform, state: null, problem: null, ...this.health.get(d.id) }));
  }

  async start(): Promise<void> {
    if (this.wantRunning) return;
    if (this.enabledDestinations().length === 0) throw new Error("Add and enable at least one destination first");
    if (this.library.playable().length === 0) throw new Error("The library has no playable videos yet");
    this.wantRunning = true;
    this.run = {};
    this.retryDelayMs = 2000;
    const resume = this.playlist.resumePoint;
    const item = resume && this.library.get(resume.id);
    await this.startSession(item ? { item, seekSec: resume!.positionSec } : null);
    this.lastTick = Date.now();
    if (!this.timer && this.wantRunning) this.timer = setInterval(() => this.tick(), TICK_MS);
  }

  stop(): void {
    this.wantRunning = false;
    const resume = this.waiting ?? this.resumePoint();
    this.opening = this.waiting = this.youtubeProblem = null;
    this.cutOffs = 0;
    if (resume) this.playlist.savePosition(resume.item.id, resume.seekSec);
    this.live = null;
    this.resumeAfterLive = null;
    this.killAll();
    this.run = null;
    this.restarting = false;
    this.held = null;
    this.health.clear();
    this.lastError = null;
    this.now = null;
    this.sessionStartedAt = null;
    this.setState("stopped");
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
  }

  /** Stop the current video and move on. */
  skip(): void {
    if (!this.producer || !this.now || this.now.isLive) return;
    this.log.info(`Skipping ${this.now.item.title}`);
    this.stopProducer();
    if (!this.now.isStinger) this.library.markPlayed(this.now.item.id);
    void this.playNext();
  }

  /** End the current broadcast and start a new one, resuming the same video. */
  async restart(reason: string, gapSec = this.getSettings().output.restartGapSec): Promise<void> {
    // One restart at a time: a timer and a settings change landing together must not start two relays.
    if (!this.wantRunning || this.restarting) return;
    this.restarting = true;
    const run = this.run;
    try {
      this.log.info(`Restarting broadcast: ${reason}`);
      this.emit("restart", reason);
      const resume = this.resumePoint();
      this.killAll();
      this.held = { resume };
      this.health.clear();
      this.setState("restarting");
      const gap = Math.max(0, gapSec) * 1000;
      await new Promise((r) => setTimeout(r, gap));
      if (this.run !== run) return; // stopped during the gap, and maybe started again since
      await this.startSession(resume);
    } finally {
      if (this.run === run) this.restarting = false;
    }
  }

  private setState(s: StreamState): void {
    if (this.state === s) return;
    this.state = s;
    this.emit("state", s);
  }

  private tick(): void {
    const sleptMs = Date.now() - this.lastTick - TICK_MS;
    if (this.wantRunning && sleptMs > SLEEP_GAP_MS && this.state === "on-air" && !this.restarting) {
      // The platforms dropped the connection long ago. Reconnect and pick up where the video was.
      void this.restart(`the computer was asleep for ${Math.round(sleptMs / 60_000)} min`, 2);
      this.lastTick = Date.now();
      return;
    }
    this.lastTick = Date.now();
    if (!this.wantRunning) return;
    const restartAt = this.nextRestartAt;
    if (restartAt && Date.now() >= restartAt && this.state === "on-air" && !this.restarting) {
      void this.restart("scheduled restart before the platform time limit");
      return;
    }
    if (this.state === "on-air" && this.now && !this.now.isLive && !this.opening) {
      // Looking a YouTube video up takes several seconds, so have the next one ready for the end or a skip.
      const next = this.waiting?.item ?? this.playlist.peek();
      if (next?.source.type === "youtube") this.library.youtube.prepare(next.source.id, this.youtubeProfile());
    }
    // A saved video that fills in for YouTube isn't the place to come back to.
    if (this.opening || this.waiting) return;
    // While reconnecting, the video isn't moving, so the saved position mustn't either. A relayed live stream has none.
    if (this.state === "on-air" && this.now && !this.now.isStinger && !this.now.isLive) this.playlist.savePosition(this.now.item.id, this.positionSec);
  }

  /** End the current video. Its output stops reaching the destinations at once, so two videos never mix. */
  private stopProducer(): void {
    const p = this.producer;
    this.producer = null;
    if (!p || p.exitCode !== null) return;
    this.expectedExit.add(p);
    p.kill("SIGTERM");
    setTimeout(() => p.exitCode === null && p.signalCode === null && p.kill("SIGKILL"), 5000).unref();
  }

  private killAll(): void {
    if (this.retryTimer) clearTimeout(this.retryTimer);
    this.retryTimer = null;
    this.stopProducer();
    const session = this.session;
    this.session = null;
    for (const link of session?.links ?? []) link.close();
  }

  private async startSession(resume: { item: LibraryItem; seekSec: number } | null): Promise<void> {
    this.killAll();
    this.setState("starting");
    this.quickFails = 0;
    const dests = this.enabledDestinations();
    if (dests.length === 0) {
      this.fail("Turn on at least one destination");
      return;
    }
    const session: Session = { links: [], connectedAt: null };
    this.session = session;
    this.sessionStartedAt = Date.now();
    for (const dest of dests) {
      session.links.push(new Link({ ffmpeg: this.env.ffmpeg, dest, log: this.log, onChange: () => this.linkChanged(session) }));
    }
    this.noteHealth(session);
    this.log.info(`Broadcast started to ${dests.map((d) => d.name).join(", ")}`);
    this.emit("session", this.sessionStartedAt);
    if (this.live) {
      // A new broadcast while you're live: go straight back to the live stream.
      this.resumeAfterLive = resume;
      await this.playLive();
    } else if (resume) await this.play(resume.item, resume.seekSec, false);
    else await this.playNext();
  }

  private noteHealth(session: Session): void {
    this.health = new Map(session.links.map((l) => [l.dest.id, { state: l.state, problem: l.problem }]));
  }

  /** A destination connected or dropped. The others carry on; only when all are down does the video wait. */
  private linkChanged(session: Session): void {
    if (this.session !== session) return;
    this.noteHealth(session);
    if (session.links.some((l) => l.state === "connected")) {
      session.connectedAt ??= Date.now();
      this.lastError = null;
      this.setState("on-air");
      if (this.unannounced && this.now) {
        this.unannounced = false;
        this.emit("item", this.now);
      }
    } else if (session.links.every((l) => l.state === "retrying")) {
      this.fail(session.links.map((l) => `${l.dest.name} ${l.problem}`).join(". "));
    }
  }

  private fail(message: string): void {
    if (!this.wantRunning || this.state === "error") return;
    this.lastError = message;
    this.log.error(message);
    this.emit("failure", message);
    const resume = this.resumePoint();
    if (this.session?.connectedAt && Date.now() - this.session.connectedAt > GOOD_MS) this.retryDelayMs = 2000;
    this.killAll();
    this.held = { resume };
    this.setState("error");
    const delay = this.retryDelayMs;
    this.retryDelayMs = Math.min(this.retryDelayMs * 2, 60_000);
    this.log.info(`Retrying in ${Math.round(delay / 1000)}s`);
    this.retryTimer = setTimeout(() => {
      if (this.wantRunning && this.state === "error") void this.startSession(resume);
    }, delay);
  }

  /** Tell the rest of the channel what's playing, once somebody can see it. */
  private announce(): void {
    this.unannounced = this.state !== "on-air";
    if (!this.unannounced) this.emit("item", this.now);
  }

  /** Send a producer's output to every destination for as long as it is the one playing. */
  private feed(producer: ChildProcess, session: Session): void {
    producer.stdout!.on("data", (chunk: Buffer) => {
      if (this.producer !== producer || this.session !== session) return;
      for (const link of session.links) link.write(chunk);
    });
  }

  private async playNext(): Promise<void> {
    if (!this.wantRunning) return;
    const back = this.waiting;
    if (back) {
      this.waiting = null;
      if (this.library.get(back.item.id)) return this.play(back.item, back.seekSec, false);
    }
    const s = this.getSettings();
    const stinger = s.playback.stingerId ? this.library.get(s.playback.stingerId) : undefined;
    if (stinger && !this.lastWasStinger && this.now && !this.now.isStinger && stinger.enabled && !stinger.error) {
      await this.play(stinger, 0, true);
      return;
    }
    const item = this.playlist.next();
    if (!item) {
      this.fail("Nothing playable in the library");
      return;
    }
    await this.play(item, 0, false);
  }

  /**
   * Switch to your live stream. The video that was playing is remembered and picks up where it was
   * once the live stream ends. `realtime` paces the input (for links); local feeds arrive in real time already.
   */
  async goLive(input: string, title: string, realtime: boolean): Promise<void> {
    if (!this.wantRunning || this.live) return;
    this.live = { input, title, realtime, fails: 0 };
    this.resumeAfterLive = this.resumePoint();
    this.log.info(`Going live: ${title}`);
    this.emit("live", true);
    if (!this.session) return; // between broadcasts: the next one picks it up
    this.stopProducer();
    await this.playLive();
  }

  /** Back to the loop, from where it left off. */
  endLive(reason = "The live stream ended"): void {
    if (!this.live) return;
    this.live = null;
    this.log.info(`${reason}. Back to the loop.`);
    this.emit("live", false);
    const resume = this.resumeAfterLive;
    this.resumeAfterLive = null;
    if (this.now?.isLive) this.stopProducer();
    if (!this.wantRunning || !this.session) return;
    if (resume) void this.play(resume.item, resume.seekSec, false);
    else void this.playNext();
  }

  private async playLive(): Promise<void> {
    const session = this.session;
    const live = this.live;
    if (!session || !live) return;
    const item: LibraryItem = {
      id: "live", title: live.title, source: { type: "url", url: live.input }, durationSec: 0, addedAt: new Date().toISOString(),
      originalDate: null, enabled: true, plays: 0, lastPlayedAt: null, error: null,
    };
    const offset = this.sessionStartedAt ? (Date.now() - this.sessionStartedAt) / 1000 + 0.5 : 0;
    const args = this.producerArgs(live.input, { audio: true, seek: 0, offset, realtime: live.realtime, overlay: this.overlayArgs(item, false, true), live: true });
    const producer = spawn(this.env.ffmpeg, args, { stdio: ["ignore", "pipe", "pipe"], windowsHide: true });
    this.producer = producer;
    this.now = { item, isStinger: false, isLive: true, startedAt: Date.now(), seekSec: 0 };
    this.held = null;
    this.feed(producer, session);
    let stderr = "";
    producer.stderr!.on("data", (d: Buffer) => (stderr = (stderr + d).slice(-2000)));
    producer.on("error", (err) => this.log.error(`Could not start ffmpeg: ${err.message}`));
    producer.on("exit", (code) => {
      if (this.expectedExit.has(producer) || this.producer !== producer) return;
      this.producer = null;
      if (!this.live) return;
      const ranSec = (Date.now() - (this.now?.startedAt ?? Date.now())) / 1000;
      this.live.fails = ranSec > 30 ? 1 : this.live.fails + 1;
      if (this.live.fails >= 3) {
        this.endLive(`The live stream couldn't be read (${stderr.trim().split("\n").pop() || `ffmpeg exit ${code}`})`);
        return;
      }
      // A short drop: try the live stream again before giving up on it.
      this.log.warn(`Live stream dropped, trying again: ${stderr.trim().split("\n").pop() || `ffmpeg exit ${code}`}`);
      setTimeout(() => {
        if (this.live && !this.producer && this.session === session) void this.playLive();
      }, 3000);
    });
    this.announce();
  }

  private async hasAudio(input: string): Promise<boolean> {
    const res = await run(this.env.ffprobe, ["-v", "error", "-select_streams", "a", "-show_entries", "stream=index", "-of", "csv=p=0", input], 30_000);
    return res.code === 0 && res.stdout.trim().length > 0;
  }

  /**
   * ffmpeg arguments for one producer: read the input in real time, scale and encode it to the output format
   * (unless sending files as they are), draw any overlays, and write MPEG-TS with timestamps that carry on
   * from the previous video.
   */
  producerArgs(input: string, o: { audio: boolean; /** A second input with the sound, when it's separate. */ sound?: string | null; seek: number; offset: number; realtime: boolean; overlay: Overlay | null; live: boolean }): string[] {
    const s = this.getSettings().output;
    const args = ["-hide_banner", "-loglevel", "error", "-nostdin"];
    for (const from of o.sound ? [input, o.sound] : [input]) {
      if (o.realtime) args.push("-re");
      if (o.live) args.push("-fflags", "+genpts+discardcorrupt");
      if (o.seek) args.push("-ss", String(o.seek));
      args.push("-i", from);
    }
    const sound = o.audio && !o.sound ? "0:a:0" : "1:a:0";
    if (!o.audio) args.push("-f", "lavfi", "-i", "anullsrc=r=48000:cl=stereo");
    const overlay = s.quality === "copy" ? null : o.overlay;
    const firstImage = o.audio && !o.sound ? 1 : 2;
    for (const inp of overlay?.inputs ?? []) args.push(...inp);
    if (s.quality === "copy") {
      args.push("-map", "0:v:0", "-map", sound);
      if (!o.audio) args.push("-shortest");
      args.push("-c:v", "copy", "-c:a", o.audio ? "copy" : "aac");
    } else {
      const q = QUALITY[s.quality];
      const v = `${s.videoBitrateKbps}k`;
      const scale = `scale=${q.w}:${q.h}:force_original_aspect_ratio=decrease,pad=${q.w}:${q.h}:(ow-iw)/2:(oh-ih)/2,fps=${q.fps},format=yuv420p`;
      if (overlay) {
        const images = overlay.inputs.map((_, i) => `[${firstImage + i}:v]`);
        args.push("-filter_complex", `[0:v]${scale}[base];${overlay.graph("[base]", "[vout]", images)}`, "-map", "[vout]");
      } else {
        args.push("-vf", scale, "-map", "0:v:0");
      }
      args.push("-map", sound);
      if (!o.audio || overlay) args.push("-shortest");
      args.push(
        "-c:v", "libx264", "-preset", s.preset, "-profile:v", "high",
        "-b:v", v, "-maxrate", v, "-bufsize", `${s.videoBitrateKbps * 2}k`,
        "-g", String(q.fps * 2), "-keyint_min", String(q.fps * 2), "-sc_threshold", "0",
        "-c:a", "aac", "-b:a", `${s.audioBitrateKbps}k`, "-ar", "48000", "-ac", "2",
        "-af", "aresample=async=1",
      );
    }
    args.push("-output_ts_offset", o.offset.toFixed(3), "-muxdelay", "0", "-f", "mpegts", "pipe:1");
    return args;
  }

  private overlayArgs(item: LibraryItem, isStinger: boolean, isLive: boolean): Overlay | null {
    const q = this.getSettings().output.quality;
    if (q === "copy" || !this.overlayFor) return null;
    try {
      return this.overlayFor({ item, isStinger, isLive }, QUALITY[q]);
    } catch (err) {
      this.log.warn(`Overlay skipped: ${(err as Error).message}`);
      return null;
    }
  }

  private youtubeProfile(): Profile {
    const q = this.getSettings().output.quality;
    return { height: q === "copy" ? 1080 : QUALITY[q].h, copy: q === "copy" };
  }

  /** A YouTube video didn't open or keeps stopping. Skip it if it's the video; if it's YouTube, play something saved meanwhile. */
  private async youtubeFailed(item: LibraryItem, seekSec: number, err: Error): Promise<void> {
    const kind = err instanceof YouTubeError ? err.kind : "down";
    this.log.warn(`Problem playing ${item.title}: ${err.message}`);
    this.cutOffs = 0;
    if (kind !== "down") {
      if (kind === "gone") this.library.markError(item.id, err.message);
      this.opening = null;
      if (kind === "gone" || ++this.quickFails < 3) return this.playNext();
    }
    const saved = this.library.playable().filter((i) => i.source.type === "file" && i.id !== this.getSettings().playback.stingerId);
    if (!saved.length) {
      this.opening ??= { item, seekSec };
      this.fail(err.message);
      this.opening = null;
      return;
    }
    this.waiting = { item, seekSec };
    this.youtubeProblem = err.message;
    await this.play(saved[Math.floor(Math.random() * saved.length)], 0, false);
  }

  private async play(item: LibraryItem, seekSec: number, isStinger: boolean): Promise<void> {
    const session = this.session;
    if (!session) return;
    const opening = (this.opening = isStinger ? null : { item, seekSec });
    let input = this.library.inputFor(item);
    let audio = true;
    let opened: Opened | null = null;
    let problem: Error | null = null;
    if (item.source.type === "youtube") {
      try {
        opened = await this.library.youtube.open(item.source.id, this.youtubeProfile());
        input = opened.video;
      } catch (err) {
        problem = err as Error;
      }
    } else audio = await this.hasAudio(input);
    if (this.session !== session || this.live) {
      // A restart happened while opening, or you went live.
      opened?.close();
      if (this.opening === opening) this.opening = null;
      return;
    }
    if (problem) return this.youtubeFailed(item, seekSec, problem);
    if (opened) this.youtubeProblem = null;
    const offset = this.sessionStartedAt ? (Date.now() - this.sessionStartedAt) / 1000 + 0.5 : 0;
    const seek = seekSec > 5 && seekSec < item.durationSec - 5 ? Math.floor(seekSec) : 0;
    const args = this.producerArgs(input, { audio, sound: opened?.audio, seek, offset, realtime: true, overlay: this.overlayArgs(item, isStinger, false), live: false });

    const producer = spawn(this.env.ffmpeg, args, { stdio: ["ignore", "pipe", "pipe"], windowsHide: true });
    this.producer = producer;
    this.now = { item, isStinger, startedAt: Date.now(), seekSec: seek };
    this.opening = null;
    this.lastWasStinger = isStinger;
    this.held = null;
    this.feed(producer, session);
    let stderr = "";
    producer.stderr!.on("data", (d: Buffer) => (stderr = (stderr + d).slice(-2000)));
    producer.on("error", (err) => this.log.error(`Could not start ffmpeg: ${err.message}`));
    producer.on("exit", (code) => {
      opened?.close();
      if (this.expectedExit.has(producer)) return;
      if (this.producer !== producer) return;
      this.producer = null;
      const ranSec = (Date.now() - (this.now?.startedAt ?? Date.now())) / 1000;
      if (opened) {
        const at = this.positionSec;
        if (at < item.durationSec - CUT_OFF_SEC) {
          // YouTube stopped sending. Look the video up again, so an outage shows as one, and carry on from here.
          if (item.source.type === "youtube") this.library.youtube.forget(item.source.id);
          this.cutOffs = ranSec > GOOD_MS / 1000 ? 1 : this.cutOffs + 1;
          if (this.cutOffs >= 3) void this.youtubeFailed(item, at, new YouTubeError("later", "The video keeps stopping"));
          else void this.play(item, at, isStinger);
          return;
        }
      }
      this.cutOffs = 0;
      if (code !== 0) {
        const reason = stderr.trim().split("\n").pop() || `ffmpeg exit ${code}`;
        this.log.warn(`Problem playing ${item.title}: ${reason}`);
        if (ranSec < 5) {
          this.quickFails++;
          if (this.quickFails >= 3) {
            // Several videos failing at once points at ffmpeg, the settings or the machine, not the files.
            this.fail(`Several videos in a row failed to play: ${reason}`);
            return;
          }
          this.library.markError(item.id, reason);
        }
      } else {
        this.quickFails = 0;
        if (!isStinger) this.library.markPlayed(item.id);
      }
      if (ranSec >= 5) this.quickFails = 0;
      void this.playNext();
    });

    this.log.info(`${isStinger ? "Stinger" : "Now playing"}: ${item.title}${seek ? ` from ${Math.round(seek)}s` : ""}`);
    if (!isStinger && !this.waiting) this.playlist.savePosition(item.id, seek);
    this.announce();
  }
}

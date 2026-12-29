import { spawn, type ChildProcess } from "node:child_process";
import { EventEmitter } from "node:events";
import type { Destination, Env, Settings } from "./config.js";
import { run, type Library, type LibraryItem } from "./library.js";
import { logger } from "./log.js";
import type { Playlist } from "./playlist.js";


const QUALITY: Record<Exclude<Settings["output"]["quality"], "copy">, { w: number; h: number; fps: number }> = {
  "720p30": { w: 1280, h: 720, fps: 30 },
  "1080p30": { w: 1920, h: 1080, fps: 30 },
  "1080p60": { w: 1920, h: 1080, fps: 60 },
};

const TICK_MS = 10_000;
const SLEEP_GAP_MS = 60_000;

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

/** Escape a value for ffmpeg's tee muxer. */
function teeEscape(s: string): string {
  return s.replace(/[\\|[\]]/g, (c) => "\\" + c);
}

/** Hide stream keys in ffmpeg messages before they reach the log. */
export function redactKeys(text: string, dests: Destination[]): string {
  let out = text;
  for (const d of dests) if (d.key) out = out.split(d.key).join("••••");
  return out;
}

export function destinationTarget(d: Destination): string {
  if (!d.key) return d.url;
  return d.url.replace(/\/+$/, "") + "/" + d.key;
}

/**
 * Two-stage pipeline so the outgoing connection never drops between videos:
 *   producer (one per video, real-time, normalised MPEG-TS on stdout)
 *     -> relay (one per broadcast, copies to every destination through the tee muxer)
 * The relay is restarted on a timer (platform broadcast limits) or after a failure, and the
 * current video resumes from where it was.
 */
export class Streamer extends EventEmitter {
  private log: ReturnType<typeof logger>;
  state: StreamState = "stopped";
  now: NowPlaying | null = null;
  sessionStartedAt: number | null = null;
  lastError: string | null = null;

  private relay: ChildProcess | null = null;
  private producer: ChildProcess | null = null;
  private expectedExit = new WeakSet<ChildProcess>();
  private timer: NodeJS.Timeout | null = null;
  private retryDelayMs = 2000;
  private lastWasStinger = false;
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
    if (this.now?.isLive) return this.resumeAfterLive;
    return this.now && !this.now.isStinger ? { item: this.now.item, seekSec: this.positionSec } : null;
  }

  /** Whether the channel is relaying your live stream (or about to). */
  get isLive(): boolean {
    return !!this.live;
  }

  get positionSec(): number {
    if (!this.now) return 0;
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

  async start(): Promise<void> {
    if (this.wantRunning) return;
    if (this.enabledDestinations().length === 0) throw new Error("Add and enable at least one destination first");
    if (this.library.playable().length === 0) throw new Error("The library has no playable videos yet");
    this.wantRunning = true;
    this.retryDelayMs = 2000;
    const resume = this.playlist.resumePoint;
    const item = resume && this.library.get(resume.id);
    await this.startSession(item ? { item, seekSec: resume!.positionSec } : null);
    this.lastTick = Date.now();
    if (!this.timer && this.wantRunning) this.timer = setInterval(() => this.tick(), TICK_MS);
  }

  stop(): void {
    this.wantRunning = false;
    const resume = this.resumePoint();
    if (resume) this.playlist.savePosition(resume.item.id, resume.seekSec);
    this.live = null;
    this.resumeAfterLive = null;
    this.killAll();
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
    this.detach(this.producer);
    this.expectedExit.add(this.producer);
    this.producer.kill("SIGTERM");
    this.producer = null;
    if (!this.now.isStinger) this.library.markPlayed(this.now.item.id);
    void this.playNext();
  }

  /** End the current broadcast and start a new one, resuming the same video. */
  async restart(reason: string, gapSec = this.getSettings().output.restartGapSec): Promise<void> {
    // One restart at a time: a timer and a settings change landing together must not start two relays.
    if (!this.wantRunning || this.restarting) return;
    this.restarting = true;
    try {
      this.log.info(`Restarting broadcast: ${reason}`);
      this.emit("restart", reason);
      const resume = this.resumePoint();
      this.killAll();
      this.setState("restarting");
      const gap = Math.max(0, gapSec) * 1000;
      await new Promise((r) => setTimeout(r, gap));
      if (!this.wantRunning) return;
      await this.startSession(resume);
    } finally {
      this.restarting = false;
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
    // While reconnecting, the video isn't moving, so the saved position mustn't either. A relayed live stream has none.
    if (this.state === "on-air" && this.now && !this.now.isStinger && !this.now.isLive) this.playlist.savePosition(this.now.item.id, this.positionSec);
  }

  /** Stop a producer's output reaching the relay at once, so two videos never mix in the outgoing stream. */
  private detach(producer: ChildProcess | null): void {
    if (producer?.stdout && this.relay?.stdin) producer.stdout.unpipe(this.relay.stdin);
  }

  private killAll(): void {
    this.detach(this.producer);
    for (const p of [this.producer, this.relay]) {
      if (p && p.exitCode === null) {
        this.expectedExit.add(p);
        p.kill("SIGTERM");
        setTimeout(() => p.exitCode === null && p.kill("SIGKILL"), 5000).unref();
      }
    }
    this.producer = null;
    this.relay = null;
  }

  private async startSession(resume: { item: LibraryItem; seekSec: number } | null): Promise<void> {
    if (this.relay || this.producer) this.killAll();
    this.setState("starting");
    this.quickFails = 0;
    const dests = this.enabledDestinations();
    const tee = dests.map((d) => `[f=flv:onfail=ignore:flvflags=no_duration_filesize:bsfs/a=aac_adtstoasc]${teeEscape(destinationTarget(d))}`).join("|");
    const args = [
      "-hide_banner", "-loglevel", "warning", "-nostdin",
      "-fflags", "+genpts+discardcorrupt", "-analyzeduration", "3000000",
      "-f", "mpegts", "-i", "pipe:0",
      "-map", "0:v:0", "-map", "0:a:0",
      "-c", "copy",
      // The tee muxer copies codec tags from the MPEG-TS input; set the FLV ones (H.264 = 7, AAC = 10).
      "-tag:v", "7", "-tag:a", "10",
      "-f", "tee", tee,
    ];
    const relay = spawn(this.env.ffmpeg, args, { stdio: ["pipe", "ignore", "pipe"], windowsHide: true });
    this.relay = relay;
    this.sessionStartedAt = Date.now();
    relay.stdin!.on("error", () => { /* relay died; handled on exit */ });
    relay.stderr!.on("data", (d: Buffer) => {
      for (const line of d.toString().split("\n")) {
        const msg = line.trim();
        // Expected at every switch between videos; ffmpeg corrects them.
        if (!msg || /timestamp discontinuity|Packet corrupt|Non-monotonous DTS|out of order/.test(msg)) continue;
        this.log.warn(`relay: ${redactKeys(msg, dests)}`);
      }
    });
    relay.on("error", (err) => this.fail(`Could not start ffmpeg: ${err.message}`, relay));
    relay.on("exit", (code) => {
      if (this.expectedExit.has(relay)) return;
      this.fail(`The outgoing stream stopped (ffmpeg exit ${code})`, relay);
    });
    this.log.info(`Broadcast started to ${dests.map((d) => d.name).join(", ")}`);
    this.emit("session", this.sessionStartedAt);
    if (this.live) {
      // A new broadcast while you're live: go straight back to the live stream.
      this.resumeAfterLive = resume;
      await this.playLive();
    } else if (resume) await this.play(resume.item, resume.seekSec, false);
    else await this.playNext();
  }

  private fail(message: string, source?: ChildProcess): void {
    if (!this.wantRunning) return;
    // A relay can report both "error" and "exit"; an old relay can report after a restart. Handle each failure once.
    if (source && source !== this.relay) return;
    if (source) this.expectedExit.add(source);
    this.lastError = message;
    this.log.error(message);
    this.emit("failure", message);
    this.setState("error");
    const resume = this.resumePoint();
    this.killAll();
    const delay = this.retryDelayMs;
    this.retryDelayMs = Math.min(this.retryDelayMs * 2, 60_000);
    this.log.info(`Retrying in ${Math.round(delay / 1000)}s`);
    setTimeout(() => {
      if (this.wantRunning && this.state === "error") void this.startSession(resume);
    }, delay);
  }

  private async playNext(): Promise<void> {
    if (!this.wantRunning) return;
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
    if (this.restarting || this.state === "error" || this.state === "starting") return; // the new session picks it up
    if (this.producer) {
      this.detach(this.producer);
      this.expectedExit.add(this.producer);
      this.producer.kill("SIGTERM");
      this.producer = null;
    }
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
    if (this.producer && this.now?.isLive) {
      this.detach(this.producer);
      this.expectedExit.add(this.producer);
      this.producer.kill("SIGTERM");
      this.producer = null;
    }
    if (!this.wantRunning || !this.relay || this.restarting) return;
    if (resume) void this.play(resume.item, resume.seekSec, false);
    else void this.playNext();
  }

  private async playLive(): Promise<void> {
    const relay = this.relay;
    const live = this.live;
    if (!relay || relay.exitCode !== null || !live) return;
    const item: LibraryItem = {
      id: "live", title: live.title, source: { type: "url", url: live.input }, durationSec: 0, addedAt: new Date().toISOString(),
      originalDate: null, enabled: true, plays: 0, lastPlayedAt: null, error: null,
    };
    const offset = this.sessionStartedAt ? (Date.now() - this.sessionStartedAt) / 1000 + 0.5 : 0;
    const args = this.producerArgs(live.input, { audio: true, seek: 0, offset, realtime: live.realtime, overlay: this.overlayArgs(item, false, true), live: true });
    const producer = spawn(this.env.ffmpeg, args, { stdio: ["ignore", "pipe", "pipe"], windowsHide: true });
    this.producer = producer;
    this.now = { item, isStinger: false, isLive: true, startedAt: Date.now(), seekSec: 0 };
    producer.stdout!.pipe(relay.stdin!, { end: false });
    let stderr = "";
    producer.stderr!.on("data", (d: Buffer) => (stderr = (stderr + d).slice(-2000)));
    producer.on("error", (err) => this.log.error(`Could not start ffmpeg: ${err.message}`));
    producer.on("exit", (code) => {
      producer.stdout?.unpipe(relay.stdin!);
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
        if (this.live && !this.producer && this.relay === relay && relay.exitCode === null) void this.playLive();
      }, 3000);
    });
    this.retryDelayMs = 2000;
    this.setState("on-air");
    this.emit("item", this.now);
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
  producerArgs(input: string, o: { audio: boolean; seek: number; offset: number; realtime: boolean; overlay: Overlay | null; live: boolean }): string[] {
    const s = this.getSettings().output;
    const args = ["-hide_banner", "-loglevel", "error", "-nostdin"];
    if (o.realtime) args.push("-re");
    if (o.live) args.push("-fflags", "+genpts+discardcorrupt");
    if (o.seek) args.push("-ss", String(o.seek));
    args.push("-i", input);
    if (!o.audio) args.push("-f", "lavfi", "-i", "anullsrc=r=48000:cl=stereo");
    const overlay = s.quality === "copy" ? null : o.overlay;
    const firstImage = o.audio ? 1 : 2;
    for (const inp of overlay?.inputs ?? []) args.push(...inp);
    if (s.quality === "copy") {
      args.push("-map", "0:v:0", "-map", o.audio ? "0:a:0" : "1:a:0");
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
      args.push("-map", o.audio ? "0:a:0" : "1:a:0");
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

  private async play(item: LibraryItem, seekSec: number, isStinger: boolean): Promise<void> {
    const relay = this.relay;
    if (!relay || relay.exitCode !== null) return;
    const input = this.library.inputFor(item);
    const audio = await this.hasAudio(input);
    if (this.relay !== relay || this.live) return; // a restart happened while probing, or you went live
    const offset = this.sessionStartedAt ? (Date.now() - this.sessionStartedAt) / 1000 + 0.5 : 0;
    const seek = seekSec > 5 && seekSec < item.durationSec - 5 ? Math.floor(seekSec) : 0;
    const args = this.producerArgs(input, { audio, seek, offset, realtime: true, overlay: this.overlayArgs(item, isStinger, false), live: false });

    const producer = spawn(this.env.ffmpeg, args, { stdio: ["ignore", "pipe", "pipe"], windowsHide: true });
    this.producer = producer;
    this.now = { item, isStinger, startedAt: Date.now(), seekSec: seek };
    this.lastWasStinger = isStinger;
    producer.stdout!.pipe(relay.stdin!, { end: false });
    let stderr = "";
    producer.stderr!.on("data", (d: Buffer) => (stderr = (stderr + d).slice(-2000)));
    producer.on("error", (err) => this.log.error(`Could not start ffmpeg: ${err.message}`));
    producer.on("exit", (code) => {
      producer.stdout?.unpipe(relay.stdin!);
      if (this.expectedExit.has(producer)) return;
      if (this.producer !== producer) return;
      this.producer = null;
      const ranSec = (Date.now() - (this.now?.startedAt ?? Date.now())) / 1000;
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
      if (relay.exitCode === null) void this.playNext();
    });

    this.retryDelayMs = 2000;
    this.setState("on-air");
    this.log.info(`${isStinger ? "Stinger" : "Now playing"}: ${item.title}${seek ? ` from ${Math.round(seek)}s` : ""}`);
    if (!isStinger) this.playlist.savePosition(item.id, seek);
    this.emit("item", this.now);
  }
}

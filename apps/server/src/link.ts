import { spawn, type ChildProcess } from "node:child_process";
import type { Destination } from "./config.js";

export type LinkState = "connecting" | "connected" | "retrying";

const FIRST_RETRY_MS = 2000;
const MAX_RETRY_MS = 60_000;
/** Data must keep flowing this long before a destination counts as connected: a wrong key is often accepted, then dropped. */
const STEADY_MS = 3000;
/** A connection that lasted this long starts over with short waits after it drops. */
const GOOD_MS = 30_000;
/** Nothing sent for this long while there is something to send: the connection is dead even if nobody closed it. */
const STALL_MS = 30_000;
const MAX_BUFFER = 64 * 1024 * 1024;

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

/** What went wrong, in words that are safe to show anyone: ffmpeg's own message can hold the server address. */
function explain(stderr: string): string {
  if (/refused/i.test(stderr)) return "refused the connection";
  if (/timed out|timeout|unreachable|no route/i.test(stderr)) return "didn't answer";
  if (/resolve|nodename|name or service|host is known/i.test(stderr)) return "couldn't be found. Check the server address and your internet connection";
  if (/unauthorized|denied|forbidden|rejected|badname/i.test(stderr)) return "didn't accept the stream. Check the stream key";
  if (/broken pipe|reset|aborted|end of file|input\/output/i.test(stderr)) return "dropped the connection";
  return "can't be reached";
}

interface LinkOptions {
  ffmpeg: string;
  dest: Destination;
  log: { info(msg: string): void; warn(msg: string): void };
  onChange: () => void;
  /** Shorter in tests. */
  steadyMs?: number;
}

/**
 * The connection to one destination: an ffmpeg that copies the channel's stream to it, started again whenever it
 * drops. Each destination has its own, so one that fails or is slow never touches the others.
 */
export class Link {
  state: LinkState = "connecting";
  problem: string | null = null;
  connectedAt: number | null = null;
  private child: ChildProcess | null = null;
  private retry: NodeJS.Timeout | null = null;
  private watchdog: NodeJS.Timeout;
  private closed = false;
  private delayMs = FIRST_RETRY_MS;
  private sent = 0;
  private firstSentAt: number | null = null;
  private movedAt = Date.now();

  constructor(private o: LinkOptions) {
    this.watchdog = setInterval(() => this.checkStall(), 5000);
    this.open();
  }

  get dest(): Destination {
    return this.o.dest;
  }

  write(chunk: Buffer): void {
    const input = this.child?.stdin;
    if (!input?.writable) return;
    input.write(chunk);
    if (input.writableLength > MAX_BUFFER) this.down("is too slow to keep up with the stream");
  }

  close(): void {
    this.closed = true;
    clearInterval(this.watchdog);
    if (this.retry) clearTimeout(this.retry);
    this.retry = null;
    this.kill();
  }

  private kill(): void {
    const child = this.child;
    this.child = null;
    if (!child || child.exitCode !== null) return;
    child.kill("SIGTERM");
    setTimeout(() => child.exitCode === null && child.signalCode === null && child.kill("SIGKILL"), 5000).unref();
  }

  private open(): void {
    const child = spawn(this.o.ffmpeg, [
      "-hide_banner", "-loglevel", "warning", "-nostdin", "-y",
      "-progress", "pipe:1", "-stats_period", "0.5",
      "-fflags", "+genpts+discardcorrupt", "-analyzeduration", "3000000",
      "-f", "mpegts", "-i", "pipe:0",
      "-map", "0:v:0", "-map", "0:a:0",
      "-c", "copy", "-bsf:a", "aac_adtstoasc",
      "-flvflags", "no_duration_filesize", "-f", "flv", destinationTarget(this.dest),
    ], { stdio: ["pipe", "pipe", "pipe"], windowsHide: true });
    this.child = child;
    this.sent = 0;
    this.firstSentAt = null;
    this.movedAt = Date.now();
    let stderr = "";
    let progress = "";
    child.stdin!.on("error", () => { /* it died; handled on close */ });
    child.stdout!.on("data", (d: Buffer) => {
      progress = (progress + d).slice(-4000);
      const size = Number([...progress.matchAll(/total_size=(\d+)/g)].pop()?.[1] ?? 0);
      if (this.child === child && size > this.sent) this.moved(size);
    });
    child.stderr!.on("data", (d: Buffer) => {
      stderr = (stderr + d).slice(-4000);
      for (const line of d.toString().split("\n")) {
        const msg = line.trim();
        // Expected at every switch between videos and when joining in the middle of one; ffmpeg corrects them.
        if (!msg || /^\[h264 @|Last message repeated|timestamp discontinuity|Packet corrupt|Non-monotonous DTS|Non-monotonic DTS|out of order/.test(msg)) continue;
        this.o.log.warn(`${this.dest.name}: ${redactKeys(msg, [this.dest])}`);
      }
    });
    child.on("error", (err) => {
      if (this.child !== child) return;
      this.o.log.warn(`Could not start ffmpeg: ${err.message}`);
      this.down("can't be reached because ffmpeg didn't start");
    });
    child.on("close", () => {
      if (this.child === child) this.down(explain(stderr));
    });
  }

  private moved(size: number): void {
    const now = Date.now();
    this.sent = size;
    this.movedAt = now;
    this.firstSentAt ??= now;
    if (this.state === "connected" || now - this.firstSentAt < (this.o.steadyMs ?? STEADY_MS)) return;
    this.state = "connected";
    this.problem = null;
    this.connectedAt = now;
    this.o.log.info(`Connected to ${this.dest.name}`);
    this.o.onChange();
  }

  private checkStall(): void {
    if (this.child && (this.child.stdin?.writableLength ?? 0) > 0 && Date.now() - this.movedAt > STALL_MS) this.down("stopped answering");
  }

  private down(problem: string): void {
    if (this.closed) return;
    this.kill();
    if (this.connectedAt && Date.now() - this.connectedAt > GOOD_MS) this.delayMs = FIRST_RETRY_MS;
    this.connectedAt = null;
    this.state = "retrying";
    this.problem = problem;
    const delay = this.delayMs;
    this.delayMs = Math.min(delay * 2, MAX_RETRY_MS);
    this.o.log.warn(`${this.dest.name} ${problem}. Trying again in ${Math.round(delay / 1000)}s`);
    this.retry = setTimeout(() => {
      this.retry = null;
      // Still "retrying" until it really connects, so the problem stays visible.
      this.open();
    }, delay);
    this.o.onChange(); // may close this link
  }
}

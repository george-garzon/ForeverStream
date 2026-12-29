import { existsSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import path from "node:path";
import { logger } from "./log.js";

const log = logger("analytics");

export type Counter =
  | "chatMessages"
  | "commands"
  | "votes"
  | "alerts"
  | "restarts"
  | "errors"
  | "plays"
  | "statusHits";

interface Bucket {
  /** Start of the hour, ISO. */
  t: string;
  onAirSec: number;
  viewerSum: number;
  viewerSamples: number;
  viewerPeak: number;
  chatters: number;
  counters: Partial<Record<Counter, number>>;
  /** Seconds each library item was on air in this hour. */
  items: Record<string, number>;
}

const KEEP_DAYS = 90;

function hourStart(ms = Date.now()): string {
  const d = new Date(ms);
  d.setUTCMinutes(0, 0, 0);
  return d.toISOString();
}

/** Hourly counters kept on disk for 90 days. Nothing here identifies viewers. */
export class Analytics {
  private buckets: Bucket[] = [];
  private file: string;
  private chattersThisHour = new Set<string>();
  private dirty = false;
  private timer: NodeJS.Timeout;

  constructor(dataDir: string) {
    this.file = path.join(dataDir, "analytics.json");
    if (existsSync(this.file)) {
      try {
        this.buckets = JSON.parse(readFileSync(this.file, "utf8"));
      } catch (err) {
        log.error(`Could not read analytics: ${(err as Error).message}`);
      }
    }
    this.timer = setInterval(() => this.flush(), 60_000);
    this.timer.unref();
  }

  private current(): Bucket {
    const t = hourStart();
    let b = this.buckets.at(-1);
    if (!b || b.t !== t) {
      this.chattersThisHour.clear();
      b = { t, onAirSec: 0, viewerSum: 0, viewerSamples: 0, viewerPeak: 0, chatters: 0, counters: {}, items: {} };
      this.buckets.push(b);
      const cutoff = Date.now() - KEEP_DAYS * 86400_000;
      this.buckets = this.buckets.filter((x) => Date.parse(x.t) >= cutoff);
    }
    this.dirty = true;
    return b;
  }

  count(name: Counter, by = 1): void {
    const b = this.current();
    b.counters[name] = (b.counters[name] ?? 0) + by;
  }

  onAir(seconds: number, itemId: string | null): void {
    const b = this.current();
    b.onAirSec += seconds;
    if (itemId) b.items[itemId] = (b.items[itemId] ?? 0) + seconds;
  }

  viewers(n: number): void {
    const b = this.current();
    b.viewerSum += n;
    b.viewerSamples++;
    b.viewerPeak = Math.max(b.viewerPeak, n);
  }

  chatter(user: string): void {
    const b = this.current();
    b.counters.chatMessages = (b.counters.chatMessages ?? 0) + 1;
    this.chattersThisHour.add(user.toLowerCase());
    b.chatters = this.chattersThisHour.size;
  }

  close(): void {
    clearInterval(this.timer);
    this.flush();
  }

  flush(): void {
    if (!this.dirty) return;
    const tmp = this.file + ".tmp";
    writeFileSync(tmp, JSON.stringify(this.buckets));
    renameSync(tmp, this.file);
    this.dirty = false;
  }

  /**
   * One row per UTC day for the last `days` days, oldest first: hours on air and average viewers.
   * `avgViewers` is null on days with no viewer samples. Used to track progress toward platform thresholds.
   */
  daily(days: number): Array<{ date: string; onAirHours: number; avgViewers: number | null }> {
    const today = new Date();
    today.setUTCHours(0, 0, 0, 0);
    const rows = new Map<string, { onAirSec: number; viewerSum: number; samples: number }>();
    for (let i = days - 1; i >= 0; i--) {
      rows.set(new Date(today.getTime() - i * 86400_000).toISOString().slice(0, 10), { onAirSec: 0, viewerSum: 0, samples: 0 });
    }
    for (const b of this.buckets) {
      const row = rows.get(b.t.slice(0, 10));
      if (!row) continue;
      row.onAirSec += b.onAirSec;
      row.viewerSum += b.viewerSum;
      row.samples += b.viewerSamples;
    }
    return [...rows.entries()].map(([date, r]) => ({
      date,
      onAirHours: +(r.onAirSec / 3600).toFixed(2),
      avgViewers: r.samples ? +(r.viewerSum / r.samples).toFixed(1) : null,
    }));
  }

  /**
   * Summary for a time range. Hourly points for 24h and 7d; daily points for longer ranges.
   * `titles` maps library ids to titles for the top videos list.
   */
  report(range: "24h" | "7d" | "30d" | "90d", titles: (id: string) => string | null) {
    const hours = { "24h": 24, "7d": 168, "30d": 720, "90d": 2160 }[range];
    const stepHours = range === "24h" || range === "7d" ? 1 : 24;
    const end = Date.parse(hourStart()) + 3600_000;
    const start = end - hours * 3600_000;
    const inRange = this.buckets.filter((b) => Date.parse(b.t) >= start);

    const points: Array<{
      t: string; onAirHours: number; avgViewers: number; peakViewers: number; chatMessages: number; chatters: number;
    }> = [];
    for (let t = start; t < end; t += stepHours * 3600_000) {
      const group = inRange.filter((b) => {
        const bt = Date.parse(b.t);
        return bt >= t && bt < t + stepHours * 3600_000;
      });
      const samples = group.reduce((a, b) => a + b.viewerSamples, 0);
      points.push({
        t: new Date(t).toISOString(),
        onAirHours: +(group.reduce((a, b) => a + b.onAirSec, 0) / 3600).toFixed(2),
        avgViewers: samples ? +(group.reduce((a, b) => a + b.viewerSum, 0) / samples).toFixed(1) : 0,
        peakViewers: group.reduce((a, b) => Math.max(a, b.viewerPeak), 0),
        chatMessages: group.reduce((a, b) => a + (b.counters.chatMessages ?? 0), 0),
        // Unique chatters can't be added across hours; this is the busiest hour's count.
        chatters: group.reduce((a, b) => Math.max(a, b.chatters), 0),
      });
    }

    const sum = (name: Counter) => inRange.reduce((a, b) => a + (b.counters[name] ?? 0), 0);
    const onAirSec = inRange.reduce((a, b) => a + b.onAirSec, 0);
    const samples = inRange.reduce((a, b) => a + b.viewerSamples, 0);
    const viewerHours = inRange.reduce((a, b) => a + (b.viewerSamples ? (b.viewerSum / b.viewerSamples) * (b.onAirSec / 3600) : 0), 0);

    const airtime = new Map<string, number>();
    for (const b of inRange) for (const [id, sec] of Object.entries(b.items)) airtime.set(id, (airtime.get(id) ?? 0) + sec);
    const topItems = [...airtime.entries()]
      .sort((a, b) => b[1] - a[1])
      .slice(0, 10)
      .map(([id, sec]) => ({ id, title: titles(id) ?? "Removed video", airHours: +(sec / 3600).toFixed(2) }));

    return {
      range,
      step: stepHours === 1 ? "hour" : "day",
      totals: {
        onAirHours: +(onAirSec / 3600).toFixed(1),
        uptimePct: +Math.min(100, (onAirSec / (hours * 3600)) * 100).toFixed(1),
        avgViewers: samples ? +(inRange.reduce((a, b) => a + b.viewerSum, 0) / samples).toFixed(1) : 0,
        peakViewers: inRange.reduce((a, b) => Math.max(a, b.viewerPeak), 0),
        viewerHours: +viewerHours.toFixed(1),
        chatMessages: sum("chatMessages"),
        commands: sum("commands"),
        votes: sum("votes"),
        alerts: sum("alerts"),
        plays: sum("plays"),
        restarts: sum("restarts"),
        errors: sum("errors"),
        statusHits: sum("statusHits"),
      },
      points,
      topItems,
      hasViewerData: samples > 0,
    };
  }
}

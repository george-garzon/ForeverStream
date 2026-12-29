import { existsSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import path from "node:path";
import type { Channel } from "../channels.js";
import { logger } from "../log.js";
import {
  activePlatforms, HISTORY_DAYS, measuredMetrics, policyCheck, programProgress,
  type LibrarySummary, type PlatformMetrics, type ProgramProgress, type PolicyFinding,
} from "./checks.js";
import { kickEarnings, twitchEarnings, youtubeEarnings, type PlatformEarnings } from "./platforms.js";
import { CHECKED_AT, MANUAL_METRICS, type MetricKey, type MonetizationPlatform } from "./requirements.js";

const log = logger("monetization");
const CACHE_MS = 10 * 60_000;

type Inputs = Record<MonetizationPlatform, Partial<Record<MetricKey, number>>>;

/** Numbers typed into the dashboard, kept per channel in monetization.json. */
export class MonetizationStore {
  private file: string;
  inputs: Inputs = { youtube: {}, twitch: {}, kick: {} };
  updatedAt: string | null = null;
  private cache: { at: number; key: string; data: PlatformEarnings[] } | null = null;

  constructor(dataDir: string) {
    this.file = path.join(dataDir, "monetization.json");
    if (existsSync(this.file)) {
      try {
        const raw = JSON.parse(readFileSync(this.file, "utf8"));
        this.inputs = cleanInputs(raw.inputs);
        this.updatedAt = typeof raw.updatedAt === "string" ? raw.updatedAt : null;
      } catch (err) {
        log.error(`Could not read ${this.file}: ${(err as Error).message}`);
      }
    }
  }

  update(patch: unknown): Inputs {
    const next = cleanInputs(patch, this.inputs);
    this.inputs = next;
    this.updatedAt = new Date().toISOString();
    const tmp = this.file + ".tmp";
    writeFileSync(tmp, JSON.stringify({ inputs: this.inputs, updatedAt: this.updatedAt }, null, 2));
    renameSync(tmp, this.file);
    return this.inputs;
  }

  /** Reads each platform the channel streams to. Cached for 10 minutes unless `refresh`. */
  async earnings(ch: Channel, platforms: MonetizationPlatform[], refresh: boolean): Promise<PlatformEarnings[]> {
    const key = platforms.join(",");
    if (!refresh && this.cache && this.cache.key === key && Date.now() - this.cache.at < CACHE_MS) return this.cache.data;
    const s = ch.settings.settings;
    const yt = ch.vod.settings.youtube;
    const data = await Promise.all(platforms.map((p) =>
      p === "youtube" ? youtubeEarnings(yt.clientId && yt.clientSecret && yt.refreshToken ? yt : null)
        : p === "twitch" ? twitchEarnings(s)
          : Promise.resolve(kickEarnings())));
    this.cache = { at: Date.now(), key, data };
    return data;
  }

  get cachedAt(): string | null {
    return this.cache ? new Date(this.cache.at).toISOString() : null;
  }
}

/**
 * Keeps only known platforms and metrics with finite, non-negative numbers. A null or empty value clears it.
 * Values in `base` that the patch doesn't mention are kept.
 */
export function cleanInputs(patch: unknown, base?: Inputs): Inputs {
  const out: Inputs = { youtube: { ...base?.youtube }, twitch: { ...base?.twitch }, kick: { ...base?.kick } };
  if (typeof patch !== "object" || patch === null) return out;
  for (const platform of ["youtube", "twitch", "kick"] as const) {
    const p = (patch as Record<string, unknown>)[platform];
    if (typeof p !== "object" || p === null) continue;
    for (const { metric, boolean } of MANUAL_METRICS[platform]) {
      if (!(metric in p)) continue;
      const raw = (p as Record<string, unknown>)[metric];
      if (raw === null || raw === "") {
        delete out[platform][metric];
        continue;
      }
      const n = typeof raw === "boolean" ? Number(raw) : Number(raw);
      if (!Number.isFinite(n) || n < 0) continue;
      out[platform][metric] = boolean ? (n > 0 ? 1 : 0) : Math.min(n, 1e12);
    }
  }
  return out;
}

const stores = new Map<string, MonetizationStore>();
export function monetizationFor(ch: Channel): MonetizationStore {
  let s = stores.get(ch.dataDir);
  if (!s) stores.set(ch.dataDir, (s = new MonetizationStore(ch.dataDir)));
  return s;
}

export function librarySummary(ch: Channel): LibrarySummary {
  const enabled = ch.library.items.filter((i) => i.enabled && !i.error);
  const importsDir = path.join(ch.mediaDir, "imports") + path.sep;
  const fromLinks = enabled.filter((i) => i.source.type === "url" || path.resolve(ch.mediaDir, i.source.path).startsWith(importsDir)).length;
  return { enabled: enabled.length, fromLinks, totalHours: enabled.reduce((a, i) => a + i.durationSec, 0) / 3600 };
}

/** Merge what was measured, read from an API and typed in. A typed-in number wins over nothing, never over an API. */
export function mergeMetrics(
  measured: PlatformMetrics,
  inputs: Partial<Record<MetricKey, number>>,
  counts: PlatformEarnings["counts"] | undefined,
  apiSource: "twitch" | "youtube" | null,
): PlatformMetrics {
  const out: PlatformMetrics = {};
  for (const [k, v] of Object.entries(inputs)) out[k as MetricKey] = { value: v as number, source: "manual" };
  for (const [k, v] of Object.entries(measured)) if (v) out[k as MetricKey] = v;
  if (apiSource && counts?.followers !== undefined) out.followers = { value: counts.followers, source: apiSource };
  if (apiSource && counts?.subscribers !== undefined) out.subscribers = { value: counts.subscribers, source: apiSource };
  return out;
}

export interface MonetizationReport {
  checkedAt: string;
  platforms: MonetizationPlatform[];
  progress: Partial<Record<MonetizationPlatform, ProgramProgress[]>>;
  policy: PolicyFinding[];
  /** Null for people who can't see earnings. */
  earnings: PlatformEarnings[] | null;
  earningsReadAt: string | null;
  inputs: Inputs;
  manualFields: typeof MANUAL_METRICS;
  historyDays: number;
}

export async function monetizationReport(ch: Channel, opts: { refresh: boolean; showEarnings: boolean }): Promise<MonetizationReport> {
  const store = monetizationFor(ch);
  ch.analytics.flush();
  const measured = measuredMetrics(ch.analytics.daily(HISTORY_DAYS));
  const platforms = activePlatforms(ch.settings.settings);
  let earnings: PlatformEarnings[] = [];
  try {
    earnings = await store.earnings(ch, platforms, opts.refresh);
  } catch (err) {
    log.warn(`${ch.meta.slug}: could not read platform numbers: ${(err as Error).message}`);
  }
  const counts = (p: MonetizationPlatform) => earnings.find((e) => e.platform === p)?.counts;
  const progress: MonetizationReport["progress"] = {};
  for (const p of platforms) {
    const metrics = mergeMetrics(measured[p], store.inputs[p], counts(p), p === "kick" ? null : p);
    progress[p] = programProgress(p, metrics);
  }
  return {
    checkedAt: CHECKED_AT,
    platforms,
    progress,
    policy: policyCheck(ch.settings.settings, librarySummary(ch)),
    earnings: opts.showEarnings ? earnings : null,
    earningsReadAt: store.cachedAt,
    inputs: store.inputs,
    manualFields: MANUAL_METRICS,
    historyDays: HISTORY_DAYS,
  };
}

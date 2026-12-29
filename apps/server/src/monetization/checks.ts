/**
 * Pure functions behind the monetization view: what ForeverStream can measure itself, progress toward each
 * platform's thresholds, and a check of a channel's setup against each platform's rules for reruns.
 */
import type { Settings } from "../config.js";
import { CHECKED_AT, isAnyOf, programsFor, type MetricKey, type MonetizationPlatform, type Requirement, type Source } from "./requirements.js";

export type MetricSource = "measured" | "twitch" | "youtube" | "manual";

export interface MetricValue {
  value: number | null;
  source: MetricSource;
}

export type PlatformMetrics = Partial<Record<MetricKey, MetricValue>>;

export interface DailyRow {
  date: string;
  onAirHours: number;
  avgViewers: number | null;
}

/** Days ForeverStream keeps analytics for. "In total" hours can't look further back than this. */
export const HISTORY_DAYS = 90;

/**
 * What ForeverStream measured about its own broadcast, for each platform it streams to. Viewer numbers come
 * only from the Twitch rerun channel, so they're used for Twitch and nowhere else.
 */
export function measuredMetrics(daily: DailyRow[]): Record<MonetizationPlatform, PlatformMetrics> {
  const last30 = daily.slice(-30);
  const prior30 = daily.slice(-60, -30);
  const m = (value: number): MetricValue => ({ value: +value.toFixed(1), source: "measured" });
  const hours30 = last30.reduce((a, d) => a + d.onAirHours, 0);
  const hoursAll = daily.reduce((a, d) => a + d.onAirHours, 0);
  const hasViewers = daily.some((d) => d.avgViewers !== null);
  const daysAtLeast = (rows: DailyRow[], n: number) => rows.filter((d) => d.onAirHours > 0 && (d.avgViewers ?? 0) >= n).length;
  const twitch: PlatformMetrics = {
    hoursStreamed30d: m(hours30),
    daysStreamed30d: m(last30.filter((d) => d.onAirHours > 0).length),
  };
  if (hasViewers) {
    twitch.viewerDays30d = m(daysAtLeast(last30, 3));
    twitch.partnerDays30d = m(daysAtLeast(last30, 75));
    twitch.partnerDaysPrior30d = m(daysAtLeast(prior30, 75));
  }
  return {
    twitch,
    kick: { hoursStreamed30d: m(hours30), hoursStreamedTotal: m(hoursAll) },
    youtube: {},
  };
}

export interface RequirementProgress {
  metric: MetricKey;
  label: string;
  window?: string;
  target: number;
  value: number | null;
  source: MetricSource | null;
  /** 0 to 1, or null when the value isn't known. */
  share: number | null;
  met: boolean;
}

export interface ProgramProgress {
  id: string;
  name: string;
  unlocks: string;
  upcoming: boolean;
  effectiveFrom?: string;
  effectiveUntil?: string;
  appliesTo?: string;
  /** Each row is one requirement, or several alternatives where any one is enough. */
  requirements: Array<{ anyOf: RequirementProgress[] } | RequirementProgress>;
  alsoNeeded: string[];
  /** Every requirement met. Null when some value is unknown and the rest are met. */
  eligible: boolean | null;
  sources: Source[];
}

function progressOf(r: Requirement, metrics: PlatformMetrics): RequirementProgress {
  const v = metrics[r.metric];
  const value = v && v.value !== null && Number.isFinite(v.value) ? v.value : null;
  return {
    metric: r.metric,
    label: r.label,
    window: r.window,
    target: r.target,
    value,
    source: value === null ? null : v!.source,
    share: value === null ? null : Math.min(1, Math.max(0, value / r.target)),
    met: value !== null && value >= r.target,
  };
}

export function programProgress(platform: MonetizationPlatform, metrics: PlatformMetrics, today = new Date().toISOString().slice(0, 10)): ProgramProgress[] {
  return programsFor(platform, today).map((p) => {
    const requirements = p.requirements.map((r) => (isAnyOf(r) ? { anyOf: r.anyOf.map((x) => progressOf(x, metrics)) } : progressOf(r, metrics)));
    const states = requirements.map((r) => {
      const list = "anyOf" in r ? r.anyOf : [r];
      if (list.some((x) => x.met)) return "met";
      return list.some((x) => x.value === null) ? "unknown" : "short";
    });
    const eligible = states.includes("short") ? false : states.includes("unknown") ? null : true;
    return {
      id: p.id,
      name: p.name,
      unlocks: p.unlocks,
      upcoming: p.upcoming,
      effectiveFrom: p.effectiveFrom,
      effectiveUntil: p.effectiveUntil,
      appliesTo: p.appliesTo,
      requirements,
      alsoNeeded: p.alsoNeeded ?? [],
      eligible,
      sources: p.sources,
    };
  });
}

// ---------- Policy check ----------

export type Severity = "risk" | "warn" | "check";

export interface PolicyFinding {
  id: string;
  platform: MonetizationPlatform;
  severity: Severity;
  title: string;
  detail: string;
  /** A settings change that fixes it, which the dashboard can offer as one button. */
  fix?: { label: string; patch: Record<string, unknown> };
  source: Source;
}

export interface LibrarySummary {
  /** Enabled videos. */
  enabled: number;
  /** Enabled videos added from a link or downloaded with an import. */
  fromLinks: number;
  /** Total length of the enabled videos, in hours. */
  totalHours: number;
}

const SRC = {
  twitchRerun: { label: "On-Demand Content on Twitch", url: "https://help.twitch.tv/s/article/video-on-demand" },
  twitchGuidelines: { label: "Twitch Community Guidelines", url: "https://safety.twitch.tv/s/article/Community-Guidelines" },
  ytReused: { label: "YouTube channel monetization policies", url: "https://support.google.com/youtube/answer/1311392" },
  ytArchive: { label: "Archive live streams", url: "https://support.google.com/youtube/answer/6247592" },
  ytWatchHours: { label: "YouTube Partner Program overview", url: "https://support.google.com/youtube/answer/72851" },
  kickRefusal: { label: "Grounds for refusing or removing Kick Partner status", url: "https://help.kick.com/en/articles/7901645-grounds-for-revoking-or-refusing-verification-or-the-kick-partner-program" },
  kickMulti: { label: "Multistreaming and the Kick Partner Program", url: "https://help.kick.com/en/articles/11091744-multistreaming-and-the-kick-partner-program" },
};

/** Platforms the channel sends its stream to right now. */
export function activePlatforms(settings: Settings): MonetizationPlatform[] {
  const on = new Set(settings.destinations.filter((d) => d.enabled && d.url).map((d) => d.platform));
  return (["twitch", "youtube", "kick"] as const).filter((p) => on.has(p));
}

/** Checks a channel's setup against each platform's rules for pre-recorded and repeated content. */
export function policyCheck(settings: Settings, library: LibrarySummary): PolicyFinding[] {
  const platforms = activePlatforms(settings);
  const out: PolicyFinding[] = [];

  if (platforms.includes("twitch")) {
    const template = settings.titleTemplate.trim();
    if (!settings.twitch.updateTitle || !settings.twitch.enabled) {
      out.push({
        id: "twitch-rerun-title-manual",
        platform: "twitch",
        severity: "check",
        title: "Start your Twitch title with [Rerun]",
        detail: "ForeverStream isn't setting the Twitch title for this channel, so check that the title you set starts with [Rerun], as Twitch asks for pre-recorded streams.",
        source: SRC.twitchRerun,
      });
    } else if (!/^\[rerun\]/i.test(template)) {
      out.push({
        id: "twitch-rerun-title",
        platform: "twitch",
        severity: "warn",
        title: "Twitch asks reruns to start the title with [Rerun]",
        detail: `This channel's titles start with "${template.slice(0, 40)}". Twitch's help page asks for "[Rerun]" at the very start of the title of any pre-recorded stream.`,
        fix: { label: "Start titles with [Rerun]", patch: { titleTemplate: `[Rerun] ${template.replace(/^\[[^\]]*\]\s*/, "") || "{title}"}` } },
        source: SRC.twitchRerun,
      });
    }
    out.push({
      id: "twitch-rerun-label",
      platform: "twitch",
      severity: "check",
      title: "Tick Rerun in Twitch's Edit Stream Info",
      detail: "Twitch also asks you to tick the Rerun box and to start your go-live notification with [Rerun]. ForeverStream doesn't set either of these, so do it once in your Twitch dashboard.",
      source: SRC.twitchRerun,
    });
    out.push({
      id: "twitch-drops",
      platform: "twitch",
      severity: "check",
      title: "Keep the loop out of Drops campaigns",
      detail: "Twitch's guidelines treat earning Drops or channel points from a channel that isn't really live as cheating its rewards. Don't run the loop in a category with an active Drops campaign.",
      source: SRC.twitchGuidelines,
    });
  }

  if (platforms.includes("youtube")) {
    if (library.fromLinks > 0) {
      out.push({
        id: "youtube-reused",
        platform: "youtube",
        severity: "warn",
        title: `${library.fromLinks} ${library.fromLinks === 1 ? "video came" : "videos came"} from a link or an import`,
        detail: "YouTube's reused content policy covers the whole channel, live streams included, and applies even with the owner's permission. Loop only videos you made, or monetization can be taken off the entire channel.",
        source: SRC.ytReused,
      });
    }
    if (library.enabled > 0 && library.totalHours < 48) {
      const perDay = 24 / Math.max(library.totalHours, 0.1);
      out.push({
        id: "youtube-repetitive",
        platform: "youtube",
        severity: "warn",
        title: "The same videos repeat often",
        detail: `The whole library is ${library.totalHours.toFixed(1)} hours, so each video plays about ${perDay < 2 ? "once or twice" : `${Math.round(perDay)} times`} a day. YouTube's inauthentic content policy covers repetitive content, and reviewers judge the channel by where most of its watch time goes.`,
        source: SRC.ytReused,
      });
    }
    if (settings.output.restartAfterHours > 12) {
      out.push({
        id: "youtube-archive",
        platform: "youtube",
        severity: "warn",
        title: "YouTube may not save broadcasts longer than 12 hours",
        detail: `This channel restarts every ${settings.output.restartAfterHours} hours. YouTube says a live stream over 12 hours "may not be captured at all", and watch hours from a live stream that isn't saved as a video don't count toward the Partner Program. Restarting more often applies to every platform this channel streams to.`,
        fix: { label: "Restart every 11.5 hours", patch: { output: { restartAfterHours: 11.5 } } },
        source: SRC.ytArchive,
      });
    }
  }

  if (platforms.includes("kick")) {
    out.push({
      id: "kick-prerecorded",
      platform: "kick",
      severity: "risk",
      title: "Kick's Partner Program refuses pre-recorded streams",
      detail: "Kick lists pre-recorded content among the grounds to refuse or remove Kick Partner status. Subscriptions still unlock after 5 hours streamed, but don't count on Partner payouts from a rerun channel.",
      source: SRC.kickRefusal,
    });
    if (platforms.includes("twitch") || platforms.includes("youtube")) {
      out.push({
        id: "kick-multistream",
        platform: "kick",
        severity: "check",
        title: "Turn on Kick's Multistreaming toggle if you're a Kick Partner",
        detail: "This channel also streams to Twitch or YouTube. Kick Partners must turn on the Multistreaming toggle while live there, or Kick may cut their earnings or remove them.",
        source: SRC.kickMulti,
      });
    }
  }
  return out;
}

export { CHECKED_AT };

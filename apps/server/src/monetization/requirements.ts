/**
 * Monetization thresholds for each platform, in one place because they change.
 *
 * Checked against each platform's own pages on CHECKED_AT. When a platform changes a rule, update the numbers,
 * the source links and CHECKED_AT here, and the write-up in docs/monetization-research.md.
 */

export const CHECKED_AT = "2026-12-29";

export type MonetizationPlatform = "youtube" | "twitch" | "kick";

/**
 * What a requirement is measured in. Each platform has its own values, so "followers" on Twitch and Kick are
 * different numbers.
 */
export type MetricKey =
  | "followers"
  | "subscribers"
  | "publicUploads90d"
  | "watchHours12mo"
  | "shortsViews90d"
  | "hoursStreamedTotal"
  | "hoursStreamed30d"
  | "daysStreamed30d"
  | "viewerDays30d"
  | "partnerDays30d"
  | "partnerDaysPrior30d"
  | "avgViewers30d"
  | "uniqueChatters30d"
  | "activeSubs"
  | "vods7d"
  | "vods30d"
  | "verified";

export interface Requirement {
  metric: MetricKey;
  /** Short label, e.g. "Followers". */
  label: string;
  target: number;
  /** Extra words shown under the bar, e.g. "in the last 30 days". */
  window?: string;
}

/** Any one of these is enough, e.g. watch hours or Shorts views. */
export interface AnyOf {
  anyOf: Requirement[];
}

export interface Source {
  label: string;
  url: string;
}

export interface Program {
  id: string;
  platform: MonetizationPlatform;
  name: string;
  /** What reaching it gets you. */
  unlocks: string;
  requirements: Array<Requirement | AnyOf>;
  /** Steps no number can show, like turning on 2FA. */
  alsoNeeded?: string[];
  /** ISO date the rule starts or stops applying. */
  effectiveFrom?: string;
  effectiveUntil?: string;
  /** Who the rule applies to, when not everyone. */
  appliesTo?: string;
  sources: Source[];
}

const YT = {
  overview: { label: "YouTube Partner Program overview", url: "https://support.google.com/youtube/answer/72851" },
  expanded: { label: "Expanded YouTube Partner Program", url: "https://support.google.com/youtube/answer/13429240" },
  changes2027: { label: "Changes to the YouTube Partner Program", url: "https://support.google.com/youtube/answer/12843009" },
};
const TW = {
  affiliate: { label: "Twitch Affiliate Program FAQ", url: "https://help.twitch.tv/s/article/twitch-affiliate-program-faq" },
  partner: { label: "Tips for applying to the Partner Program", url: "https://help.twitch.tv/s/article/tips-for-applying-to-the-partner-program" },
};
const KICK = {
  subs: { label: "How to enable subscriptions on Kick", url: "https://help.kick.com/en/articles/12273402-how-to-become-a-kick-partner-and-how-kick-streaming-works" },
  verified: { label: "How to become verified on Kick", url: "https://help.kick.com/en/articles/7135949-how-to-become-verified-on-kick-com" },
  partner: { label: "How to join the Kick Partner Program", url: "https://help.kick.com/en/articles/8894103-how-to-join-the-kick-partner-program" },
};

const ytWatchOrShorts = (hours: number, shorts: number): AnyOf => ({
  anyOf: [
    { metric: "watchHours12mo", label: "Public watch hours", target: hours, window: "in the last 12 months" },
    { metric: "shortsViews90d", label: "Shorts views", target: shorts, window: "in the last 90 days" },
  ],
});

export const PROGRAMS: Program[] = [
  {
    id: "youtube-early",
    platform: "youtube",
    name: "YouTube Partner Program, early features",
    unlocks: "Channel memberships, Super Chat, Super Stickers, Super Thanks and Shopping",
    requirements: [
      { metric: "subscribers", label: "Subscribers", target: 500 },
      { metric: "publicUploads90d", label: "Public uploads", target: 3, window: "in the last 90 days" },
      ytWatchOrShorts(3000, 3_000_000),
    ],
    alsoNeeded: ["Live in a country where the expanded program is offered"],
    sources: [YT.expanded, YT.changes2027],
  },
  {
    id: "youtube-ads",
    platform: "youtube",
    name: "YouTube Partner Program, ad revenue",
    unlocks: "A share of ad and YouTube Premium revenue",
    requirements: [{ metric: "subscribers", label: "Subscribers", target: 1000 }, ytWatchOrShorts(4000, 10_000_000)],
    effectiveUntil: "2027-01-31",
    sources: [YT.overview, YT.expanded],
  },
  {
    id: "youtube-ads-2027",
    platform: "youtube",
    name: "YouTube Partner Program, ad revenue from 1 February 2027",
    unlocks: "A share of ad and YouTube Premium revenue",
    requirements: [{ metric: "subscribers", label: "Subscribers", target: 1000 }, ytWatchOrShorts(8000, 20_000_000)],
    effectiveFrom: "2027-02-01",
    appliesTo: "New applicants. Channels already in the program keep earning if they accept the new terms in YouTube Studio by 31 January 2027.",
    sources: [YT.changes2027],
  },
  {
    id: "twitch-affiliate",
    platform: "twitch",
    name: "Twitch Affiliate",
    unlocks: "Payouts from subs, Bits and ads",
    requirements: [
      { metric: "followers", label: "Followers", target: 25 },
      { metric: "hoursStreamed30d", label: "Hours streamed", target: 4, window: "in the last 30 days" },
      { metric: "daysStreamed30d", label: "Days streamed", target: 4, window: "in the last 30 days" },
      { metric: "viewerDays30d", label: "Days with 3 or more average viewers", target: 4, window: "in the last 30 days" },
    ],
    alsoNeeded: ["Two-factor authentication on the Twitch account"],
    sources: [TW.affiliate],
  },
  {
    id: "twitch-partner",
    platform: "twitch",
    name: "Twitch Partner (eligible to apply)",
    unlocks: "Partner status and the Partner Plus revenue share",
    requirements: [
      { metric: "partnerDays30d", label: "Days with 75 or more average viewers", target: 6, window: "in the last 30 days" },
      { metric: "partnerDaysPrior30d", label: "Days with 75 or more average viewers", target: 6, window: "in the 30 days before that" },
    ],
    alsoNeeded: ["Recent past broadcasts published", "No suspension in the last 60 days", "Embedded and front-page viewers don't count"],
    sources: [TW.partner],
  },
  {
    id: "kick-subs",
    platform: "kick",
    name: "Kick subscriptions",
    unlocks: "Subscriptions, with 95% of sub revenue going to you",
    requirements: [{ metric: "hoursStreamedTotal", label: "Hours streamed", target: 5, window: "in total" }],
    sources: [KICK.subs],
  },
  {
    id: "kick-verified",
    platform: "kick",
    name: "Kick verified",
    unlocks: "A verified badge, and a step toward the Kick Partner Program",
    requirements: [
      { metric: "hoursStreamed30d", label: "Hours streamed", target: 15, window: "in the last 30 days" },
      { metric: "avgViewers30d", label: "Average viewers", target: 50, window: "over the last 30 days" },
      { metric: "uniqueChatters30d", label: "Unique chatters", target: 100, window: "in the last 30 days" },
      { metric: "activeSubs", label: "Active subscriptions", target: 10 },
      { metric: "vods7d", label: "VODs on the channel", target: 2, window: "in the last 7 days" },
    ],
    alsoNeeded: ["Two-factor authentication", "No Terms of Service violations in the last 30 days"],
    sources: [KICK.verified],
  },
  {
    id: "kick-partner",
    platform: "kick",
    name: "Kick Partner Program (eligible to apply)",
    unlocks: "Kick Partner payouts per stream",
    requirements: [
      { metric: "avgViewers30d", label: "Average viewers", target: 75, window: "over the last 30 days" },
      { metric: "hoursStreamed30d", label: "Hours streamed", target: 30, window: "in the last 30 days" },
      { metric: "activeSubs", label: "Active subscriptions", target: 25 },
      { metric: "uniqueChatters30d", label: "Unique chatters", target: 250, window: "in the last 30 days" },
      { metric: "vods30d", label: "VODs on the channel", target: 3, window: "in the last 30 days" },
      { metric: "followers", label: "Followers", target: 250 },
      { metric: "verified", label: "Verified channel", target: 1 },
    ],
    alsoNeeded: ["A completed About section with social links", "Original, live content: Kick refuses pre-recorded streams"],
    sources: [KICK.partner],
  },
];

/** Values a person types in, per platform, because no API ForeverStream uses gives them. */
export const MANUAL_METRICS: Record<MonetizationPlatform, Array<{ metric: MetricKey; label: string; hint: string; boolean?: boolean }>> = {
  youtube: [
    { metric: "subscribers", label: "Subscribers", hint: "Filled in from YouTube when the uploader is connected" },
    { metric: "watchHours12mo", label: "Public watch hours, last 12 months", hint: "YouTube Studio > Earn" },
    { metric: "shortsViews90d", label: "Shorts views, last 90 days", hint: "YouTube Studio > Earn" },
    { metric: "publicUploads90d", label: "Public uploads, last 90 days", hint: "YouTube Studio > Earn" },
  ],
  twitch: [
    { metric: "followers", label: "Followers", hint: "Filled in from Twitch when it's connected in Settings" },
  ],
  kick: [
    { metric: "followers", label: "Followers", hint: "Your Kick creator dashboard" },
    { metric: "avgViewers30d", label: "Average viewers, last 30 days", hint: "Your Kick creator dashboard" },
    { metric: "uniqueChatters30d", label: "Unique chatters, last 30 days", hint: "Your Kick creator dashboard" },
    { metric: "activeSubs", label: "Active subscriptions", hint: "Your Kick creator dashboard" },
    { metric: "vods7d", label: "VODs in the last 7 days", hint: "Your Kick channel's videos" },
    { metric: "vods30d", label: "VODs in the last 30 days", hint: "Your Kick channel's videos" },
    { metric: "verified", label: "Channel is verified", hint: "", boolean: true },
  ],
};

export function isAnyOf(r: Requirement | AnyOf): r is AnyOf {
  return "anyOf" in r;
}

/** Programs in force on `today`, plus ones starting within `aheadDays`. */
export function programsFor(platform: MonetizationPlatform, today: string, aheadDays = 120): Array<Program & { upcoming: boolean }> {
  const ahead = new Date(Date.parse(today) + aheadDays * 86400_000).toISOString().slice(0, 10);
  return PROGRAMS.filter((p) => p.platform === platform)
    .filter((p) => !p.effectiveUntil || p.effectiveUntil >= today)
    .filter((p) => !p.effectiveFrom || p.effectiveFrom <= ahead)
    .map((p) => ({ ...p, upcoming: !!p.effectiveFrom && p.effectiveFrom > today }));
}

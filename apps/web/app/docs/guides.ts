import type { Feature, FeatureSet } from "../features";

/** Every feature guide, in reading order. The sidebar, the docs home page and the next and previous links all read this. */
export const GUIDES = [
  { slug: "library", name: "Library and play order", tone: "blue", blurb: "Add videos, choose what plays, and let new footage arrive on its own.", features: [] },
  { slug: "broadcast", name: "Destinations and quality", tone: "emerald", blurb: "Stream to several platforms at once, pick a quality, and stay on air.", features: [] },
  { slug: "on-air", name: "Live relay, schedule and overlays", tone: "sky", blurb: "Show your live stream, plan the week, and draw text and images on the video.", features: ["LIVE_RELAY", "SCHEDULE", "OVERLAYS"] },
  { slug: "recording", name: "Recording and uploads", tone: "violet", blurb: "Record from OBS, then send each stream to YouTube, storage or the library.", features: ["UPLOADS"] },
  { slug: "chat", name: "Chat bot, votes and alerts", tone: "rose", blurb: "Answer viewers, let them pick the next video, and announce when you go live.", features: ["CHAT_BOT", "LIVE_ALERTS"] },
  { slug: "analytics", name: "Analytics and monetization", tone: "blue", blurb: "What each number means, and how far the channel is from earning.", features: ["ANALYTICS", "MONETIZATION"] },
  { slug: "clips", name: "Auto clips", tone: "amber", blurb: "Find moments in past streams and turn them into vertical clips. Preview.", features: ["AUTO_CLIPS"] },
  { slug: "team", name: "Team and channels", tone: "slate", blurb: "Give people the right access and run several channels on one server.", features: ["TEAM", "CHANNELS"] },
] as const satisfies readonly { slug: string; name: string; tone: string; blurb: string; features: readonly Feature[] }[];

export type GuideSlug = (typeof GUIDES)[number]["slug"];

export type GuideInfo = (typeof GUIDES)[number];

/** The guides to show: one about features that are all switched off is left out. A guide about no switch always shows. */
export function shownGuides(set: FeatureSet): GuideInfo[] {
  return GUIDES.filter((g) => {
    const keys: readonly Feature[] = g.features;
    return keys.length === 0 || keys.some((f) => set[f]);
  });
}

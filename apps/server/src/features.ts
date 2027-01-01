/**
 * Feature switches. Each feature can be turned on or off with an environment variable, so a server (or the
 * desktop app) can leave out parts that aren't ready. A feature that is off is hidden in the dashboard and
 * refused by the API, and its background work doesn't run.
 *
 *   FEATURE_CHAT_BOT=true            turns one feature on or off (true/false, on/off, yes/no, 1/0)
 *   FEATURES_OFF=AUTO_CLIPS,UPLOADS  turns several off at once
 *   FEATURES_ON=CHAT_BOT             turns several on at once
 *
 * A FEATURE_<NAME> variable wins over both lists. A name in both lists is off.
 * The website reads the same names (apps/web/app/features.ts); keep the two lists in step.
 */

import { logger } from "./log.js";

export const FEATURES = {
  LIBRARY_LINKS: { on: true, label: "Add videos by link, and import past broadcasts from YouTube or Twitch" },
  SOURCES: { on: true, label: "Automatic sources (past broadcasts, playlists, S3, Google Drive, Dropbox)" },
  SCHEDULE: { on: true, label: "Schedule blocks that play one folder at set times" },
  OVERLAYS: { on: true, label: "Overlays: now playing, countdown and an image" },
  LIVE_RELAY: { on: false, label: "Live relay: play your live stream instead of the loop while you're live" },
  CHAT_BOT: { on: false, label: "Twitch chat bot: commands, chat votes and !clip" },
  LIVE_ALERTS: { on: true, label: "Go-live alerts in Discord (and in chat when the chat bot is on)" },
  TITLE_UPDATES: { on: true, label: "Update the Twitch stream title for each video" },
  TWITCH_LOGIN: { on: true, label: "Sign in with Twitch" },
  UPLOADS: { on: true, label: "Record from OBS and upload (the Uploads tab)" },
  ANALYTICS: { on: true, label: "Analytics tab" },
  MONETIZATION: { on: true, label: "Monetization, in the Analytics tab" },
  AUTO_CLIPS: { on: false, label: "Auto clips (needs the clipper service)" },
  TEAM: { on: true, label: "Team accounts: add people as owners, editors or viewers" },
  CHANNELS: { on: true, label: "Add, rename and remove channels" },
} as const satisfies Record<string, { on: boolean; label: string }>;

export type Feature = keyof typeof FEATURES;
export type FeatureSet = Record<Feature, boolean>;

const YES = new Set(["1", "true", "on", "yes", "enabled"]);
const NO = new Set(["0", "false", "off", "no", "disabled"]);

/** "chat-bot", " Chat_Bot " and "CHAT_BOT" are the same name. */
function normalize(name: string): string {
  return name.trim().toUpperCase().replace(/[-\s]+/g, "_");
}

function list(raw: string | undefined): Set<string> {
  return new Set((raw ?? "").split(",").map(normalize).filter(Boolean));
}

/** Which features are on, from environment variables. `warn` hears about values and names it doesn't know. */
export function readFeatures(env: Record<string, string | undefined> = process.env, warn: (message: string) => void = () => {}): FeatureSet {
  const off = list(env.FEATURES_OFF);
  const on = list(env.FEATURES_ON);
  for (const name of [...off, ...on]) if (!(name in FEATURES)) warn(`Unknown feature "${name}" in FEATURES_ON or FEATURES_OFF`);
  const out = {} as FeatureSet;
  for (const key of Object.keys(FEATURES) as Feature[]) {
    let value: boolean = FEATURES[key].on;
    if (on.has(key)) value = true;
    if (off.has(key)) value = false;
    const raw = env[`FEATURE_${key}`];
    if (raw !== undefined && raw.trim() !== "") {
      const v = raw.trim().toLowerCase();
      if (YES.has(v)) value = true;
      else if (NO.has(v)) value = false;
      else warn(`FEATURE_${key}="${raw}" isn't true or false, so it stays ${value ? "on" : "off"}`);
    }
    out[key] = value;
  }
  return out;
}

const log = logger("features");
let current: FeatureSet = readFeatures(process.env, (m) => log.warn(m));

/** The switches this server runs with. */
export function features(): FeatureSet {
  return current;
}

export function isOn(key: Feature): boolean {
  return current[key];
}

/** For tests: run with other switches. */
export function setFeatures(next: Partial<FeatureSet>): void {
  current = { ...current, ...next };
}

/** The message the API answers with when a feature is off. */
export function offMessage(key: Feature): string {
  return `${FEATURES[key].label.split(":")[0]} is turned off on this server. Set FEATURE_${key}=true to turn it on.`;
}

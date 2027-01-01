/**
 * Feature switches for the website. The names are the server's (apps/server/src/features.ts), so one variable
 * means the same thing in both places, plus four that only the website has. A feature that is off is left out
 * of the pages (its section, guide and links), and its pages and API routes answer as if they weren't there.
 *
 *   FEATURE_CHAT_BOT=true            turns one feature on or off (true/false, on/off, yes/no, 1/0)
 *   FEATURES_OFF=AUTO_CLIPS,UPLOADS  turns several off at once
 *   FEATURES_ON=ACCOUNTS             turns several on at once
 *
 * A FEATURE_<NAME> variable wins over both lists. A name in both lists is off. They are read when a page is
 * served, so a change needs a restart (in Coolify, a redeploy), not a new build. A static export reads them
 * once, when it is built.
 */

/** The same names and defaults as the server. test/features.test.mjs checks the two lists match. */
export const SHARED_FEATURES = {
  LIBRARY_LINKS: true,
  SOURCES: true,
  SCHEDULE: true,
  OVERLAYS: true,
  LIVE_RELAY: false,
  CHAT_BOT: false,
  LIVE_ALERTS: true,
  TITLE_UPDATES: true,
  TWITCH_LOGIN: true,
  UPLOADS: true,
  ANALYTICS: true,
  MONETIZATION: true,
  AUTO_CLIPS: false,
  TEAM: true,
  CHANNELS: true,
} as const;

/** Only on the website. */
export const SITE_FEATURES = {
  /** Log in and Register. Before turning it on, give DATA_DIR a disk that survives deploys, or accounts are lost. */
  ACCOUNTS: false,
  /** The hosted plan form. Turn it on once SMTP_URL, MAIL_FROM and SALES_EMAIL are set. Until then the site shows an email address. */
  SALES_FORM: false,
  /** The dashboard at /account for hosted customers listed in hosts.json. */
  HOSTED_DASHBOARD: true,
  /** Public channel pages at /channel/<name>, and their editor at /account/channel. */
  CHANNEL_PAGES: true,
} as const;

export const FEATURES = { ...SHARED_FEATURES, ...SITE_FEATURES };
export type Feature = keyof typeof FEATURES;
export type FeatureSet = Record<Feature, boolean>;

const YES = new Set(["1", "true", "on", "yes", "enabled"]);
const NO = new Set(["0", "false", "off", "no", "disabled"]);

const normalize = (name: string) => name.trim().toUpperCase().replace(/[-\s]+/g, "_");
const list = (raw: string | undefined) => new Set((raw ?? "").split(",").map(normalize).filter(Boolean));

/** Which features are on, from environment variables. Same rules as the server. */
export function readFeatures(env: Record<string, string | undefined> = process.env): FeatureSet {
  const off = list(env.FEATURES_OFF);
  const on = list(env.FEATURES_ON);
  const out = {} as FeatureSet;
  for (const key of Object.keys(FEATURES) as Feature[]) {
    let value: boolean = FEATURES[key];
    if (on.has(key)) value = true;
    if (off.has(key)) value = false;
    const raw = env[`FEATURE_${key}`]?.trim().toLowerCase();
    if (raw && YES.has(raw)) value = true;
    else if (raw && NO.has(raw)) value = false;
    out[key] = value;
  }
  return out;
}

/** The switches for this request. Read each time, so a restart with new variables is enough. */
export function features(): FeatureSet {
  return readFeatures(process.env);
}

export function isOn(key: Feature): boolean {
  return features()[key];
}

/** True when any of the features is on: a page or section about several shows while one of them is. */
export function anyOn(keys: readonly Feature[], set: FeatureSet = features()): boolean {
  return keys.some((k) => set[k]);
}

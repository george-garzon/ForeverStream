/**
 * Reads earnings-related numbers from each platform's API, using sign-ins ForeverStream already has:
 * the Twitch rerun account from Settings and the YouTube account from the VOD uploader.
 *
 * Every line says plainly whether the platform's API offers the number at all, so the dashboard never
 * shows a blank where the real answer is "this isn't available".
 */
import type { Settings } from "../config.js";
import { accessToken, type YouTubeCreds } from "../vod/youtube.js";
import type { MonetizationPlatform } from "./requirements.js";

export type LineStatus = "ok" | "not-connected" | "needs-permission" | "not-offered" | "error";

export interface EarningsLine {
  label: string;
  value: string | null;
  status: LineStatus;
  note: string;
}

export interface PlatformEarnings {
  platform: MonetizationPlatform;
  /** Account the numbers are for, when known. */
  account: string | null;
  lines: EarningsLine[];
  /** Counts used for eligibility progress. */
  counts: { followers?: number; subscribers?: number };
}

class ApiError extends Error {
  constructor(public status: number, message: string) {
    super(message);
  }
}

async function getJson(url: string, headers: Record<string, string>): Promise<any> {
  const res = await fetch(url, { headers, signal: AbortSignal.timeout(15_000) });
  if (!res.ok) throw new ApiError(res.status, (await res.text().catch(() => "")).slice(0, 200));
  return res.json();
}

const denied = (err: unknown) => err instanceof ApiError && (err.status === 401 || err.status === 403);
const short = (err: unknown) => (err instanceof Error ? err.message : String(err)).slice(0, 160);

// ---------- Twitch ----------

const TWITCH_NO_REVENUE: EarningsLine = {
  label: "Ad revenue and payouts",
  value: null,
  status: "not-offered",
  note: "Twitch's API has no revenue, ad earnings or payout data. Your Twitch dashboard's Revenue page shows them.",
};
const TWITCH_NO_TIPS: EarningsLine = {
  label: "Donations and tips",
  value: null,
  status: "not-offered",
  note: "Tips sent through other services aren't part of Twitch's API.",
};

export async function twitchEarnings(settings: Settings): Promise<PlatformEarnings> {
  const t = settings.twitch;
  const login = t.rerunChannel.trim().toLowerCase();
  if (!t.clientId || !t.oauthToken || !login) {
    const note = "Connect the rerun channel's Twitch account in Settings to read this.";
    return {
      platform: "twitch",
      account: login || null,
      counts: {},
      lines: [
        { label: "Subscriptions", value: null, status: "not-connected", note },
        { label: "Bits cheered this month", value: null, status: "not-connected", note },
        TWITCH_NO_REVENUE,
        TWITCH_NO_TIPS,
      ],
    };
  }
  const headers = { "Client-Id": t.clientId, Authorization: `Bearer ${t.oauthToken.replace(/^oauth:/, "")}` };
  const helix = (p: string) => getJson(`https://api.twitch.tv/helix${p}`, headers);
  const counts: PlatformEarnings["counts"] = {};
  let id: string;
  try {
    id = (await helix(`/users?login=${encodeURIComponent(login)}`))?.data?.[0]?.id;
    if (!id) throw new Error(`No Twitch user called ${login}`);
  } catch (err) {
    const note = `Couldn't reach Twitch: ${short(err)}`;
    return {
      platform: "twitch",
      account: login,
      counts,
      lines: [
        { label: "Subscriptions", value: null, status: "error", note },
        { label: "Bits cheered this month", value: null, status: "error", note },
        TWITCH_NO_REVENUE,
        TWITCH_NO_TIPS,
      ],
    };
  }

  // Any user token gets the follower total, even without moderator:read:followers.
  try {
    const f = await helix(`/channels/followers?broadcaster_id=${id}&first=1`);
    if (typeof f?.total === "number") counts.followers = f.total;
  } catch { /* progress falls back to a typed-in number */ }

  const lines: EarningsLine[] = [];
  try {
    const s = await helix(`/subscriptions?broadcaster_id=${id}&first=1`);
    lines.push({
      label: "Subscriptions",
      value: `${s.total ?? 0} subs, ${s.points ?? 0} sub points`,
      status: "ok",
      note: "Includes gifted subs. Sub points count Tier 1 as 1, Tier 2 as 2 and Tier 3 as 6.",
    });
  } catch (err) {
    lines.push(denied(err)
      ? { label: "Subscriptions", value: null, status: "needs-permission", note: "The Twitch token in Settings needs the channel:read:subscriptions permission. Make a new token with it to see subs here." }
      : { label: "Subscriptions", value: null, status: "error", note: `Twitch answered: ${short(err)}` });
  }
  try {
    const b = await helix(`/bits/leaderboard?count=100&period=month&started_at=${encodeURIComponent(new Date().toISOString())}`);
    const total = (b?.data ?? []).reduce((a: number, r: { score?: number }) => a + (r.score ?? 0), 0);
    lines.push({ label: "Bits cheered this month", value: `${total.toLocaleString("en-US")} Bits`, status: "ok", note: "From the top 100 cheerers. Twitch's month runs on Pacific time." });
  } catch (err) {
    lines.push(denied(err)
      ? { label: "Bits cheered this month", value: null, status: "needs-permission", note: "The Twitch token in Settings needs the bits:read permission. Make a new token with it to see Bits here." }
      : { label: "Bits cheered this month", value: null, status: "error", note: `Twitch answered: ${short(err)}` });
  }
  lines.push(TWITCH_NO_REVENUE, TWITCH_NO_TIPS);
  return { platform: "twitch", account: login, counts, lines };
}

// ---------- YouTube ----------

const YT_NO_REVENUE: EarningsLine = {
  label: "Ad and Premium revenue",
  value: null,
  status: "needs-permission",
  note: "YouTube shares revenue only through its Analytics API, with a separate monetary reporting permission and only for channels already in the Partner Program. The uploader's sign-in doesn't include it, so YouTube Studio > Earn is the place to look.",
};
const YT_NO_MEMBERS: EarningsLine = {
  label: "Channel memberships",
  value: null,
  status: "needs-permission",
  note: "YouTube's memberships API needs a separate permission that the uploader's sign-in doesn't ask for.",
};

export async function youtubeEarnings(creds: YouTubeCreds | null): Promise<PlatformEarnings> {
  if (!creds || !creds.clientId || !creds.clientSecret || !creds.refreshToken) {
    return {
      platform: "youtube",
      account: null,
      counts: {},
      lines: [
        { label: "Super Chat and Super Stickers, last 30 days", value: null, status: "not-connected", note: "Connect YouTube in the Uploads tab to read this. It reads the account the uploader signs in as." },
        YT_NO_REVENUE,
        YT_NO_MEMBERS,
      ],
    };
  }
  const counts: PlatformEarnings["counts"] = {};
  let account: string | null = null;
  let token: string;
  try {
    token = await accessToken(creds);
  } catch (err) {
    return {
      platform: "youtube",
      account,
      counts,
      lines: [{ label: "Super Chat and Super Stickers, last 30 days", value: null, status: "error", note: short(err) }, YT_NO_REVENUE, YT_NO_MEMBERS],
    };
  }
  const headers = { Authorization: `Bearer ${token}` };
  try {
    const c = await getJson("https://www.googleapis.com/youtube/v3/channels?part=snippet,statistics&mine=true", headers);
    const item = c?.items?.[0];
    account = item?.snippet?.title ?? null;
    const subs = Number(item?.statistics?.subscriberCount);
    if (item && !item.statistics?.hiddenSubscriberCount && Number.isFinite(subs)) counts.subscribers = subs;
  } catch { /* progress falls back to a typed-in number */ }

  const lines: EarningsLine[] = [];
  try {
    const byCurrency = new Map<string, number>();
    let events = 0;
    let pageToken = "";
    // The API returns events from the last 30 days, newest first, 50 at a time.
    for (let page = 0; page < 20; page++) {
      const r = await getJson(`https://www.googleapis.com/youtube/v3/superChatEvents?part=snippet&maxResults=50${pageToken ? `&pageToken=${encodeURIComponent(pageToken)}` : ""}`, headers);
      for (const e of r?.items ?? []) {
        const cur = String(e?.snippet?.currency ?? "").toUpperCase();
        const micros = Number(e?.snippet?.amountMicros);
        if (!cur || !Number.isFinite(micros)) continue;
        byCurrency.set(cur, (byCurrency.get(cur) ?? 0) + micros / 1e6);
        events++;
      }
      pageToken = r?.nextPageToken ?? "";
      if (!pageToken) break;
    }
    const value = events
      ? [...byCurrency.entries()].map(([c, v]) => `${c} ${v.toFixed(2)}`).join(", ") + ` from ${events}`
      : "None";
    lines.push({ label: "Super Chat and Super Stickers, last 30 days", value, status: "ok", note: "What viewers paid, before YouTube's share. Totals are per currency." });
  } catch (err) {
    lines.push({ label: "Super Chat and Super Stickers, last 30 days", value: null, status: denied(err) ? "needs-permission" : "error", note: `YouTube answered: ${short(err)}` });
  }
  lines.push(YT_NO_REVENUE, YT_NO_MEMBERS);
  return { platform: "youtube", account, counts, lines };
}

// ---------- Kick ----------

export function kickEarnings(): PlatformEarnings {
  return {
    platform: "kick",
    account: null,
    counts: {},
    lines: [
      { label: "Subscriptions and gifted subs", value: null, status: "not-offered", note: "Kick sends these only as webhooks to a public web address, which ForeverStream doesn't receive yet. Your Kick dashboard shows them." },
      { label: "KICKs", value: null, status: "not-offered", note: "Kick's API has a KICKs leaderboard behind a Kick sign-in, which ForeverStream doesn't have yet." },
      { label: "Revenue and payouts", value: null, status: "not-offered", note: "Kick's API has no revenue or payout data." },
    ],
  };
}

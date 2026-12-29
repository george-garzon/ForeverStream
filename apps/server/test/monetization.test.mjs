// Run with: npm test -w @foreverstream/server  (builds first, then uses Node's test runner)
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const dist = process.env.FS_DIST ?? path.join(here, "..", "dist");
const { measuredMetrics, programProgress, policyCheck } = await import(path.join(dist, "monetization", "checks.js"));
const { programsFor, PROGRAMS, CHECKED_AT } = await import(path.join(dist, "monetization", "requirements.js"));
const { cleanInputs, mergeMetrics, MonetizationStore } = await import(path.join(dist, "monetization", "index.js"));
const { twitchEarnings, youtubeEarnings, kickEarnings } = await import(path.join(dist, "monetization", "platforms.js"));
const { Analytics } = await import(path.join(dist, "analytics.js"));
const { DEFAULT_SETTINGS } = await import(path.join(dist, "config.js"));

const tmp = (name) => mkdtempSync(path.join(tmpdir(), `fs-${name}-`));
const day = (i, onAirHours, avgViewers) => ({ date: `2026-11-${String(i).padStart(2, "0")}`, onAirHours, avgViewers });

test("every threshold links to the platform's own page", () => {
  assert.match(CHECKED_AT, /^\d{4}-\d{2}-\d{2}$/);
  for (const p of PROGRAMS) {
    assert.ok(p.sources.length > 0, p.id);
    for (const s of p.sources) assert.match(s.url, /^https:\/\/(support\.google\.com|help\.twitch\.tv|help\.kick\.com)\//, p.id);
  }
});

test("YouTube's ad threshold switches to 8,000 hours on 1 February 2027", () => {
  const ids = (d) => programsFor("youtube", d).map((p) => `${p.id}${p.upcoming ? " (upcoming)" : ""}`);
  assert.deepEqual(ids("2026-09-01"), ["youtube-early", "youtube-ads"]);
  assert.deepEqual(ids("2026-12-29"), ["youtube-early", "youtube-ads", "youtube-ads-2027 (upcoming)"]);
  assert.deepEqual(ids("2027-01-31"), ["youtube-early", "youtube-ads", "youtube-ads-2027 (upcoming)"]);
  assert.deepEqual(ids("2027-02-01"), ["youtube-early", "youtube-ads-2027"]);
  const ads = programsFor("youtube", "2027-02-01").find((p) => p.id === "youtube-ads-2027");
  assert.equal(ads.requirements[1].anyOf[0].target, 8000);
});

test("measured metrics count days, hours and viewer days from the channel's own analytics", () => {
  const rows = [];
  for (let i = 0; i < 60; i++) rows.push(day(i, i % 2 ? 0 : 20, i < 30 ? 80 : i % 4 === 0 ? 5 : 1));
  const m = measuredMetrics(rows);
  assert.equal(m.twitch.daysStreamed30d.value, 15);
  assert.equal(m.twitch.hoursStreamed30d.value, 300);
  assert.equal(m.twitch.viewerDays30d.value, 7, "days on air with 3+ average viewers");
  assert.equal(m.twitch.partnerDays30d.value, 0);
  assert.equal(m.twitch.partnerDaysPrior30d.value, 15);
  assert.equal(m.kick.hoursStreamedTotal.value, 600);
  assert.deepEqual(m.youtube, {});
});

test("no viewer samples means viewer-based progress is unknown, not zero", () => {
  const m = measuredMetrics([1, 2, 3, 4, 5].map((i) => day(i, 24, null)));
  assert.equal(m.twitch.viewerDays30d, undefined);
  const affiliate = programProgress("twitch", { ...m.twitch, followers: { value: 40, source: "twitch" } }, "2026-12-29")
    .find((p) => p.id === "twitch-affiliate");
  assert.equal(affiliate.eligible, null);
  const viewerRow = affiliate.requirements.find((r) => r.metric === "viewerDays30d");
  assert.equal(viewerRow.value, null);
  assert.equal(viewerRow.share, null);
});

test("any one alternative is enough, and a short value makes a program not eligible", () => {
  const metrics = {
    subscribers: { value: 1200, source: "youtube" },
    watchHours12mo: { value: 100, source: "manual" },
    shortsViews90d: { value: 12_000_000, source: "manual" },
  };
  const ads = programProgress("youtube", metrics, "2026-12-29").find((p) => p.id === "youtube-ads");
  assert.equal(ads.eligible, true);
  const later = programProgress("youtube", metrics, "2026-12-29").find((p) => p.id === "youtube-ads-2027");
  assert.equal(later.eligible, false, "12M Shorts views is under the 20M bar from 2027");
  assert.equal(later.upcoming, true);
});

test("an API count wins over a typed-in one, and typed-in values fill gaps", () => {
  const m = mergeMetrics({ hoursStreamed30d: { value: 10, source: "measured" } }, { followers: 5, hoursStreamed30d: 999 }, { followers: 30 }, "twitch");
  assert.deepEqual(m.followers, { value: 30, source: "twitch" });
  assert.deepEqual(m.hoursStreamed30d, { value: 10, source: "measured" });
  const kick = mergeMetrics({}, { followers: 5 }, undefined, null);
  assert.deepEqual(kick.followers, { value: 5, source: "manual" });
});

test("typed-in numbers: known fields only, no negatives, empty clears", () => {
  const a = cleanInputs({ kick: { followers: "120", activeSubs: -3, verified: true, bogus: 5 }, twitch: { followers: 9 }, other: { x: 1 } });
  assert.deepEqual(a.kick, { followers: 120, verified: 1 });
  assert.deepEqual(a.twitch, { followers: 9 });
  const b = cleanInputs({ kick: { followers: "" } }, a);
  assert.deepEqual(b.kick, { verified: 1 });
  assert.deepEqual(b.twitch, { followers: 9 }, "platforms not in the patch are kept");

  const dir = tmp("mon");
  const store = new MonetizationStore(dir);
  store.update({ youtube: { watchHours12mo: 2500 } });
  assert.equal(new MonetizationStore(dir).inputs.youtube.watchHours12mo, 2500);
  writeFileSync(path.join(dir, "monetization.json"), "{not json");
  assert.deepEqual(new MonetizationStore(dir).inputs, { youtube: {}, twitch: {}, kick: {} });
});

function settingsWith(platforms, patch = {}) {
  const s = structuredClone(DEFAULT_SETTINGS);
  s.destinations = platforms.map((p, i) => ({ id: String(i), name: p, platform: p, url: "rtmp://example.com/app", key: "k", enabled: true }));
  return { ...s, ...patch, twitch: { ...s.twitch, enabled: true, ...(patch.twitch ?? {}) } };
}
const lib = { enabled: 40, fromLinks: 0, totalHours: 200 };
const ids = (findings) => findings.map((f) => f.id).sort();

test("policy check: Kick partner rule, multistream toggle and no findings without destinations", () => {
  assert.deepEqual(policyCheck(settingsWith([]), lib), []);
  const kickOnly = policyCheck(settingsWith(["kick"]), lib);
  assert.deepEqual(ids(kickOnly), ["kick-prerecorded"]);
  assert.equal(kickOnly[0].severity, "risk");
  assert.ok(ids(policyCheck(settingsWith(["kick", "twitch"]), lib)).includes("kick-multistream"));
  const disabled = settingsWith(["kick"]);
  disabled.destinations[0].enabled = false;
  assert.deepEqual(policyCheck(disabled, lib), []);
});

test("policy check: Twitch title must start with [Rerun], with a one-click fix", () => {
  const def = policyCheck(settingsWith(["twitch"]), lib).find((f) => f.id === "twitch-rerun-title");
  assert.ok(def, "the default '[24/7 Rerun]' title doesn't start with [Rerun]");
  assert.equal(def.fix.patch.titleTemplate, "[Rerun] {title}");
  const ok = policyCheck(settingsWith(["twitch"], { titleTemplate: "[RERUN] {title} | 24/7" }), lib);
  assert.ok(!ok.some((f) => f.id === "twitch-rerun-title"));
  const manual = policyCheck(settingsWith(["twitch"], { twitch: { updateTitle: false } }), lib);
  assert.ok(manual.some((f) => f.id === "twitch-rerun-title-manual"));
});

test("policy check: YouTube archive length, reused and repetitive content", () => {
  const found = policyCheck(settingsWith(["youtube"]), { enabled: 3, fromLinks: 2, totalHours: 6 });
  assert.deepEqual(ids(found), ["youtube-archive", "youtube-repetitive", "youtube-reused"]);
  assert.match(found.find((f) => f.id === "youtube-repetitive").detail, /4 times a day/);
  assert.deepEqual(found.find((f) => f.id === "youtube-archive").fix.patch, { output: { restartAfterHours: 11.5 } });
  const short = settingsWith(["youtube"]);
  short.output = { ...short.output, restartAfterHours: 11.5 };
  assert.deepEqual(policyCheck(short, lib), []);
});

test("analytics daily rows cover each day, with null viewers when none were sampled", () => {
  const a = new Analytics(tmp("an"));
  a.onAir(7200, "x");
  a.viewers(4);
  a.viewers(6);
  const rows = a.daily(3);
  a.close();
  assert.equal(rows.length, 3);
  assert.deepEqual(rows.at(-1), { date: new Date().toISOString().slice(0, 10), onAirHours: 2, avgViewers: 5 });
  assert.equal(rows[0].avgViewers, null);
});

/** Replaces fetch for one test with answers by URL. */
async function withFetch(routes, fn) {
  const real = globalThis.fetch;
  const seen = [];
  globalThis.fetch = async (url, init) => {
    seen.push({ url: String(url), init });
    for (const [match, answer] of routes) {
      if (String(url).includes(match)) {
        const { status = 200, body = {} } = typeof answer === "function" ? answer(String(url)) : answer;
        return new Response(JSON.stringify(body), { status });
      }
    }
    return new Response("not found", { status: 404 });
  };
  try {
    return await fn(seen);
  } finally {
    globalThis.fetch = real;
  }
}

test("Twitch: reads followers, subs and Bits, and says when a permission is missing", async () => {
  const s = settingsWith(["twitch"], { twitch: { clientId: "cid", oauthToken: "oauth:tok", rerunChannel: "MyReruns" } });
  await withFetch([
    ["/users?login=myreruns", { body: { data: [{ id: "42" }] } }],
    ["/channels/followers?broadcaster_id=42", { body: { total: 31, data: [] } }],
    ["/subscriptions?broadcaster_id=42", { body: { total: 7, points: 9, data: [] } }],
    ["/bits/leaderboard", { status: 401, body: { message: "Missing scope: bits:read" } }],
  ], async (seen) => {
    const r = await twitchEarnings(s);
    assert.equal(r.counts.followers, 31);
    const line = (l) => r.lines.find((x) => x.label === l);
    assert.equal(line("Subscriptions").value, "7 subs, 9 sub points");
    assert.equal(line("Bits cheered this month").status, "needs-permission");
    assert.match(line("Bits cheered this month").note, /bits:read/);
    assert.equal(line("Ad revenue and payouts").status, "not-offered");
    assert.equal(seen[0].init.headers.Authorization, "Bearer tok");
  });
  const off = await twitchEarnings(settingsWith(["twitch"]));
  assert.ok(off.lines.slice(0, 2).every((l) => l.status === "not-connected"));
});

test("YouTube: sums Super Chats per currency and reports revenue as not readable with this sign-in", async () => {
  await withFetch([
    ["oauth2.googleapis.com/token", { body: { access_token: "at" } }],
    ["/channels?part=snippet,statistics&mine=true", { body: { items: [{ snippet: { title: "Night Owl" }, statistics: { subscriberCount: "640" } }] } }],
    ["/superChatEvents", (url) => url.includes("pageToken")
      ? { body: { items: [{ snippet: { currency: "usd", amountMicros: "1500000" } }] } }
      : { body: { nextPageToken: "p2", items: [{ snippet: { currency: "USD", amountMicros: "5000000" } }, { snippet: { currency: "EUR", amountMicros: "2000000" } }] } }],
  ], async () => {
    const r = await youtubeEarnings({ clientId: "c", clientSecret: "s", refreshToken: "r" });
    assert.equal(r.account, "Night Owl");
    assert.equal(r.counts.subscribers, 640);
    assert.equal(r.lines[0].value, "USD 6.50, EUR 2.00 from 3");
    assert.equal(r.lines.find((l) => l.label === "Ad and Premium revenue").status, "needs-permission");
  });
  const off = await youtubeEarnings(null);
  assert.equal(off.lines[0].status, "not-connected");
});

test("Kick: says plainly that its API has no earnings data", () => {
  const r = kickEarnings();
  assert.ok(r.lines.length > 0);
  assert.ok(r.lines.every((l) => l.status === "not-offered" && l.value === null && l.note.length > 20));
});

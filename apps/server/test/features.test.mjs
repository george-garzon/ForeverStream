// Feature switches: reading FEATURE_<NAME>, FEATURES_OFF and FEATURES_ON, and what a switched-off feature stops.
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { FEATURES, readFeatures, setFeatures, isOn, offMessage } from "../dist/features.js";
import { OnAir } from "../dist/onair.js";
import { Community } from "../dist/community.js";

test("defaults: finished features are on, the chat bot, live relay and auto clips are off", () => {
  const f = readFeatures({});
  assert.equal(f.CHAT_BOT, false);
  assert.equal(f.LIVE_RELAY, false);
  assert.equal(f.AUTO_CLIPS, false);
  for (const key of ["LIBRARY_LINKS", "SOURCES", "SCHEDULE", "OVERLAYS", "LIVE_ALERTS", "TITLE_UPDATES", "TWITCH_LOGIN", "UPLOADS", "ANALYTICS", "MONETIZATION", "TEAM", "CHANNELS"]) {
    assert.equal(f[key], true, key);
  }
  assert.deepEqual(Object.keys(f).sort(), Object.keys(FEATURES).sort());
});

test("FEATURE_<NAME> takes true/false, on/off, yes/no and 1/0, and wins over the lists", () => {
  const warnings = [];
  const f = readFeatures({
    FEATURE_CHAT_BOT: "true", FEATURE_ANALYTICS: "off", FEATURE_TEAM: " NO ", FEATURE_LIVE_RELAY: "1", FEATURE_UPLOADS: "maybe",
    FEATURES_OFF: "chat-bot, sources", FEATURES_ON: "auto_clips,NOPE", FEATURE_OVERLAYS: "",
  }, (m) => warnings.push(m));
  assert.equal(f.CHAT_BOT, true, "FEATURE_CHAT_BOT beats FEATURES_OFF");
  assert.equal(f.ANALYTICS, false);
  assert.equal(f.TEAM, false);
  assert.equal(f.LIVE_RELAY, true);
  assert.equal(f.UPLOADS, true, "a value it can't read keeps the default");
  assert.equal(f.SOURCES, false);
  assert.equal(f.AUTO_CLIPS, true);
  assert.equal(f.OVERLAYS, true, "an empty value keeps the default");
  assert.ok(warnings.some((w) => w.includes("NOPE")));
  assert.ok(warnings.some((w) => w.includes("FEATURE_UPLOADS")));
  assert.equal(readFeatures({ FEATURES_ON: "SCHEDULE", FEATURES_OFF: "SCHEDULE" }).SCHEDULE, false, "a name in both lists is off");
});

test("the API's message names the variable that turns a feature on", () => {
  assert.match(offMessage("CHAT_BOT"), /FEATURE_CHAT_BOT=true/);
});

function onAirWith(settings) {
  const root = mkdtempSync(path.join(tmpdir(), "fs-feat-"));
  mkdirSync(path.join(root, "media"), { recursive: true });
  const blocks = [];
  const streamer = { on() {}, isLive: false, state: "on-air", goLive: async () => blocks.push("live") };
  const onair = new OnAir({ ytdlp: "yt-dlp" }, path.join(root, "data"), path.join(root, "media"), {}, { setBlock: (b) => blocks.push(b) }, streamer, { settings: { ingest: { port: 9000 } }, live: { bytes: 100 } }, () => ({}), "t");
  onair.update(settings);
  return { onair, blocks, streamer };
}

test("switched off, the live relay, schedule and overlays don't run even when ticked", async () => {
  const everyDay = [0, 1, 2, 3, 4, 5, 6];
  const ticked = {
    live: { enabled: true, source: "obs" },
    schedule: { enabled: true, blocks: [{ name: "All day", days: everyDay, start: "00:00", end: "23:59", folder: "" }] },
    overlays: { nowPlaying: { enabled: true, text: "{title}" } },
  };
  const now = { item: { id: "x", title: "T", originalDate: null }, isStinger: false, isLive: false };
  try {
    setFeatures({ LIVE_RELAY: false, SCHEDULE: false, OVERLAYS: false });
    const off = onAirWith(ticked);
    assert.equal(off.onair.block, null, "no schedule block");
    assert.equal(off.onair.overlay(now, { w: 1280, h: 720 }), null, "no overlay");
    await off.onair.checkLive();
    assert.ok(!off.blocks.includes("live"), "the live relay never starts");
    off.onair.stop();

    setFeatures({ LIVE_RELAY: true, SCHEDULE: true, OVERLAYS: true });
    const on = onAirWith(ticked);
    assert.ok(on.onair.block, "the schedule block is on");
    assert.ok(on.onair.overlay(now, { w: 1280, h: 720 }), "the overlay is drawn once it's on");
    await on.onair.checkLive();
    assert.ok(on.blocks.includes("live"), "and the live relay starts");
    on.onair.stop();
  } finally {
    setFeatures(readFeatures({}));
  }
});

test("with the chat bot switched off, ForeverStream doesn't join Twitch chat", () => {
  const settings = { twitch: { enabled: true, rerunChannel: "reruns", oauthToken: "tok", clientId: "", mainChannel: "" } };
  const streamer = { on() {} };
  try {
    setFeatures({ CHAT_BOT: false });
    const c = new Community(() => settings, streamer, {}, {}, "t");
    c.configure();
    assert.equal(c.chat, null);
    c.close();
  } finally {
    setFeatures(readFeatures({}));
  }
  assert.equal(isOn("CHAT_BOT"), false);
});

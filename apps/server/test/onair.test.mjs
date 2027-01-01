// On air: schedule blocks, countdown times, overlays and the live relay (with real ffmpeg for the last two).
import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync, spawn, spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { activeBlock, cleanOnAir, formatCountdown, nextLive, parseLiveTime, filterQuote, OnAir } from "../dist/onair.js";
import { Library } from "../dist/library.js";
import { Playlist } from "../dist/playlist.js";
import { Streamer } from "../dist/streamer.js";
import { VodManager } from "../dist/vod/vod.js";
import { setFeatures } from "../dist/features.js";

// The live relay is switched off by default (FEATURE_LIVE_RELAY). These tests are about how it works once it is on.
setFeatures({ LIVE_RELAY: true, SCHEDULE: true, OVERLAYS: true });

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const hasFfmpeg = spawnSync("ffmpeg", ["-version"]).status === 0;
const port = () => 20000 + Math.floor(Math.random() * 20000);

test("countdown times: weekly and one-off", () => {
  const mon = new Date(2027, 0, 4, 18, 0); // a Monday, 18:00
  assert.equal(new Date(parseLiveTime("Mon 19:00", mon)).getHours(), 19);
  assert.equal(new Date(parseLiveTime("Mon 19:00", mon)).getDate(), 4, "later today");
  assert.equal(new Date(parseLiveTime("Mon 17:00", mon)).getDate(), 11, "already passed today: next week");
  assert.equal(new Date(parseLiveTime("thursday 9:30", mon)).getDate(), 7);
  assert.equal(parseLiveTime("2027-01-05 19:00", mon), new Date(2027, 0, 5, 19, 0).getTime());
  assert.equal(parseLiveTime("someday", mon), null);
  assert.equal(nextLive(["Fri 10:00", "Tue 08:00", "2026-01-01 10:00"], mon), new Date(2027, 0, 5, 8, 0).getTime());
  assert.equal(formatCountdown(3 * 60_000 + 5000), "3:05");
  assert.equal(formatCountdown(2 * 3600_000 + 7 * 60_000), "2h 07m");
  assert.equal(formatCountdown(50 * 3600_000), "2d 2h");
});

test("schedule blocks, including one that runs past midnight", () => {
  const blocks = cleanOnAir({ schedule: { blocks: [
    { id: "eve", name: "Evening", days: [1, 2, 3, 4, 5], start: "18:00", end: "23:00", folder: "highlights" },
    { id: "night", name: "Night", days: [5], start: "23:00", end: "06:00", folder: "full" },
  ] } }).schedule.blocks;
  const at = (d, h, m = 0) => new Date(2027, 0, d, h, m); // Jan 4 2027 is a Monday
  assert.equal(activeBlock(blocks, at(4, 19))?.id, "eve");
  assert.equal(activeBlock(blocks, at(4, 23)), null, "ends at 23:00");
  assert.equal(activeBlock(blocks, at(3, 19)), null, "not on Sunday");
  assert.equal(activeBlock(blocks, at(8, 23, 30))?.id, "night", "Friday night");
  assert.equal(activeBlock(blocks, at(9, 5))?.id, "night", "into Saturday morning");
  assert.equal(activeBlock(blocks, at(9, 7)), null);
});

test("settings are checked", () => {
  assert.throws(() => cleanOnAir({ schedule: { blocks: [{ folder: "../other-channel" }] } }), /inside the channel/);
  assert.throws(() => cleanOnAir({ live: { source: "link", link: "file:///etc/passwd" } }), /https/);
  assert.throws(() => cleanOnAir({ overlays: { countdown: { times: ["soon"] } } }), /isn't a time/);
  assert.throws(() => cleanOnAir({ overlays: { image: { file: "evil.sh" } } }), /PNG, JPG or WebP/);
  const s = cleanOnAir({ live: { checkSec: 1, enabled: "yes" }, overlays: { image: { file: "../../secret.png", widthPct: 500 }, nowPlaying: { corner: "middle" } } });
  assert.equal(s.live.checkSec, 20);
  assert.equal(s.live.enabled, false);
  assert.equal(s.overlays.image.file, "secret.png", "only a file name, never a path");
  assert.equal(s.overlays.image.widthPct, 60);
  assert.equal(s.overlays.nowPlaying.corner, "bottom-left");
  assert.equal(filterQuote("/a/it's:x"), "'/a/it'\\''s\\:x'");
});

test("a schedule block limits the rotation to its folder, and the whole library comes back after", () => {
  const root = mkdtempSync(path.join(tmpdir(), "fs-onair-"));
  const env = { dataDir: root, mediaDir: root };
  const library = new Library(env, "t");
  const mk = (id, p) => ({ id, title: id, source: { type: "file", path: p }, durationSec: 60, addedAt: "2024-01-01T00:00:00Z", originalDate: `2024-01-0${id.length}T00:00:00Z`, enabled: true, plays: 0, lastPlayedAt: null, error: null });
  library.items = [mk("a", "highlights/a.mp4"), mk("bb", "full/b.mp4"), mk("ccc", "highlights/sub/c.mp4"), mk("dddd", "d.mp4")];
  const playlist = new Playlist(library, root, () => "sequential", () => 0);
  playlist.setBlock({ key: "hl", filter: (i) => i.source.path.startsWith("highlights/"), order: null });
  const seen = new Set(Array.from({ length: 6 }, () => playlist.next().id));
  assert.deepEqual([...seen].sort(), ["a", "ccc"]);
  playlist.setBlock({ key: "none", filter: () => false, order: null });
  assert.equal(playlist.next().id, "a", "a block with no videos falls back to the whole library");
  playlist.setBlock(null);
  const all = new Set(Array.from({ length: 8 }, () => playlist.next().id));
  assert.equal(all.size, 4);
  // The manual queue still comes first during a block.
  playlist.setBlock({ key: "hl", filter: (i) => i.source.path.startsWith("highlights/"), order: null });
  playlist.enqueue("dddd");
  assert.equal(playlist.next().id, "dddd");
});

function makeVideo(file, seconds, src = "testsrc") {
  execFileSync("ffmpeg", ["-hide_banner", "-loglevel", "error", "-f", "lavfi", "-i", `${src}=size=640x360:rate=30`, "-f", "lavfi", "-i", "sine",
    "-t", String(seconds), "-c:v", "libx264", "-preset", "ultrafast", "-g", "30", "-c:a", "aac", file]);
}

test("overlays render with ffmpeg, titles with odd characters included", { skip: !hasFfmpeg }, () => {
  const root = mkdtempSync(path.join(tmpdir(), "fs-ov-"));
  mkdirSync(path.join(root, "media", "overlays"), { recursive: true });
  makeVideo(path.join(root, "media", "in.mp4"), 3);
  execFileSync("ffmpeg", ["-hide_banner", "-loglevel", "error", "-f", "lavfi", "-i", "color=red:size=400x200", "-frames:v", "1", path.join(root, "media", "overlays", "ad.png")]);
  const settings = { output: { quality: "720p30", videoBitrateKbps: 1500, audioBitrateKbps: 128, preset: "ultrafast" } };
  const streamer = new Streamer({ ffmpeg: "ffmpeg", ffprobe: "ffprobe" }, {}, {}, () => settings, "t");
  const onair = new OnAir({ ytdlp: "yt-dlp" }, path.join(root, "data"), path.join(root, "media"), {}, { setBlock() {} }, streamer, null, () => ({}), "t");
  onair.update({ overlays: {
    nowPlaying: { enabled: true, text: "Now: {title}" },
    countdown: { enabled: true, times: ["Mon 19:00", "Tue 19:00", "Wed 19:00", "Thu 19:00", "Fri 19:00", "Sat 19:00", "Sun 19:00"], withinHours: 200 },
    image: { enabled: true, file: "ad.png", corner: "bottom-right", everyMin: 1, forSec: 3 },
  } });
  assert.deepEqual(onair.images(), ["ad.png"]);
  const overlay = onair.overlay({ item: { id: "x", title: "It's 100% done: [ok] {x} \\ bye", originalDate: null }, isStinger: false, isLive: false }, { w: 1280, h: 720 });
  assert.ok(overlay);
  const args = streamer.producerArgs(path.join(root, "media", "in.mp4"), { audio: true, seek: 0, offset: 0, realtime: false, overlay, live: false });
  const out = path.join(root, "out.ts");
  args[args.length - 1] = out;
  const r = spawnSync("ffmpeg", args, { encoding: "utf8", timeout: 60_000 });
  assert.equal(r.status, 0, r.stderr);
  const dur = Number(execFileSync("ffprobe", ["-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", out]).toString());
  assert.ok(dur > 2.5 && dur < 4, `the looped image doesn't make the video longer (${dur}s)`);
  // In "send files as they are" mode, overlays are skipped (they need a re-encode).
  settings.output.quality = "copy";
  const copyArgs = streamer.producerArgs("in.mp4", { audio: true, seek: 0, offset: 0, realtime: true, overlay, live: false });
  assert.ok(!copyArgs.includes("-filter_complex"));
});

test("live relay: switches to the OBS stream and back to the loop where it left off", { skip: !hasFfmpeg, timeout: 120_000 }, async () => {
  const root = mkdtempSync(path.join(tmpdir(), "fs-live-"));
  const dataDir = path.join(root, "data");
  const mediaDir = path.join(root, "media");
  mkdirSync(dataDir, { recursive: true });
  mkdirSync(mediaDir, { recursive: true });
  makeVideo(path.join(mediaDir, "one.mp4"), 40);
  makeVideo(path.join(mediaDir, "two.mp4"), 40, "smptebars");
  const env = { dataDir, mediaDir, ffmpeg: "ffmpeg", ffprobe: "ffprobe", ytdlp: "yt-dlp" };
  const out = path.join(root, "out.flv");
  const settings = {
    output: { quality: "copy", videoBitrateKbps: 1500, audioBitrateKbps: 128, preset: "ultrafast", restartAfterHours: 47, restartGapSec: 0 },
    destinations: [{ id: "f", name: "file", platform: "custom", url: out, key: "", enabled: true }],
    playback: { order: "sequential", stingerId: null, repeatGap: 0 },
    twitch: { enabled: false }, channelName: "T",
  };
  const library = new Library(env, "t");
  await library.scan();
  const playlist = new Playlist(library, dataDir, () => "sequential", () => 0);
  const streamer = new Streamer(env, library, playlist, () => settings, "t");
  const vod = new VodManager(env, dataDir, mediaDir, "t", library, () => settings);
  const onair = new OnAir(env, dataDir, mediaDir, library, playlist, streamer, vod, () => settings, "t");
  const srt = port();
  vod.update({ enabled: true, inbox: false, library: false, minDurationSec: 1, ingest: { port: srt } });
  onair.liveFeedPort = port();
  onair.update({ live: { enabled: true, source: "obs", title: "LIVE test" } });
  onair.start();
  vod.start();
  const events = [];
  streamer.on("live", (on) => events.push(on));
  try {
    await streamer.start();
    await sleep(4000);
    const before = streamer.now.item;
    assert.ok(!streamer.isLive && before.id !== "live");
    // OBS goes live for a while.
    const pass = encodeURIComponent(vod.settings.ingest.passphrase);
    const obs = spawn("ffmpeg", ["-hide_banner", "-loglevel", "error", "-re", "-f", "lavfi", "-i", "testsrc2=size=640x360:rate=30", "-f", "lavfi", "-i", "sine=frequency=880",
      "-t", "25", "-c:v", "libx264", "-preset", "ultrafast", "-g", "30", "-c:a", "aac", "-f", "mpegts", `srt://127.0.0.1:${srt}?passphrase=${pass}&pbkeylen=32`]);
    const end = Date.now() + 25_000;
    while (!streamer.isLive && Date.now() < end) await sleep(250);
    assert.ok(streamer.isLive, "switched to the live stream");
    assert.equal(streamer.now.item.title, "LIVE test");
    await sleep(3000);
    assert.ok(streamer.isLive, "still live a few seconds in");
    await new Promise((r) => obs.on("exit", r));
    const end2 = Date.now() + 30_000;
    while (streamer.isLive && Date.now() < end2) await sleep(250);
    assert.ok(!streamer.isLive, "back to the loop after the live stream ends");
    await sleep(1500);
    assert.equal(streamer.now.item.id, before.id, "the same video picks up again");
    assert.ok(streamer.now.seekSec >= 0);
    assert.equal(streamer.state, "on-air");
    assert.deepEqual(events, [true, false]);
  } finally {
    streamer.stop();
    vod.shutdown();
    onair.stop();
  }
  assert.ok(statSync(out).size > 50_000, "the output kept going the whole time");
});

test("live relay from a channel link: yt-dlp finds the stream, and going offline ends it", { skip: !hasFfmpeg, timeout: 90_000 }, async () => {
  const { writeFileSync, chmodSync, existsSync, unlinkSync, createReadStream } = await import("node:fs");
  const http = await import("node:http");
  const root = mkdtempSync(path.join(tmpdir(), "fs-link-"));
  const dataDir = path.join(root, "data");
  const mediaDir = path.join(root, "media");
  mkdirSync(dataDir, { recursive: true });
  mkdirSync(mediaDir, { recursive: true });
  makeVideo(path.join(mediaDir, "one.mp4"), 30);
  const liveFile = path.join(root, "live.ts");
  execFileSync("ffmpeg", ["-hide_banner", "-loglevel", "error", "-f", "lavfi", "-i", "testsrc2=size=640x360:rate=30", "-f", "lavfi", "-i", "sine",
    "-t", "60", "-c:v", "libx264", "-preset", "ultrafast", "-g", "30", "-c:a", "aac", "-f", "mpegts", liveFile]);
  const server = http.createServer((req, res) => createReadStream(liveFile).pipe(res));
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  const onFlag = path.join(root, "is-live");
  const ytdlp = path.join(root, "yt-dlp");
  writeFileSync(ytdlp, `#!/bin/sh\nprintf '%s\\n' "$@" > "${ytdlp}.args"\n[ -f "${onFlag}" ] || { echo "ERROR: The channel is not currently live" >&2; exit 1; }\necho "http://127.0.0.1:${server.address().port}/live.ts"\n`);
  chmodSync(ytdlp, 0o755);
  const env = { dataDir, mediaDir, ffmpeg: "ffmpeg", ffprobe: "ffprobe", ytdlp };
  const settings = {
    output: { quality: "copy", videoBitrateKbps: 1500, audioBitrateKbps: 128, preset: "ultrafast", restartAfterHours: 47, restartGapSec: 0 },
    destinations: [{ id: "f", name: "file", platform: "custom", url: path.join(root, "out.flv"), key: "", enabled: true }],
    playback: { order: "sequential", stingerId: null, repeatGap: 0 }, twitch: { enabled: false }, channelName: "T",
  };
  const library = new Library(env, "t");
  await library.scan();
  const playlist = new Playlist(library, dataDir, () => "sequential", () => 0);
  const streamer = new Streamer(env, library, playlist, () => settings, "t");
  const onair = new OnAir(env, dataDir, mediaDir, library, playlist, streamer, null, () => settings, "t");
  onair.update({ live: { enabled: true, source: "link", link: "https://www.twitch.tv/me", checkSec: 900, title: "Live from Twitch" } });
  try {
    await streamer.start();
    await sleep(2000);
    await onair.checkLive();
    assert.ok(!streamer.isLive, "offline: keeps playing the loop");
    writeFileSync(onFlag, "");
    await onair.checkLive();
    assert.ok(streamer.isLive, "live: switched");
    const args = readArgs(ytdlp);
    assert.equal(args[args.indexOf("--match-filters") + 1], "is_live", "ordinary videos are not treated as live");
    assert.equal(args.at(-2), "--");
    assert.equal(args.at(-1), "https://www.twitch.tv/me");
    await sleep(4000);
    assert.ok(streamer.isLive);
    unlinkSync(onFlag);
    await onair.checkLive();
    assert.ok(!streamer.isLive, "offline again: back to the loop");
    await sleep(1000);
    assert.equal(streamer.now.item.title, "one");
  } finally {
    streamer.stop();
    onair.stop();
    server.close();
  }
  function readArgs(f) {
    return execFileSync("cat", [f + ".args"]).toString().trim().split("\n");
  }
  void existsSync;
});

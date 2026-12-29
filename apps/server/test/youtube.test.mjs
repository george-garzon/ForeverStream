// Streaming from YouTube without downloading. yt-dlp and YouTube's file servers are replaced by small local fakes.
import { test } from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import { execFileSync } from "node:child_process";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { explainYouTube, listUrl, YouTube, youtubeId } from "../dist/youtube.js";
import { Library } from "../dist/library.js";
import { Playlist } from "../dist/playlist.js";
import { SourceSync } from "../dist/sources.js";
import { Streamer } from "../dist/streamer.js";

const hasFfmpeg = (() => { try { execFileSync("ffmpeg", ["-version"]); return true; } catch { return false; } })();
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const until = async (what, fn, ms = 25_000) => {
  for (const end = Date.now() + ms; Date.now() < end; await sleep(50)) if (fn()) return;
  assert.fail(`timed out waiting for: ${what}`);
};
const PROFILE = { height: 1080, copy: false };
const ID = "aaaaaaaaaaa";

/** A fake yt-dlp that prints answer.json, or fails with error.txt when that exists, and counts its runs. */
function setup() {
  const root = mkdtempSync(path.join(tmpdir(), "fs-yt-"));
  const [dataDir, mediaDir] = ["data", "media"].map((d) => path.join(root, d));
  for (const d of [dataDir, mediaDir]) mkdirSync(d);
  const ytdlp = path.join(root, "yt-dlp");
  writeFileSync(ytdlp, `#!/bin/sh\ncd "${root}"\necho "$@" >> runs\nif [ -f error.txt ]; then cat error.txt >&2; exit 1; fi\ncat answer.json\n`);
  chmodSync(ytdlp, 0o755);
  return {
    dataDir, mediaDir, env: { dataDir, mediaDir, ytdlp, ytdlpElectron: "", ffmpeg: "ffmpeg", ffprobe: "ffprobe" },
    answer: (data) => writeFileSync(path.join(root, "answer.json"), JSON.stringify(data)),
    fail: (line) => (line ? writeFileSync(path.join(root, "error.txt"), line) : rmSync(path.join(root, "error.txt"), { force: true })),
    runs: () => (existsSync(path.join(root, "runs")) ? readFileSync(path.join(root, "runs"), "utf8").trim().split("\n") : []),
  };
}

/** A file server like YouTube's. `on` can refuse a request by returning a status. */
async function fileServer(files, on = () => 0) {
  const seen = [];
  const server = http.createServer((req, res) => {
    const u = new URL(req.url, "http://x");
    const [, from, to] = /bytes=(\d+)-(\d+)/.exec(req.headers.range ?? "") ?? [];
    seen.push({ path: u.pathname, key: u.searchParams.get("key"), from: Number(from), to: Number(to) });
    const no = on(seen.at(-1));
    if (no) return res.writeHead(no).end();
    const file = files[u.pathname];
    const body = file.subarray(Number(from), Number(to) + 1);
    res.writeHead(206, { "Content-Range": `bytes ${from}-${Number(from) + body.length - 1}/${file.length}` }).end(body);
  });
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  return { base: `http://127.0.0.1:${server.address().port}`, seen, close: () => { server.close(); server.closeAllConnections(); } };
}

test("YouTube links: one video, a playlist, or neither", () => {
  for (const u of [`https://www.youtube.com/watch?v=${ID}&t=5`, `https://youtu.be/${ID}?si=x`, `https://m.youtube.com/live/${ID}`, `https://www.youtube.com/shorts/${ID}`]) {
    assert.equal(youtubeId(u), ID, u);
  }
  for (const u of ["https://www.youtube.com/watch?v=short", "https://notyoutube.com/watch?v=aaaaaaaaaaa", "https://www.youtube.com/@someone", "javascript:1", "x"]) assert.equal(youtubeId(u), null, u);
  assert.equal(listUrl("https://www.youtube.com/watch?v=aaaaaaaaaaa&list=PL1"), "https://www.youtube.com/playlist?list=PL1");
  assert.equal(listUrl("https://www.youtube.com/@someone"), "https://www.youtube.com/@someone/videos");
  assert.equal(listUrl("https://www.youtube.com/@someone/streams"), "https://www.youtube.com/@someone/streams");
  for (const u of [`https://youtu.be/${ID}`, "https://youtu.be/abc", "https://www.youtube.com/watch?v=abc", "https://www.twitch.tv/x/videos", "https://www.youtube.com/"]) assert.equal(listUrl(u), null, u);
});

test("YouTube errors: a missing video is told apart from being refused", () => {
  const kind = (s) => explainYouTube(`ERROR: [youtube] x: ${s}`).kind;
  assert.equal(kind("Private video. Sign in if you've been granted access"), "gone");
  assert.equal(kind("Video unavailable. This video has been removed by the uploader"), "gone");
  assert.equal(kind("Video unavailable. This content isn't available, try again later."), "down");
  assert.equal(kind("Sign in to confirm you're not a bot"), "down");
  assert.equal(kind("Unable to download API page: getaddrinfo ENOTFOUND"), "down");
  assert.equal(kind("Requested format is not available"), "later");
});

test("relay: pieces add up to the file, seeking works, and expired addresses are renewed mid-read", async () => {
  const t = setup();
  const file = Buffer.alloc(20 << 20);
  for (let i = 0; i < file.length; i += 4) file.writeUInt32LE(i, i);
  const srv = await fileServer({ "/v": file }, ({ key, from }) => (key === "old" && from > 5e6 ? 403 : 0));
  const answer = (key, expire) => t.answer({ title: "T", duration: 60, format_id: "1", url: `${srv.base}/v?key=${key}&expire=${expire}`, http_headers: {} });
  const yt = new YouTube(t.env);
  try {
    answer("old", Math.floor(Date.now() / 1000) + 3600);
    const o = await yt.open(ID, PROFILE);
    assert.equal(o.audio, null);
    await yt.open(ID, PROFILE);
    assert.equal(t.runs().length, 1, "looked up once while the address is good");
    answer("new", Math.floor(Date.now() / 1000) + 3600);
    const all = await fetch(o.video, { headers: { Range: "bytes=0-" } });
    assert.equal(all.status, 206);
    assert.ok(Buffer.from(await all.arrayBuffer()).equals(file));
    assert.equal(t.runs().length, 2, "renewed once");
    assert.ok(srv.seen.every((r) => r.to - r.from < 8 << 20), "never asks for more than one piece");
    const part = await fetch(o.video, { headers: { Range: "bytes=1000-1999" } });
    assert.equal(part.headers.get("content-range"), `bytes 1000-1999/${file.length}`);
    assert.ok(Buffer.from(await part.arrayBuffer()).equals(file.subarray(1000, 2000)));
    assert.equal((await fetch(o.video, { headers: { Range: `bytes=${file.length}-` } })).status, 416);
    o.close();
    assert.equal((await fetch(o.video)).status, 404, "closed videos can't be read");
  } finally {
    yt.close();
    srv.close();
  }
});

test("looking the next video up early asks YouTube once, and doesn't pester it after a refusal", async () => {
  const t = setup();
  const yt = new YouTube(t.env);
  try {
    t.fail("ERROR: [youtube] x: Sign in to confirm you're not a bot");
    for (let i = 0; i < 3; i++) { yt.prepare(ID, PROFILE); await sleep(150); }
    assert.equal(t.runs().length, 1);
    t.fail(null);
    t.answer({ title: "T", duration: 60, url: "http://127.0.0.1:1/v", format_id: "1" });
    await yt.open(ID, PROFILE);
    assert.equal(t.runs().length, 2, "playing it asks right away");
    for (let i = 0; i < 3; i++) { yt.prepare(ID, PROFILE); await sleep(50); }
    assert.equal(t.runs().length, 2);
  } finally {
    yt.close();
  }
});

test("a streaming source mirrors its playlist and never brings back what was removed by hand", async () => {
  const t = setup();
  const library = new Library(t.env, "t");
  const sync = new SourceSync(t.dataDir, library, "t");
  const page = (...ids) => t.answer({ entries: ids.map((id) => ({ id, title: `Video ${id[0]}`, duration: 100, timestamp: 1.7e9 })) });
  const names = () => library.items.map((i) => i.title.at(-1)).join("");
  const run = async () => { sync.runNow("s"); await sync.idle(); return sync.sources[0]; };
  const [a, b, c, d] = ["a", "b", "c", "d"].map((x) => x.repeat(11));
  let changes = 0;
  library.onScanChange = () => changes++;
  const src = { id: "s", name: "PL", kind: "playlist", enabled: true, stream: true, url: "https://www.youtube.com/playlist?list=PL1", maxItems: 3000 };
  assert.throws(() => sync.replace([{ ...src, url: "https://www.twitch.tv/x/videos" }]), /only YouTube/);
  sync.replace([src]);
  assert.equal(sync.sources[0].maxItems, 3000);
  t.answer({ entries: [a, b, c].map((id) => ({ id, title: `Video ${id[0]}`, duration: 100 })).concat([{ id: d, title: "[Private video]", duration: null }, { id: d, title: "Live", duration: 5, live_status: "is_live" }]) });
  assert.match((await run()).lastResult, /Streaming 3 videos from YouTube \(3 added, 0 removed\)/);
  assert.equal(names(), "abc");
  assert.ok(library.playable().length === 3 && !existsSync(path.join(t.mediaDir, "sync")), "playable with nothing saved");
  library.remove(library.items[1].id);
  library.markError(library.items[0].id, "gone");
  page(a, b, d);
  await run();
  assert.equal(names(), "ad", "c left the playlist and b was removed by hand");
  assert.equal(library.items[0].error, null, "a listed video gets another try");
  t.fail("ERROR: [youtube:tab] PL1: Sign in to confirm you're not a bot");
  assert.equal((await run()).lastOk, false);
  assert.equal(names(), "ad", "trouble reaching YouTube removes nothing");
  t.fail(null);
  t.answer({ entries: [] });
  await run();
  assert.equal(names(), "ad", "an empty answer removes nothing");
  assert.equal(new Library(t.env, "t").items.length, 2, "saved");
  sync.replace([{ ...src, stream: false }]);
  assert.equal(names(), "", "switching to downloads takes the streamed ones out");
  assert.equal(changes, 3);
});

test("thumbnails come from YouTube, fall back to the small one, and are kept", async () => {
  const t = setup();
  const library = new Library(t.env, "t");
  library.syncListed("s", [{ id: ID, title: "Tube", durationSec: 40, date: null }]);
  const asked = [];
  const srv = http.createServer((req, res) => {
    asked.push(req.url);
    if (req.url.includes("hq720")) return res.writeHead(404, { "Content-Type": "image/jpeg" }).end("none");
    res.writeHead(200, { "Content-Type": "image/jpeg" }).end("picture");
  });
  await new Promise((r) => srv.listen(0, "127.0.0.1", r));
  library.youtube.pictures = `http://127.0.0.1:${srv.address().port}`;
  try {
    const file = await library.thumb(library.items[0].id);
    assert.equal(readFileSync(file, "utf8"), "picture");
    assert.equal(await library.thumb(library.items[0].id), file);
    assert.deepEqual(asked, [`/vi/${ID}/hq720.jpg`, `/vi/${ID}/mqdefault.jpg`]);
  } finally {
    srv.close();
    srv.closeAllConnections();
  }
});

/** A streamer whose one destination is a real local RTMP listener. */
async function onAir(t, library, order = "newest") {
  const { spawn } = await import("node:child_process");
  const port = 30000 + Math.floor(Math.random() * 9000);
  const listener = spawn("ffmpeg", ["-v", "error", "-nostdin", "-listen", "1", "-i", `rtmp://127.0.0.1:${port}/app/k`, "-c", "copy", "-f", "null", "-"], { stdio: "ignore" });
  const settings = {
    output: { quality: "720p30", preset: "ultrafast", videoBitrateKbps: 800, audioBitrateKbps: 96, restartAfterHours: 47, restartGapSec: 0 },
    destinations: [{ id: "d", name: "D", platform: "custom", url: `rtmp://127.0.0.1:${port}/app`, key: "k", enabled: true }],
    playback: { stingerId: null },
  };
  const playlist = new Playlist(library, t.dataDir, () => order, () => 0);
  const s = new Streamer(t.env, library, playlist, () => settings, "t");
  const played = [];
  s.on("item", (now) => played.push(now.item.title));
  return { s, played, playlist, stop: () => { s.stop(); library.youtube.close(); listener.kill("SIGKILL"); } };
}
const make = (file, sec, ...what) => execFileSync("ffmpeg", ["-v", "error", "-y", ...what, "-t", String(sec), file]);
const picture = ["-f", "lavfi", "-i", "testsrc=size=640x360:rate=30", "-c:v", "libx264", "-preset", "ultrafast", "-b:v", "3M", "-minrate", "3M", "-maxrate", "3M", "-bufsize", "3M", "-x264-params", "nal-hrd=cbr", "-g", "30", "-movflags", "+faststart"];
const sound = ["-f", "lavfi", "-i", "sine", "-c:a", "aac", "-movflags", "+faststart"];

test("streamer: plays separate picture and sound, resumes after a cut, and moves on at the end", { skip: !hasFfmpeg, timeout: 80_000 }, async () => {
  const t = setup();
  const [v, a] = ["v.mp4", "a.m4a"].map((f) => path.join(t.dataDir, f));
  make(v, 60, ...picture);
  make(a, 60, ...sound);
  const srv = await fileServer({ "/v": readFileSync(v), "/a": readFileSync(a) });
  t.answer({ title: "Tube", duration: 60, requested_formats: ["v", "a"].map((f) => ({ url: `${srv.base}/${f}`, format_id: f })) });
  const library = new Library(t.env, "t");
  const item = await library.addUrl(`https://youtu.be/${ID}`);
  assert.deepEqual([item.title, item.durationSec, item.source.type], ["Tube", 60, "youtube"]);
  const { s, stop } = await onAir(t, library);
  try {
    await s.start();
    await until("on air", () => s.state === "on-air");
    assert.equal(s.now.item.id, item.id);
    // The reader stops part-way through, as if YouTube cut it off.
    const before = s.producer;
    const at = s.positionSec;
    before.kill("SIGKILL");
    await until("carried on", () => s.producer && s.producer !== before);
    assert.ok(s.now.seekSec >= Math.floor(at) && s.now.seekSec < at + 6, `from ${at}, now ${s.now.seekSec}`);
    assert.equal(library.get(item.id).plays, 0, "a cut doesn't count as played");
    assert.equal(library.get(item.id).error, null);
    // Near the end it finishes normally and loops.
    s.stopProducer();
    await s.play(item, 52, false);
    await until("played to the end", () => library.get(item.id).plays === 1);
    await until("looped", () => s.producer && s.now.seekSec === 0);
  } finally {
    stop();
    srv.close();
  }
});

test("streamer: when YouTube refuses, a saved video fills in and then it goes back", { skip: !hasFfmpeg, timeout: 80_000 }, async () => {
  const t = setup();
  const v = path.join(t.dataDir, "v.mp4");
  make(v, 40, "-f", "lavfi", "-i", "sine", ...picture, "-c:a", "aac");
  make(path.join(t.mediaDir, "saved.mp4"), 12, "-f", "lavfi", "-i", "sine", ...picture, "-c:a", "aac");
  const srv = await fileServer({ "/v": readFileSync(v) });
  const library = new Library(t.env, "t");
  await library.scan();
  library.syncListed("s", [{ id: ID, title: "Tube", durationSec: 40, date: "2099-01-01T00:00:00Z" }, { id: "b".repeat(11), title: "Private", durationSec: 40, date: "2098-01-01T00:00:00Z" }]);
  t.fail("ERROR: [youtube] x: Sign in to confirm you're not a bot");
  const { s, playlist, stop } = await onAir(t, library);
  const tube = library.items.find((i) => i.title === "Tube");
  const priv = library.items.find((i) => i.title === "Private");
  try {
    await s.start();
    await until("the saved video", () => s.now?.item.source.type === "file");
    assert.match(s.youtubeProblem, /refusing requests/);
    assert.equal(tube.error, null, "nothing wrong with the video itself");
    assert.equal(s.placeId, tube.id);
    await until("on air", () => s.state === "on-air");
    t.fail(null);
    t.answer({ title: "Tube", duration: 40, url: `${srv.base}/v`, format_id: "1" });
    await until("back to YouTube", () => s.now?.item.id === tube.id);
    assert.equal(s.youtubeProblem, null);
    // A private video is flagged and skipped without holding things up.
    t.fail("ERROR: [youtube] x: Private video");
    library.youtube.forget(ID);
    s.skip();
    assert.equal(s.loading?.title, "Private", "the dashboard can show what's loading");
    await until("past the private one", () => s.now?.item.title === "saved" || s.now?.item.source.type === "file");
    assert.match(priv.error, /private/);
    assert.equal(s.loading, null);
    assert.equal(s.waiting, null);
    // With nothing saved, it keeps its place and tries again.
    for (const i of library.items) if (i.source.type === "file") i.enabled = false;
    t.fail("ERROR: [youtube] x: Sign in to confirm you're not a bot");
    s.stopProducer();
    await s.play(tube, 20, false);
    assert.equal(s.state, "error");
    assert.match(s.lastError, /refusing requests/);
    s.stop();
    assert.deepEqual(playlist.resumePoint, { id: tube.id, positionSec: 20 });
  } finally {
    stop();
    srv.close();
  }
});

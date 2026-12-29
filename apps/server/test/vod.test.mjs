// VOD uploader tests. They run real ffmpeg: OBS is played by a second ffmpeg sending a test pattern over SRT.
import { test } from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { existsSync, mkdtempSync, readdirSync, copyFileSync, mkdirSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { VodManager } from "../dist/vod/vod.js";
import { sign } from "../dist/vod/s3.js";

const env = { ffmpeg: process.env.FFMPEG_PATH || "ffmpeg", ffprobe: process.env.FFPROBE_PATH || "ffprobe" };
const channelSettings = () => ({ channelName: "Test", twitch: { enabled: false } });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const port = () => 20000 + Math.floor(Math.random() * 20000);

function manager() {
  const root = mkdtempSync(path.join(tmpdir(), "fs-vod-"));
  const dataDir = path.join(root, "data");
  const mediaDir = path.join(root, "media");
  mkdirSync(dataDir, { recursive: true });
  mkdirSync(mediaDir, { recursive: true });
  const library = { scans: 0, async scan() { this.scans++; } };
  const vm = new VodManager(env, dataDir, mediaDir, "test", library, channelSettings);
  return { vm, library, mediaDir, dataDir };
}

function run(args) {
  return new Promise((resolve) => {
    const p = spawn(env.ffmpeg, args, { stdio: ["ignore", "ignore", "pipe"] });
    let err = "";
    p.stderr.on("data", (d) => (err += d));
    p.on("exit", (code) => resolve({ code, err }));
  });
}

/** Play OBS: send a few seconds of test video and tone to the SRT address. */
function obs(srtUrl, seconds = 5) {
  return run(["-hide_banner", "-loglevel", "error", "-re", "-f", "lavfi", "-i", `testsrc=size=640x360:rate=30:duration=${seconds}`,
    "-f", "lavfi", "-i", `sine=frequency=440:duration=${seconds}`, "-c:v", "libx264", "-preset", "ultrafast", "-g", "30",
    "-c:a", "aac", "-f", "mpegts", srtUrl]);
}

async function until(fn, ms = 60_000) {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    if (fn()) return;
    await sleep(250);
  }
  throw new Error("timed out");
}

test("records an SRT stream, remuxes it without re-encoding and adds it to the library", async () => {
  const { vm, library, mediaDir } = manager();
  const p = port();
  vm.update({ enabled: true, inbox: false, minDurationSec: 2, ingest: { port: p } });
  vm.start();
  try {
    await sleep(800);
    const pass = encodeURIComponent(vm.settings.ingest.passphrase);
    const sent = await obs(`srt://127.0.0.1:${p}?passphrase=${pass}&pbkeylen=32`);
    assert.equal(sent.code, 0, sent.err);
    await until(() => vm.history[0] && ["done", "failed", "too-short"].includes(vm.history[0].status));
    const r = vm.history[0];
    assert.equal(r.status, "done", JSON.stringify(r.steps));
    assert.equal(r.steps.mp4.status, "done");
    assert.match(r.steps.mp4.detail, /without re-encoding/);
    assert.equal(r.steps.youtube.status, "skipped");
    assert.equal(r.steps.storage.status, "skipped");
    assert.ok(r.durationSec >= 4, `duration ${r.durationSec}`);
    assert.ok(r.file.startsWith(path.join(mediaDir, "vods")), r.file);
    assert.ok(existsSync(r.file));
    assert.equal(library.scans, 1);
    // The .ts recording is gone once the MP4 exists.
    assert.deepEqual(readdirSync(path.join(mediaDir, ".recordings")).filter((f) => f.endsWith(".ts")), []);
    // Viewers see the file name, not the server path.
    assert.equal(vm.publicHistory()[0].file, path.basename(r.file));
  } finally {
    vm.shutdown();
  }
});

test("refuses a stream with the wrong passphrase", async () => {
  const { vm } = manager();
  const p = port();
  vm.update({ enabled: true, inbox: false, ingest: { port: p } });
  vm.start();
  try {
    await sleep(800);
    const sent = await obs(`srt://127.0.0.1:${p}?passphrase=not-the-right-one&pbkeylen=32&connect_timeout=3000`, 2);
    assert.notEqual(sent.code, 0);
    await sleep(1500);
    assert.equal(vm.history.length, 0);
  } finally {
    vm.shutdown();
  }
});

test("relays the stream to RTMP while recording", async () => {
  const { vm } = manager();
  const p = port();
  const rtmpPort = port();
  const out = path.join(mkdtempSync(path.join(tmpdir(), "fs-relay-")), "relay.flv");
  const server = run(["-hide_banner", "-loglevel", "error", "-listen", "1", "-i", `rtmp://127.0.0.1:${rtmpPort}/app/secretkey123`, "-c", "copy", out]);
  vm.update({
    enabled: true, inbox: false, minDurationSec: 2, ingest: { port: p },
    relay: [{ platform: "custom", name: "Local", url: `rtmp://127.0.0.1:${rtmpPort}/app`, key: "secretkey123", enabled: true }],
  });
  vm.start();
  try {
    await sleep(800);
    const sent = await obs(`srt://127.0.0.1:${p}?passphrase=${encodeURIComponent(vm.settings.ingest.passphrase)}&pbkeylen=32`);
    assert.equal(sent.code, 0, sent.err);
    const got = await Promise.race([server, sleep(20_000).then(() => ({ code: -1, err: "relay server timed out" }))]);
    assert.equal(got.code, 0, got.err);
    assert.ok(statSync(out).size > 10_000);
    await until(() => vm.history[0]?.status === "done");
  } finally {
    vm.shutdown();
  }
});

test("picks up a finished file from the inbox and normalizes it", async () => {
  const { vm, mediaDir } = manager();
  vm.update({ enabled: true, inbox: true, normalize: true, minDurationSec: 1, ingest: { port: port() } });
  const tmp = path.join(mkdtempSync(path.join(tmpdir(), "fs-in-")), "clip.mkv");
  const made = await run(["-hide_banner", "-loglevel", "error", "-f", "lavfi", "-i", "testsrc=size=320x240:rate=25:duration=3", "-c:v", "libx264", "-preset", "ultrafast", tmp]);
  assert.equal(made.code, 0, made.err);
  mkdirSync(path.join(mediaDir, "inbox"), { recursive: true });
  copyFileSync(tmp, path.join(mediaDir, "inbox", "My Old Stream.mkv"));
  try {
    await vm.scanInbox(); // first look: remember the size
    assert.equal(vm.history.length, 0);
    await vm.scanInbox(); // size unchanged: take it
    await until(() => ["done", "failed"].includes(vm.history[0]?.status));
    const r = vm.history[0];
    assert.equal(r.status, "done", JSON.stringify(r.steps));
    assert.equal(r.title, "My Old Stream");
    assert.match(r.steps.mp4.detail, /Re-encoded/);
    const probe = await new Promise((resolve) => {
      const pr = spawn(env.ffprobe, ["-v", "error", "-select_streams", "v:0", "-show_entries", "stream=width,height", "-of", "csv=p=0", r.file]);
      let o = "";
      pr.stdout.on("data", (d) => (o += d));
      pr.on("exit", () => resolve(o.trim()));
    });
    assert.equal(probe, "1920,1080");
    assert.ok(!existsSync(path.join(mediaDir, "inbox", "My Old Stream.mkv")));
  } finally {
    vm.shutdown();
  }
});

test("settings: masks secrets, keeps them on save, checks the passphrase and port", () => {
  const { vm } = manager();
  vm.update({ youtube: { clientSecret: "shh", refreshToken: "rt" }, s3: { secretAccessKey: "sk" }, relay: [{ platform: "twitch", url: "rtmp://live.twitch.tv/app", key: "live_123", enabled: true }] });
  const red = vm.redacted();
  assert.equal(red.youtube.clientSecret, "••••••••");
  assert.equal(red.s3.secretAccessKey, "••••••••");
  assert.equal(red.relay[0].key, "••••••••");
  vm.update(red);
  assert.equal(vm.settings.youtube.clientSecret, "shh");
  assert.equal(vm.settings.s3.secretAccessKey, "sk");
  assert.equal(vm.settings.relay[0].key, "live_123");
  assert.equal(vm.settings.youtube.privacy, "private");
  assert.throws(() => vm.update({ ingest: { passphrase: "short" } }), /10 to 79/);
  assert.throws(() => vm.update({ ingest: { port: 80 } }), /1024/);
  vm.update({ youtube: { privacy: "everyone" } });
  assert.equal(vm.settings.youtube.privacy, "private");
  // Errors from ffmpeg have the passphrase and keys taken out.
  const pass = vm.settings.ingest.passphrase;
  const line = vm.redact(`srt://0.0.0.0:9000?mode=listener&passphrase=${pass}&pbkeylen=32: error; rtmp://live.twitch.tv/app/live_123 failed`);
  assert.ok(!line.includes(pass) && !line.includes("live_123"), line);
});

test("S3 signing matches AWS's published SigV4 examples", () => {
  const cfg = { endpoint: "https://s3.amazonaws.com", region: "us-east-1", bucket: "examplebucket", accessKeyId: "AKIAIOSFODNN7EXAMPLE",
    secretAccessKey: "wJalrXUtnFEMI/K7MDENG/bPxRfiCYEXAMPLEKEY", prefix: "", pathStyle: false };
  const empty = "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855";
  const when = new Date("2013-05-24T00:00:00Z");
  const sig = (u) => /Signature=([0-9a-f]+)/.exec(sign(cfg, "GET", new URL(u), empty, when).Authorization)[1];
  // "GET Bucket Lifecycle" and "Get Bucket (List Objects)" from the S3 SigV4 header-auth examples.
  assert.equal(sig("https://examplebucket.s3.amazonaws.com/?lifecycle"), "fea454ca298b7da1c68078a5d1bdbfbbe0d65c699e0f91ac7a200a0136783543");
  assert.equal(sig("https://examplebucket.s3.amazonaws.com/?max-keys=2&prefix=J"), "34b48302e7b5fa45bde8084f4b7868a86f0a534bc59db6670ed5711ef69dc6f7");
});

test("YouTube: token, resumable upload that recovers from a 503, and playlist", async () => {
  const http = await import("node:http");
  const yt = await import("../dist/vod/youtube.js");
  const { writeFileSync } = await import("node:fs");
  const seen = [];
  let failedOnce = false;
  let received = 0;
  const server = http.createServer((req, res) => {
    let body = [];
    req.on("data", (d) => body.push(d));
    req.on("end", () => {
      body = Buffer.concat(body);
      seen.push({ method: req.method, url: req.url, range: req.headers["content-range"], auth: req.headers.authorization, body: body.toString() });
      if (req.url === "/token") {
        const form = new URLSearchParams(body.toString());
        assert.equal(form.get("grant_type"), "refresh_token");
        res.setHeader("Content-Type", "application/json");
        return res.end(JSON.stringify({ access_token: "at-1" }));
      }
      if (req.url === "/upload") {
        res.writeHead(200, { Location: `http://127.0.0.1:${server.address().port}/session` });
        return res.end();
      }
      if (req.url === "/session") {
        const cr = req.headers["content-range"];
        if (cr === "bytes */1000") {
          // Status check after the failure: YouTube kept the first 100 bytes.
          received = 100;
          res.writeHead(308, { Range: "bytes=0-99" });
          return res.end();
        }
        if (!failedOnce) {
          failedOnce = true;
          res.writeHead(503);
          return res.end();
        }
        received += body.length;
        res.setHeader("Content-Type", "application/json");
        return res.end(JSON.stringify({ id: "vid123" }));
      }
      if (req.url === "/playlist") {
        res.setHeader("Content-Type", "application/json");
        return res.end("{}");
      }
      res.writeHead(404);
      res.end();
    });
  });
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  const base = `http://127.0.0.1:${server.address().port}`;
  Object.assign(yt.urls, { token: `${base}/token`, upload: `${base}/upload`, playlist: `${base}/playlist` });
  const file = path.join(mkdtempSync(path.join(tmpdir(), "fs-yt-")), "v.mp4");
  writeFileSync(file, Buffer.alloc(1000, 7));
  try {
    const token = await yt.accessToken({ clientId: "c", clientSecret: "s", refreshToken: "r" });
    assert.equal(token, "at-1");
    const id = await yt.uploadVideo(file, { title: "T", description: "D", privacy: "public-ish", categoryId: "20" }, token);
    assert.equal(id, "vid123");
    const init = seen.find((s) => s.url === "/upload");
    assert.equal(init.auth, "Bearer at-1");
    assert.equal(JSON.parse(init.body).status.privacyStatus, "private", "unknown privacy falls back to private");
    const last = seen.filter((s) => s.url === "/session").at(-1);
    assert.equal(last.range, "bytes 100-999/1000", "resumes after the bytes YouTube kept");
    assert.equal(received, 1000);
    await yt.addToPlaylist("PL1", id, token);
    assert.equal(JSON.parse(seen.at(-1).body).snippet.resourceId.videoId, "vid123");
  } finally {
    server.close();
  }
});

test("S3: uploads a small file with a signed PUT", async () => {
  const http = await import("node:http");
  const s3 = await import("../dist/vod/s3.js");
  const { writeFileSync } = await import("node:fs");
  let got = null;
  const server = http.createServer((req, res) => {
    const chunks = [];
    req.on("data", (d) => chunks.push(d));
    req.on("end", () => {
      got = { method: req.method, url: req.url, headers: req.headers, size: Buffer.concat(chunks).length };
      res.end();
    });
  });
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  const file = path.join(mkdtempSync(path.join(tmpdir(), "fs-s3-")), "v.mp4");
  writeFileSync(file, Buffer.alloc(2048, 1));
  try {
    const cfg = { endpoint: `http://127.0.0.1:${server.address().port}`, region: "auto", bucket: "my-bucket", accessKeyId: "AK", secretAccessKey: "SK", prefix: "", pathStyle: true };
    await s3.uploadFile(cfg, file, "vods/test/2026-01-01 a b.mp4");
    assert.equal(got.method, "PUT");
    assert.equal(got.url, "/my-bucket/vods/test/2026-01-01%20a%20b.mp4");
    assert.equal(got.size, 2048);
    assert.match(got.headers.authorization, /^AWS4-HMAC-SHA256 Credential=AK\/\d{8}\/auto\/s3\/aws4_request, SignedHeaders=host;x-amz-content-sha256;x-amz-date, Signature=[0-9a-f]{64}$/);
  } finally {
    server.close();
  }
});

test("storage: the title and a picture go up before the video", async () => {
  const http = await import("node:http");
  const got = [];
  const srv = http.createServer((req, res) => {
    const chunks = [];
    req.on("data", (d) => chunks.push(d)).on("end", () => {
      got.push({ key: req.url, type: req.headers["content-type"], body: Buffer.concat(chunks) });
      res.end();
    });
  });
  await new Promise((r) => srv.listen(0, "127.0.0.1", r));
  const { vm, mediaDir } = manager();
  mkdirSync(path.join(mediaDir, "inbox"), { recursive: true });
  const made = await run(["-hide_banner", "-loglevel", "error", "-f", "lavfi", "-i", "testsrc=size=320x180:rate=30:duration=5", "-c:v", "libx264", path.join(mediaDir, "inbox", "Boss rush.mp4")]);
  assert.equal(made.code, 0, made.err);
  vm.update({ minDurationSec: 1, library: false, s3: { enabled: true, endpoint: `http://127.0.0.1:${srv.address().port}`, bucket: "b", accessKeyId: "AK", secretAccessKey: "SK", prefix: "customers/owl/" } });
  try {
    await vm.scanInbox();
    await vm.scanInbox();
    await until(() => vm.history[0]?.status === "done");
    const id = vm.history[0].id;
    assert.deepEqual(got.map((g) => g.key.replace(/\d{4}-\d\d-\d\d/, "DAY")), ["json", "jpg", "mp4"].map((e) => `/b/customers/owl/test/DAY-${id}.${e}`));
    assert.deepEqual(got.map((g) => g.type), ["application/json", "image/jpeg", "video/mp4"]);
    assert.deepEqual(JSON.parse(got[0].body), { title: "Boss rush", startedAt: vm.history[0].startedAt, durationSec: 5 });
    assert.equal(got[1].body.subarray(0, 2).toString("hex"), "ffd8");
    assert.deepEqual(readdirSync(path.join(mediaDir, ".recordings")), [`${id}.mp4`]);
  } finally {
    vm.shutdown();
    srv.close();
  }
});

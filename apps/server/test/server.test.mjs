// Run with: npm test -w @foreverstream/server  (builds first, then uses Node's test runner)
import { test } from "node:test";
import assert from "node:assert/strict";
import { appendFileSync, mkdtempSync, mkdirSync, existsSync, readFileSync, renameSync, utimesSync, writeFileSync } from "node:fs";
import { execFileSync, spawn } from "node:child_process";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const dist = path.join(here, "..", "dist");
const load = (file) => import(pathToFileURL(path.join(dist, file)).href);
const { mergeKnown, normalizeDestinations, SettingsStore, DEFAULT_SETTINGS } = await load("config.js");
const { UserStore } = await load("users.js");
const { Streamer } = await load("streamer.js");
const { redactKeys } = await load("link.js");
const { Playlist } = await load("playlist.js");
const { Library } = await load("library.js");
const { docsUrl } = await load("http.js");

const tmp = (name) => mkdtempSync(path.join(tmpdir(), `fs-${name}-`));

test("mergeKnown ignores NaN and wrong types", () => {
  const out = mergeKnown({ a: 1, b: "x", c: { d: true } }, { a: Number.NaN, b: 3, c: { d: "no" }, extra: 1 });
  assert.deepEqual(out, { a: 1, b: "x", c: { d: true } });
});

test("destinations must be streaming addresses", () => {
  assert.throws(() => normalizeDestinations([{ url: "/etc/passwd", platform: "custom" }], []), /rtmp/);
  assert.throws(() => normalizeDestinations([{ url: "file:///tmp/x" }], []), /rtmp/);
  const ok = normalizeDestinations([{ url: "rtmps://ingest.example.com/app", key: "k", platform: "kick" }], []);
  assert.equal(ok[0].platform, "kick");
});

test("settings keep values that go into ffmpeg within known choices", () => {
  const store = new SettingsStore(tmp("settings"));
  const s = store.update({ output: { quality: "4k", preset: "-y", videoBitrateKbps: 0, audioBitrateKbps: 99999, restartAfterHours: 100 }, playback: { order: "random" } });
  assert.equal(s.output.quality, DEFAULT_SETTINGS.output.quality);
  assert.equal(s.output.preset, DEFAULT_SETTINGS.output.preset);
  assert.equal(s.output.videoBitrateKbps, 300);
  assert.equal(s.output.audioBitrateKbps, 320);
  assert.equal(s.output.restartAfterHours, 47.9);
  assert.equal(s.playback.order, "sequential");
});

test("DOCS_URL only links to web addresses", () => {
  assert.equal(docsUrl(" https://example.com/ "), "https://example.com");
  for (const bad of ["", "example.com", "javascript:alert(1)", "https://"]) assert.equal(docsUrl(bad), null);
});

test("dashboard help covers tabs that exist and guides that exist", async () => {
  const { HELP } = await import(path.join(here, "..", "public", "help.js"));
  const html = readFileSync(path.join(here, "..", "public", "index.html"), "utf8");
  for (const [tab, help] of Object.entries(HELP)) {
    assert.ok(html.includes(`data-tab="${tab}"`), `no tab called ${tab}`);
    assert.ok(existsSync(path.join(here, "..", "..", "web", "app", "docs", help.guide, "page.tsx")), `no guide called ${help.guide}`);
  }
});

test("stream keys are hidden in log lines", () => {
  const line = "Failed to connect to rtmp://live.twitch.tv/app/live_123_SECRET";
  assert.equal(redactKeys(line, [{ key: "live_123_SECRET" }]), "Failed to connect to rtmp://live.twitch.tv/app/••••");
});

test("email codes: unknown emails, single use, attempt limit, expiry and rate limit", () => {
  const users = new UserStore(tmp("users"));
  users.add({ email: "a@example.com", role: "owner" });
  users.add({ email: "b@example.com", role: "viewer" });
  assert.equal(users.createCode("nobody@example.com", "1.1.1.1"), null);

  const code = users.createCode("a@example.com", "1.1.1.2");
  assert.match(code, /^\d{6}$/);
  assert.equal(users.verifyCode("a@example.com", "000000" === code ? "111111" : "000000", "ua"), null);
  const ok = users.verifyCode("a@example.com", code, "ua");
  assert.ok(ok?.token);
  assert.equal(users.verifyCode("a@example.com", code, "ua"), null, "a code works once");
  assert.equal(users.userForSession(ok.token).email, "a@example.com");

  // Second request within a minute for the same email is refused.
  assert.throws(() => users.createCode("a@example.com", "1.1.1.3"), /Too many/);

  // Five wrong tries use the code up.
  const realNow = Date.now;
  try {
    Date.now = () => realNow() + 120_000;
    const c2 = users.createCode("b@example.com", "1.1.1.4");
    const wrong = c2 === "999999" ? "888888" : "999999";
    for (let i = 0; i < 5; i++) assert.equal(users.verifyCode("b@example.com", wrong, "ua"), null);
    assert.equal(users.verifyCode("b@example.com", c2, "ua"), null, "locked after five wrong tries");

    // Codes expire after ten minutes.
    Date.now = () => realNow() + 240_000;
    const c3 = users.createCode("b@example.com", "1.1.1.5");
    Date.now = () => realNow() + 240_000 + 11 * 60_000;
    assert.equal(users.verifyCode("b@example.com", c3, "ua"), null, "expired");
  } finally {
    Date.now = realNow;
  }
});

test("turning off a user ends their sessions, and the last owner is protected", () => {
  const users = new UserStore(tmp("users2"));
  const owner = users.add({ email: "o@example.com", role: "owner" });
  const ed = users.add({ email: "e@example.com", role: "editor" });
  const token = users.createSession(ed.id, "ua");
  users.update(ed.id, { disabled: true });
  assert.equal(users.userForSession(token), null);
  assert.throws(() => users.update(owner.id, { role: "viewer" }), /owner/);
  assert.throws(() => users.remove(owner.id), /owner/);
});

test("playlist: rebuilding keeps the place, and smart shuffle never stalls", () => {
  const items = ["a", "b", "c", "d"].map((id, i) => ({ id, title: id, enabled: true, error: null, durationSec: 60, originalDate: new Date(2026, 0, i + 1).toISOString(), addedAt: "", lastPlayedAt: null }));
  const lib = { items, get: (id) => items.find((x) => x.id === id), playable: () => items };
  let order = "sequential";
  const pl = new Playlist(lib, tmp("pl"), () => order, () => 0.95);
  assert.equal(pl.next().id, "a");
  assert.equal(pl.next().id, "b");
  pl.rebuild("b");
  assert.equal(pl.next().id, "c", "rename or toggle doesn't restart the rotation");
  order = "smart-shuffle";
  for (let i = 0; i < 20; i++) assert.ok(pl.next(), "always something to play");
});

test("playlist: new recordings join a shuffled rotation without starting it over", () => {
  const make = (id) => ({ id, title: id, enabled: true, error: null, durationSec: 60, originalDate: null, addedAt: "", lastPlayedAt: null });
  const items = ["a", "b", "c", "d"].map(make);
  const lib = { items, get: (id) => items.find((x) => x.id === id), playable: () => items };
  const pl = new Playlist(lib, tmp("pl2"), () => "shuffle", () => 0);
  const played = [pl.next().id, pl.next().id];
  items.push(make("new"));
  pl.refresh(played[1]);
  for (let i = 0; i < 3; i++) played.push(pl.next().id);
  assert.deepEqual([...played].sort(), ["a", "b", "c", "d", "new"], "everything plays once before the loop");
});

/** A library whose probe is faked, so these tests need no ffmpeg. */
function folderLibrary() {
  const root = tmp("folders");
  const [dataDir, mediaDir, recordings] = ["data", "media", "recordings"].map((d) => path.join(root, d));
  for (const d of [dataDir, mediaDir, recordings]) mkdirSync(d);
  const open = () => {
    const lib = new Library({ dataDir, mediaDir, desktop: true });
    lib.probe = async () => ({ durationSec: 100, date: null, title: null });
    return lib;
  };
  const video = (name, ageHours) => {
    const file = path.join(recordings, name);
    writeFileSync(file, "x");
    const when = Date.now() / 1000 - ageHours * 3600;
    utimesSync(file, when, when);
    return file;
  };
  return { root, recordings, mediaDir, open, video };
}

test("folders: videos play in place, removed ones stay away, and an unplugged drive comes back", async () => {
  const f = folderLibrary();
  const a = f.video("a.mkv", 100);
  f.video("b.mkv", 100);
  let lib = f.open();
  await lib.addFolder(f.recordings);
  await lib.scan({ auto: true });
  assert.equal(lib.items.length, 2);
  const item = lib.items.find((i) => i.title === "a");
  assert.equal(lib.inputFor(item), a);
  await assert.rejects(lib.addFolder(f.recordings), /already/);
  await assert.rejects(lib.addFolder("relative"), /Choose/);

  lib.remove(item.id);
  lib = f.open(); // the choice survives a restart
  await lib.scan({ auto: true });
  assert.equal(lib.items.length, 1, "an automatic scan leaves it out");
  await lib.scan();
  assert.equal(lib.items.length, 2, "asking for a scan brings it back");

  renameSync(f.recordings, f.recordings + "-unplugged");
  await lib.scan({ auto: true });
  assert.equal(lib.playable().length, 0);
  renameSync(f.recordings + "-unplugged", f.recordings);
  await lib.scan({ auto: true });
  assert.equal(lib.playable().length, 2);

  assert.ok(lib.removeFolder(f.recordings));
  assert.equal(lib.items.length, 0);
  assert.ok(existsSync(a), "files are never deleted");
});

test("downloads: go to a folder of their own, stay in the library when moved, and pause without the drive", async () => {
  const f = folderLibrary();
  const drive = path.join(f.root, "drive");
  mkdirSync(drive);
  writeFileSync(path.join(drive, "family.mp4"), "x");
  let lib = f.open();
  await assert.rejects(lib.setDownloads("relative"), /Choose/);
  await assert.rejects(lib.setDownloads(path.join(f.root, "nope")), /can't be opened/);
  await lib.setDownloads(drive);
  const dir = path.join(drive, "ForeverStream", "media");
  assert.equal(lib.downloadDir, dir);
  await lib.setDownloads(dir);
  assert.equal(lib.downloadDir, dir, "choosing it again doesn't nest");
  mkdirSync(path.join(dir, "imports"));
  writeFileSync(path.join(dir, "imports", "new.mp4"), "x");
  await lib.scan();
  assert.deepEqual(lib.items.map((i) => i.title), ["new"], "added at once, and the rest of the drive is left alone");
  assert.equal(lib.placeOf(lib.items[0]), "imports/new.mp4");
  assert.throws(() => lib.removeFolder(dir), /Downloads go to this folder/);

  lib = f.open();
  assert.equal(lib.downloadDir, dir, "the choice survives a restart");
  renameSync(drive, drive + "-unplugged");
  assert.match(await lib.downloadProblem(), /plugged in/);
  await assert.rejects(lib.startImport("https://example.com/v"), /plugged in/);
  assert.ok(!existsSync(drive), "the folder isn't made on the computer's own disk");
  renameSync(drive + "-unplugged", drive);
  assert.equal(await lib.downloadProblem(), null);

  await lib.setDownloads(null);
  assert.equal(lib.downloadDir, f.mediaDir);
  await lib.scan();
  assert.equal(lib.playable().length, 1, "earlier downloads still play");
  assert.equal(lib.placeOf(lib.items[0]), "imports/new.mp4");
  assert.ok(lib.removeFolder(dir));
});

test("folders: a recording in progress waits until it stops growing", async () => {
  const f = folderLibrary();
  // An hour-old modified time with a file that still grows is what Windows shows for an open recording.
  const file = f.video("live.mkv", 1);
  const lib = f.open();
  const realNow = Date.now;
  const start = realNow();
  const at = (sec) => (Date.now = () => start + sec * 1000);
  try {
    await lib.addFolder(f.recordings);
    assert.equal((await lib.scan({ auto: true })).waiting, 1);
    appendFileSync(file, "more");
    at(60);
    assert.equal((await lib.scan({ auto: true })).waiting, 1, "it grew, so the wait starts again");
    at(120);
    assert.equal((await lib.scan({ auto: true })).added, 1);

    // Paused, added, then resumed: the length is read again.
    appendFileSync(file, "even more");
    lib.probe = async () => ({ durationSec: 200, date: null, title: null });
    at(180);
    await lib.scan({ auto: true });
    assert.equal(lib.items[0].durationSec, 100);
    at(240);
    await lib.scan({ auto: true });
    assert.equal(lib.items[0].durationSec, 200);
  } finally {
    Date.now = realNow;
  }
});

test("time asleep doesn't move the place in a video, and waking up reconnects", () => {
  let saved = null;
  const s = new Streamer({}, {}, { savePosition: (id, pos) => (saved = pos), peek: () => null }, () => ({ output: { restartAfterHours: 47 } }));
  const realNow = Date.now;
  const start = realNow();
  const reasons = [];
  s.restart = async (reason) => reasons.push([reason, s.positionSec]);
  Object.assign(s, { wantRunning: true, state: "on-air", timer: {}, lastTick: start, now: { item: { id: "x" }, isStinger: false, startedAt: start, seekSec: 1000 } });
  try {
    Date.now = () => start + 10_000;
    s.tick();
    assert.equal(saved, 1010);
    Date.now = () => start + 5 * 3600_000;
    s.tick();
    assert.match(reasons[0][0], /asleep/);
    assert.ok(reasons[0][1] < 1040, `resumes near 1010s, got ${reasons[0][1]}`);
  } finally {
    Date.now = realNow;
  }
});

// ---------------------------------------------------------------- HTTP: roles, CSRF, channels
const hasFfmpeg = (() => { try { execFileSync("ffmpeg", ["-version"]); return true; } catch { return false; } })();

async function startServer(extraEnv = {}) {
  const root = tmp("http");
  mkdirSync(path.join(root, "media"), { recursive: true });
  const port = 18000 + Math.floor(Math.random() * 2000);
  const child = spawn(process.execPath, [path.join(dist, "index.js")], {
    env: { ...process.env, DATA_DIR: path.join(root, "data"), MEDIA_DIR: path.join(root, "media"), ADMIN_TOKEN: "admintoken", PORT: String(port), HOST: "127.0.0.1", ALLOW_FILE_DESTINATIONS: "1", ...extraEnv },
    stdio: ["ignore", "pipe", "pipe"],
  });
  let out = "";
  child.stdout.on("data", (d) => (out += d));
  child.stderr.on("data", (d) => (out += d));
  for (let i = 0; i < 50 && !out.includes("Dashboard on"); i++) await new Promise((r) => setTimeout(r, 100));
  const base = `http://127.0.0.1:${port}`;
  const call = async (method, p, { token, cookie, body, header = true } = {}) => {
    const headers = {};
    if (token) headers.Authorization = `Bearer ${token}`;
    if (cookie) headers.Cookie = cookie;
    if (cookie && header) headers["X-ForeverStream"] = "1";
    if (body) headers["Content-Type"] = "application/json";
    const res = await fetch(base + p, { method, headers, body: body ? JSON.stringify(body) : undefined });
    return { status: res.status, data: await res.json().catch(() => null), headers: res.headers };
  };
  return { child, call, root, logs: () => out };
}

async function signIn(srv, email) {
  await srv.call("POST", "/api/auth/request", { body: { email } });
  await new Promise((r) => setTimeout(r, 100));
  const code = new RegExp(`Sign-in code for ${email.replace(".", "\\.")}: (\\d{6})`).exec(srv.logs())?.[1];
  const res = await srv.call("POST", "/api/auth/verify", { body: { email, code } });
  return res.headers.get("set-cookie").split(";")[0];
}

test("a switched-off feature is refused by the API, and the dashboard is told which are off", async () => {
  const srv = await startServer({ FEATURES_OFF: "TEAM,SOURCES,UPLOADS,ANALYTICS,MONETIZATION,LIBRARY_LINKS,CHANNELS,SCHEDULE,OVERLAYS,LIVE_ALERTS" });
  try {
    const T = { token: "admintoken" };
    const me = await srv.call("GET", "/api/me", T);
    assert.equal(me.data.features.TEAM, false);
    assert.equal(me.data.features.CHAT_BOT, false, "off by default");
    assert.equal(me.data.features.LIVE_RELAY, false, "off by default");
    assert.equal(me.data.features.TWITCH_LOGIN, true);
    assert.equal((await srv.call("GET", "/api/auth/setup")).data.features.SOURCES, false, "the sign-in page knows too");
    const { data } = await srv.call("GET", "/api/channels", T);
    const ch = `/api/channels/${data.channels[0].id}`;
    const refused = [
      ["GET", "/api/users"], ["POST", "/api/users", { email: "a@example.com", role: "viewer" }],
      ["POST", "/api/channels", { name: "Second" }], ["PATCH", ch, { name: "New" }], ["DELETE", ch],
      ["GET", `${ch}/sources`], ["POST", `${ch}/sources/abc/run`],
      ["GET", `${ch}/vods`], ["PUT", `${ch}/vods/settings`, {}],
      ["GET", `${ch}/analytics`], ["GET", `${ch}/monetization`], ["PUT", `${ch}/monetization/inputs`, {}],
      ["POST", `${ch}/library/url`, { url: "https://example.com/a.mp4" }], ["POST", `${ch}/library/import`, { url: "https://example.com/a" }],
      ["GET", `${ch}/onair`], ["GET", `${ch}/clips`], ["POST", `${ch}/test/discord`],
    ];
    for (const [method, p, body] of refused) {
      const res = await srv.call(method, p, { ...T, body });
      assert.equal(res.status, 403, `${method} ${p}`);
      assert.match(res.data.error, /turned off on this server/, `${method} ${p}`);
    }
    // What is still on works as before.
    assert.equal((await srv.call("GET", `${ch}/library`, T)).status, 200);
    assert.equal((await srv.call("GET", `${ch}/settings`, T)).status, 200);
    assert.equal((await srv.call("GET", `${ch}/status`)).data.vote, null);
  } finally {
    srv.child.kill();
  }
});

test("with only the live relay off, the On air tab works but can't turn the relay on", async () => {
  const srv = await startServer();
  try {
    const T = { token: "admintoken" };
    const { data } = await srv.call("GET", "/api/channels", T);
    const ch = `/api/channels/${data.channels[0].id}`;
    const res = await srv.call("PUT", `${ch}/onair`, { ...T, body: { live: { enabled: true, source: "obs" }, schedule: { enabled: true, blocks: [] } } });
    assert.equal(res.status, 200);
    assert.equal(res.data.settings.live.enabled, false, "the relay stays off");
    assert.equal(res.data.settings.schedule.enabled, true, "the schedule still saves");
    assert.equal((await srv.call("GET", `${ch}/sources`, T)).status, 200, "features that are on by default answer");
  } finally {
    srv.child.kill();
  }
});

test("every route checks roles, cookie requests need the header, and status leaks no secrets", async () => {
  const srv = await startServer();
  try {
    const T = { token: "admintoken" };
    assert.equal((await srv.call("GET", "/api/me")).status, 401);
    assert.equal((await srv.call("GET", "/api/me", { token: "wrong" })).status, 401);
    await srv.call("POST", "/api/users", { ...T, body: { email: "viewer@example.com", role: "viewer" } });
    await srv.call("POST", "/api/users", { ...T, body: { email: "editor@example.com", role: "editor" } });
    const { data } = await srv.call("GET", "/api/channels", T);
    const ch = data.channels[0].id;
    await srv.call("PUT", `/api/channels/${ch}/settings`, { ...T, body: { destinations: [{ name: "T", platform: "twitch", url: "rtmp://live.twitch.tv/app", key: "live_SECRET_KEY" }] } });

    const viewer = await signIn(srv, "viewer@example.com");
    const editor = await signIn(srv, "editor@example.com");
    const V = { cookie: viewer };
    const E = { cookie: editor };
    const cases = [
      ["GET", `/api/channels/${ch}/library`, V, 200],
      ["GET", `/api/channels/${ch}/analytics?range=7d`, V, 200],
      ["GET", `/api/channels/${ch}/onair`, V, 403],
      ["PUT", `/api/channels/${ch}/onair`, V, 403],
      ["GET", `/api/channels/${ch}/onair`, E, 200],
      ["GET", `/api/channels/${ch}/settings`, V, 403],
      ["PUT", `/api/channels/${ch}/settings`, V, 403],
      ["POST", `/api/channels/${ch}/control/skip`, V, 403],
      ["POST", `/api/channels/${ch}/library/scan`, V, 403],
      ["GET", "/api/users", V, 403],
      ["GET", "/api/logs", E, 403],
      ["GET", "/api/users", E, 403],
      ["POST", "/api/channels", E, 403],
      ["DELETE", `/api/channels/${ch}`, E, 403],
      ["POST", `/api/channels/${ch}/test/discord`, E, 403],
      ["GET", `/api/channels/${ch}/settings`, E, 200],
      ["POST", `/api/channels/${ch}/library/scan`, E, 200],
      ["GET", "/api/channels/does-not-exist/library", E, 404],
      ["GET", `/api/channels/${ch}/sources`, V, 403],
      ["POST", `/api/channels/${ch}/library/bulk`, V, 403],
      ["GET", `/api/channels/${ch}/sources`, E, 200],
    ];
    for (const [method, p, who, want] of cases) {
      const res = await srv.call(method, p, { ...who, body: method === "GET" ? undefined : {} });
      assert.equal(res.status, want, `${method} ${p}`);
    }
    // Without the custom header, a cookie can't change anything (cross-site request protection).
    assert.equal((await srv.call("POST", `/api/channels/${ch}/library/scan`, { cookie: editor, header: false, body: {} })).status, 403);
    // Masked secrets and a clean public feed.
    const settings = await srv.call("GET", `/api/channels/${ch}/settings`, E);
    assert.equal(settings.data.destinations[0].key, "••••••••");
    const pub = JSON.stringify((await srv.call("GET", "/api/status")).data);
    assert.ok(!pub.includes("SECRET"));
    assert.ok(!pub.includes("rtmp://"));
    // Folders elsewhere on the machine are for the desktop app only.
    assert.equal((await srv.call("POST", `/api/channels/${ch}/library/folders`, { ...T, body: { path: srv.root } })).status, 404);
    assert.equal((await srv.call("PUT", `/api/channels/${ch}/library/downloads`, { ...T, body: { path: srv.root } })).status, 404);
    // Pictures need a sign-in of any role, by cookie or token.
    const thumb = `/api/channels/${ch}/library/aaaaaaaaaaaa/thumb`;
    assert.equal((await srv.call("GET", thumb)).status, 401);
    for (const who of [T, V, E]) assert.equal((await srv.call("GET", thumb, who)).status, 404);
    // A file path as a destination is refused.
    assert.equal((await srv.call("PUT", `/api/channels/${ch}/settings`, { ...E, body: { destinations: [{ url: "file:///tmp/x.flv" }] } })).status, 400);
  } finally {
    srv.child.kill();
  }
});

test("stream loop: plays, skips and survives two restarts at once", { skip: !hasFfmpeg }, async () => {
  const srv = await startServer();
  try {
    const T = { token: "admintoken" };
    const { data } = await srv.call("GET", "/api/channels", T);
    const ch = data.channels[0];
    const media = path.join(srv.root, "media", ch.slug);
    mkdirSync(media, { recursive: true });
    for (const [name, src] of [["one.mp4", "testsrc"], ["two.mp4", "smptebars"]]) {
      execFileSync("ffmpeg", ["-hide_banner", "-loglevel", "error", "-f", "lavfi", "-i", `${src}=size=320x180:rate=15`, "-f", "lavfi", "-i", "sine", "-t", "6", "-c:v", "libx264", "-preset", "ultrafast", "-c:a", "aac", path.join(media, name)]);
    }
    await srv.call("POST", `/api/channels/${ch.id}/library/scan`, T);
    const out = path.join(srv.root, "out.flv");
    await srv.call("PUT", `/api/channels/${ch.id}/settings`, { ...T, body: { output: { quality: "copy", restartGapSec: 0 }, destinations: [{ name: "file", url: out }] } });
    assert.equal((await srv.call("POST", `/api/channels/${ch.id}/control/start`, T)).status, 200);
    await new Promise((r) => setTimeout(r, 2500));
    await srv.call("POST", `/api/channels/${ch.id}/control/skip`, T);
    await Promise.all([srv.call("POST", `/api/channels/${ch.id}/control/restart`, T), srv.call("POST", `/api/channels/${ch.id}/control/restart`, T)]);
    // On air once the destination has really been receiving for a few seconds.
    let st;
    for (let i = 0; i < 40 && st?.state !== "on-air"; i++) {
      await new Promise((r) => setTimeout(r, 500));
      st = (await srv.call("GET", `/api/channels/${ch.slug}/status`)).data;
    }
    assert.equal(st.state, "on-air");
    assert.equal((srv.logs().match(/Restarting broadcast/g) || []).length, 1, "the second restart is ignored");
    await srv.call("POST", `/api/channels/${ch.id}/control/stop`, T);
    assert.ok(existsSync(out));
  } finally {
    srv.child.kill();
  }
});

test("thumbnails: made once from a video, and none for links or missing files", { skip: !hasFfmpeg }, async () => {
  const dataDir = mkdtempSync(path.join(tmpdir(), "fs-thumb-"));
  execFileSync("ffmpeg", ["-v", "error", "-f", "lavfi", "-i", "color=red:s=320x180:d=2", path.join(dataDir, "a.mp4")]);
  const lib = new Library({ dataDir, mediaDir: dataDir, ffmpeg: "ffmpeg", desktop: true });
  const base = { durationSec: 2, error: null };
  lib.items = [
    { ...base, id: "aaaaaaaaaaaa", source: { type: "file", path: "a.mp4" } },
    { ...base, id: "bbbbbbbbbbbb", source: { type: "url", url: "https://example.com/a.mp4" } },
    { ...base, id: "cccccccccccc", source: { type: "file", path: "gone.mp4" } },
  ];
  const [first, again, link, gone, unknown] = await Promise.all(["aaaaaaaaaaaa", "aaaaaaaaaaaa", "bbbbbbbbbbbb", "cccccccccccc", "dddddddddddd"].map((id) => lib.thumb(id)));
  assert.ok(existsSync(first));
  assert.equal(again, first);
  assert.deepEqual([link, gone, unknown], [null, null, null]);
});

test("playlist: reopening the app carries on in the same rotation", () => {
  const items = ["a", "b", "c", "d"].map((id, i) => ({ id, title: id, enabled: true, error: null, durationSec: 60, originalDate: new Date(2026, 0, i + 1).toISOString(), addedAt: "", lastPlayedAt: null }));
  const lib = { items, get: (id) => items.find((x) => x.id === id), playable: () => items };
  const dir = tmp("pl-reopen");
  let order = "sequential";
  const open = () => new Playlist(lib, dir, () => order, () => 0);
  let pl = open();
  for (const id of ["a", "b", "c"]) assert.equal(pl.next().id, id);
  pl.savePosition("c", 30);
  pl = open();
  assert.equal(pl.peek().id, "d", "up next");
  assert.equal(pl.next().id, "d", "not the first video again");

  // From a version that didn't save what the rotation was for: go by the video that was playing.
  const file = path.join(dir, "playlist.json");
  const { builtFor, ...old } = JSON.parse(readFileSync(file, "utf8"));
  writeFileSync(file, JSON.stringify({ ...old, current: { id: "b", positionSec: 5 } }));
  assert.equal(open().peek().id, "c");

  order = "shuffle";
  pl = open();
  const first = pl.next().id;
  const seen = [first];
  for (let i = 0; i < 3; i++) seen.push((pl = open()).next().id);
  assert.deepEqual([...seen].sort(), ["a", "b", "c", "d"], "a shuffle plays everything once, even across restarts");

  // Reopened during a schedule block: the block's rotation carries on too.
  order = "sequential";
  const block = { key: "k", filter: () => true, order: null };
  pl = open();
  pl.setBlock(block);
  pl.next();
  pl.next();
  pl = open();
  pl.setBlock({ ...block });
  assert.equal(pl.next().id, "c");
});

test("library: a video whose drive went away during playback comes back with the drive", async () => {
  const f = folderLibrary();
  f.video("a.mkv", 100);
  const lib = f.open();
  await lib.addFolder(f.recordings);
  await lib.scan({ auto: true });
  const item = lib.items[0];
  lib.markError(item.id, "Error opening input files: No such file or directory");
  assert.match(item.error, /plugged in/);
  await lib.scan({ auto: true });
  assert.equal(item.error, null);
  item.error = "/x/a.mkv: No such file or directory"; // saved by an older version
  await lib.scan({ auto: true });
  assert.equal(item.error, null);
  lib.markError(item.id, "Invalid data found when processing input");
  await lib.scan({ auto: true });
  assert.match(item.error, /Invalid data/, "a broken file stays flagged");
});

/** A streamer with fake playback, for its timing only. */
function idleStreamer() {
  const s = new Streamer({}, { get: () => null, playable: () => [1] }, { savePosition() {}, resumePoint: null }, () => ({ output: { restartAfterHours: 47, restartGapSec: 0.2 }, destinations: [{ id: "d", enabled: true, url: "rtmp://x", key: "" }] }));
  const sessions = [];
  s.startSession = async (resume) => {
    sessions.push(resume);
    s.setState("on-air");
  };
  return { s, sessions };
}

test("stopping and starting during the gap of a new broadcast doesn't interrupt the new one", async () => {
  const { s, sessions } = idleStreamer();
  await s.start();
  const restart = s.restart("test");
  s.stop();
  await s.start();
  assert.equal(sessions.length, 2);
  await restart;
  assert.equal(sessions.length, 2, "the old gap's timer doesn't start another");
  await s.restart("again", 0);
  assert.equal(sessions.length, 3, "restarting still works");
  s.stop();
});

test("the place in a video holds while nothing is connected", () => {
  const { s } = idleStreamer();
  const item = { id: "x", title: "x" };
  Object.assign(s, { wantRunning: true, state: "starting", session: { links: [], connectedAt: null }, now: { item, isStinger: false, startedAt: Date.now() - 20_000, seekSec: 100 } });
  s.fail("no connection");
  assert.equal(s.resumePoint().seekSec, 100, "nothing aired, so nothing is used up");
  s.held = null;
  Object.assign(s, { state: "on-air", session: { links: [], connectedAt: Date.now() - 20_000 }, now: { item, isStinger: false, startedAt: Date.now() - 20_000, seekSec: 100 } });
  s.fail("dropped");
  assert.ok(Math.abs(s.resumePoint().seekSec - 120) < 1);
  assert.equal(s.positionSec, s.resumePoint().seekSec, "and it doesn't move while reconnecting");
  s.stop();
});

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const until = async (what, fn, ms = 20_000) => {
  for (const end = Date.now() + ms; Date.now() < end; await sleep(100)) if (fn()) return;
  assert.fail(`timed out waiting for: ${what}`);
};

test("destinations: each reconnects by itself, says what's wrong, and never shows on air when none works", { skip: !hasFfmpeg, timeout: 90_000 }, async () => {
  const root = tmp("links");
  const [dataDir, mediaDir] = ["data", "media"].map((d) => path.join(root, d));
  for (const d of [dataDir, mediaDir]) mkdirSync(d);
  execFileSync("ffmpeg", ["-v", "error", "-f", "lavfi", "-i", "testsrc=size=320x180:rate=15", "-f", "lavfi", "-i", "sine", "-t", "90", "-c:v", "libx264", "-preset", "ultrafast", "-g", "15", "-c:a", "aac", path.join(mediaDir, "v.mp4")]);
  const ports = [0, 1].map((i) => 21000 + i * 5000 + Math.floor(Math.random() * 4000));
  const servers = [];
  const listen = (i) => (servers[i] = spawn("ffmpeg", ["-v", "error", "-nostdin", "-listen", "1", "-i", `rtmp://127.0.0.1:${ports[i]}/app/key${i}`, "-c", "copy", "-f", "null", "-"], { stdio: "ignore" }));
  const settings = {
    output: { quality: "copy", restartAfterHours: 47, restartGapSec: 0 },
    destinations: [0, 1].map((i) => ({ id: `d${i}`, name: `Place ${i}`, platform: "custom", url: `rtmp://127.0.0.1:${ports[i]}/app`, key: `key${i}`, enabled: true })),
    playback: { stingerId: null },
  };
  const library = new Library({ dataDir, mediaDir, ffmpeg: "ffmpeg", ffprobe: "ffprobe" }, "t");
  await library.scan();
  const s = new Streamer({ ffmpeg: "ffmpeg", ffprobe: "ffprobe" }, library, new Playlist(library, dataDir, () => "sequential", () => 0), () => settings, "t");
  const states = [];
  let items = 0;
  s.on("state", (x) => states.push(x));
  s.on("item", () => items++);
  const health = () => s.destinationHealth();
  try {
    // Nothing answers.
    await s.start();
    await until("a second failure", () => states.filter((x) => x === "error").length >= 2);
    assert.ok(!states.includes("on-air"));
    assert.equal(items, 0, "nothing announced");
    assert.match(health()[0].problem, /refused the connection/);
    assert.ok(!/127\.0\.0\.1|key0/.test(s.lastError), "the reason doesn't give away the address or key");
    // One comes up: on air, with the other still flagged.
    listen(0);
    await until("on air", () => s.state === "on-air", 25_000);
    assert.equal(items, 1);
    assert.equal(health()[0].problem, null);
    assert.equal(health()[1].state, "retrying");
    // The other comes up later and joins without a new broadcast.
    const began = s.sessionStartedAt;
    listen(1);
    await until("both connected", () => health().every((h) => h.state === "connected"), 25_000);
    // One drops and comes back; the video never stops.
    servers[0].kill("SIGKILL");
    await until("the drop to show", () => health()[0].state === "retrying");
    assert.equal(health()[1].state, "connected");
    assert.equal(s.state, "on-air");
    listen(0);
    await until("it to come back", () => health()[0].state === "connected", 25_000);
    assert.equal(s.sessionStartedAt, began, "still the same broadcast");
  } finally {
    s.stop();
    for (const p of servers) p?.kill("SIGKILL");
  }
  assert.deepEqual(health().map((h) => h.problem), [null, null]);
});

test("changing the name in Settings renames the channel, and only real output changes interrupt a stream", async () => {
  const { ChannelManager } = await load("channels.js");
  const root = tmp("names");
  const env = { dataDir: path.join(root, "data"), mediaDir: path.join(root, "media"), ffmpeg: "ffmpeg", ffprobe: "ffprobe", ytdlp: "yt-dlp", twitchClientId: "" };
  for (const d of [env.dataDir, env.mediaDir]) mkdirSync(d);
  let m = new ChannelManager(env);
  await m.load();
  let ch = m.channels[0];
  const reasons = [];
  ch.streamer.state = "on-air";
  ch.streamer.restart = async (r) => reasons.push(r);
  ch.settings.update({ output: { restartGapSec: 20, restartAfterHours: 12 } });
  assert.equal(reasons.length, 0);
  ch.settings.update({ output: { videoBitrateKbps: 3000 } });
  assert.equal(reasons.length, 1);
  // What older versions left behind: the name changed in Settings only.
  ch.settings.update({ channelName: "Night Owl" });
  ch.shutdown();
  m = new ChannelManager(env);
  await m.load();
  ch = m.channels[0];
  assert.equal(ch.meta.name, "Night Owl");
  ch.shutdown();

  const srv = await startServer();
  try {
    const T = { token: "admintoken" };
    const id = (await srv.call("GET", "/api/channels", T)).data.channels[0].id;
    assert.equal((await srv.call("PUT", `/api/channels/${id}/settings`, { ...T, body: { channelName: "New name" } })).status, 200);
    assert.equal((await srv.call("GET", "/api/channels", T)).data.channels[0].name, "New name");
    assert.equal((await srv.call("PUT", `/api/channels/${id}/settings`, { ...T, body: { channelName: " " } })).status, 400);
  } finally {
    srv.child.kill();
  }
});

test("viewer count shows only while on air with a fresh Twitch count", async () => {
  const { viewersNow } = await load("http.js");
  const at = (state, rerun) => viewersNow({ streamer: { state }, community: { rerun } });
  assert.equal(at("on-air", { live: true, viewers: 128 }), 128);
  assert.equal(at("on-air", { live: true, viewers: 0 }), 0);
  assert.equal(at("on-air", { live: false, viewers: 0 }), null);
  assert.equal(at("on-air", null), null);
  assert.equal(at("stopped", { live: true, viewers: 128 }), null);
});

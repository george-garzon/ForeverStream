import { test } from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { registerHooks } from "node:module";

// The site's imports leave out file endings, which Next adds.
registerHooks({
  resolve(name, context, next) {
    for (const end of ["", ".ts", ".js"]) try { return next(name + end, context); } catch { /* try the next one */ }
    return next(name, context);
  },
});
const { act, first, hostFor, read } = await import("../app/hosting.ts");

const VIDEO = "aaaaaaaaaaaa";
/** A stand-in ForeverStream server that records what it is asked. */
async function fakeServer() {
  const calls = [];
  const channel = (id, slug) => ({ id, slug, name: slug, state: "on-air", viewers: 12, secret: "SECRET" });
  const answers = {
    "/api/channels": { channels: [channel("c1", "mine"), channel("c2", "theirs")] },
    "/api/channels/c1/status": { state: "on-air", watchUrl: "javascript:alert(1)", nowPlaying: null, upNext: null, destinations: [{ name: "Twitch", platform: "twitch", key: "SECRET" }], main: "SECRET" },
    "/api/channels/c1/library": { items: [{ id: VIDEO, title: "A", durationSec: 5, plays: 1, enabled: true, error: "SECRET path", source: { path: "SECRET" } }], queue: [VIDEO], jobs: ["SECRET"] },
  };
  const server = http.createServer((req, res) => {
    calls.push(`${req.method} ${req.url} ${req.headers.authorization}`);
    if (req.url.endsWith("/control/skip")) { res.writeHead(302, { Location: "https://example.com/" }); return res.end(); }
    if (req.url.endsWith("/control/start")) { res.writeHead(409); return res.end('{"error":"SECRET detail"}'); }
    res.end(JSON.stringify(answers[req.url] ?? { ok: true }));
  });
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  return { calls, close: () => server.close(), host: { url: `http://127.0.0.1:${server.address().port}/`, token: "tok", channels: ["mine"] } };
}

test("a customer reaches only their own channels, and answers carry no secrets", async () => {
  const s = await fakeServer();
  try {
    const answers = [await read(s.host, [], ""), await read(s.host, ["c1", "status"], ""), await read(s.host, ["c1", "library"], "")];
    assert.deepEqual(answers.map((a) => a.status), [200, 200, 200]);
    assert.ok(!JSON.stringify(answers).includes("SECRET"));
    assert.deepEqual(answers[0].body.channels.map((c) => c.id), ["c1"]);
    assert.equal(answers[1].body.watchUrl, null);
    assert.equal((await read(s.host, ["c2", "status"], "")).status, 404);
    assert.equal((await act(s.host, ["c2"], { action: "stop" })).status, 404);
    assert.ok(!s.calls.some((c) => c.includes("/c2")));
  } finally { s.close(); }
});

test("only listed actions get through", async () => {
  const s = await fakeServer();
  try {
    assert.equal((await act(s.host, ["c1"], { action: "stop" })).status, 200);
    assert.equal((await act(s.host, ["c1"], { action: "play-next", video: VIDEO })).status, 200);
    assert.equal((await act(s.host, ["c1"], { action: "unqueue", video: VIDEO, index: 0 })).status, 200);
    assert.equal((await act(s.host, ["c1"], { action: "unqueue", video: VIDEO, index: 1 })).status, 409);
    const before = s.calls.length;
    for (const body of [{ action: "restart" }, { action: "settings" }, { action: "play-next", video: "../../users" }, {}]) assert.equal((await act(s.host, ["c1"], body)).status, 400);
    for (const parts of [["..", "users"], ["c1", "settings"], ["%2e%2e"], []]) assert.equal((await act(s.host, parts, { action: "stop" })).status, 404);
    assert.equal((await read(s.host, ["c1", "settings"], "")).status, 404);
    assert.equal((await read(s.host, ["c1", "report"], "7d&x=1")).status, 400);
    assert.ok(s.calls.slice(before).every((c) => c === "GET /api/channels Bearer tok"));
  } finally { s.close(); }
});

test("the token never follows a redirect, and server errors are not repeated", async () => {
  const s = await fakeServer();
  try {
    assert.equal((await act(s.host, ["c1"], { action: "skip" })).status, 502);
    const start = await act(s.host, ["c1"], { action: "start" });
    assert.equal(start.status, 409);
    assert.ok(!start.body.error.includes("SECRET"));
  } finally { s.close(); }
  assert.equal((await read(s.host, [], "")).status, 502);
});

test("hosts.json: matched by email, and a broken entry gives nothing", () => {
  process.env.DATA_DIR = mkdtempSync(path.join(tmpdir(), "fs-hosts-"));
  assert.equal(hostFor("a@example.com"), null);
  const good = { url: "https://one.example.com", token: "t" };
  writeFileSync(path.join(process.env.DATA_DIR, "hosts.json"), JSON.stringify({ "A@example.com": good, "b@example.com": { ...good, channels: "mine" }, "c@example.com": { url: "file:///x", token: "t" } }));
  assert.equal(hostFor("a@example.com").url, good.url);
  assert.equal(hostFor("b@example.com"), null);
  assert.equal(hostFor("c@example.com"), null);
  assert.equal(hostFor("d@example.com"), null);
});

test("the first view comes with the page, unless the server is slow or down", async () => {
  const s = await fakeServer();
  try {
    const start = await first(s.host);
    assert.equal(start.account.channels.length, 1);
    assert.equal(start.status.id, "c1");
    assert.ok(!JSON.stringify(start).includes("SECRET"));
  } finally { s.close(); }
  assert.equal(await first(s.host), null);
  const slow = http.createServer(() => {});
  await new Promise((r) => slow.listen(0, "127.0.0.1", r));
  assert.equal(await first({ url: `http://127.0.0.1:${slow.address().port}`, token: "t" }, 100), null);
  slow.closeAllConnections();
  slow.close();
});

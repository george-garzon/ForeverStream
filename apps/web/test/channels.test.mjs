// Channel pages, against a stand-in bucket. Needs Node 23.6 or newer, which runs TypeScript files directly.
import { test, after } from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import { registerHooks } from "node:module";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

// The site's imports leave out file endings, which Next adds.
registerHooks({
  resolve(name, context, next) {
    for (const end of ["", ".ts", ".js"]) try { return next(name + end, context); } catch { /* try the next one */ }
    return next(name, context);
  },
});

const files = new Map();
let down = false;
let broken = ""; // one file the bucket can list but not hand over
const xml = (s) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;");
const server = http.createServer((req, res) => {
  const url = new URL(req.url, "http://x");
  if (down) return res.writeHead(503).end();
  const prefix = url.searchParams.get("prefix");
  if (prefix === null) {
    const body = files.get(decodeURIComponent(url.pathname.replace("/bucket/", "")));
    return body === undefined || url.pathname.endsWith(broken || "?") ? res.writeHead(404).end() : res.end(body);
  }
  // Two files at a time, to cover long lists.
  const all = [...files.keys()].filter((k) => k.startsWith(prefix)).sort();
  const from = Number(url.searchParams.get("continuation-token") ?? 0);
  const more = from + 2 < all.length;
  res.end(`<ListBucketResult><IsTruncated>${more}</IsTruncated>${more ? `<NextContinuationToken>${from + 2}</NextContinuationToken>` : ""}${all.slice(from, from + 2)
    .map((k) => `<Contents><Key>${xml(k)}</Key><Size>${files.get(k).length}</Size><LastModified>2026-03-04T00:00:00.000Z</LastModified></Contents>`).join("")}</ListBucketResult>`);
});
await new Promise((r) => server.listen(0, "127.0.0.1", r));
after(() => server.close());

const dir = mkdtempSync(path.join(tmpdir(), "fs-channels-"));
Object.assign(process.env, { DATA_DIR: dir, HOSTED_S3_ENDPOINT: `http://127.0.0.1:${server.address().port}`, HOSTED_S3_BUCKET: "bucket", HOSTED_S3_ACCESS_KEY_ID: "id", HOSTED_S3_SECRET_ACCESS_KEY: "secret" });
const hosts = (all) => writeFileSync(path.join(dir, "hosts.json"), JSON.stringify(all));
const { db } = await import("../app/accounts.ts");
const { storageFor } = await import("../app/storage.ts");
const c = await import("../app/channels.ts");

const owl = { id: "a1", email: "owl@example.com" };
const fox = { id: "a2", email: "fox@example.com" };
for (const a of [owl, fox]) db().prepare("INSERT INTO accounts VALUES (?, ?, 0)").run(a.id, a.email);
const page = (over = {}) => ({ slug: "owl", name: "Owl", about: "", links: [], published: true, showNew: true, ...over });

files.set("c/owl/main/2026-01-02-aaaaaaaa.mp4", "v");
files.set("c/owl/main/2026-01-02-aaaaaaaa.json", JSON.stringify({ title: "Speedrun & chat", startedAt: "2026-01-02T20:00:00Z", durationSec: 3700.5 }));
files.set("c/owl/main/2026-01-02-aaaaaaaa.jpg", "p");
files.set("c/owl/main/2026-01-03-bbbbbbbb.mp4", "v");
files.set("c/owl/My old_stream.mp4", "v");
files.set("c/owl-2/2026-01-01 Not yours.mp4", "v");

test("hosts.json: only a named folder counts as hosted storage", () => {
  assert.equal(storageFor(owl.email), null);
  hosts({ "Owl@example.com": { storage: "/c/owl" }, "b@example.com": { url: "https://x", token: "t" }, "c@example.com": { storage: "/" }, "d@example.com": { storage: 5 } });
  assert.equal(storageFor(owl.email), "c/owl/");
  for (const email of ["b@example.com", "c@example.com", "d@example.com", "e@example.com"]) assert.equal(storageFor(email), null);
});

test("finds the customer's own videos, with titles from beside the file or from its name", async () => {
  c.saveChannel(owl.id, page());
  await Promise.all([c.sync(owl), c.sync(owl)]);
  const { items, total } = c.listVideos(owl.id);
  assert.equal(total, 3);
  assert.deepEqual(items.map((v) => v.title), ["My old stream", "Stream from Jan 3, 2026", "Speedrun & chat"]);
  assert.equal(items[2].durationSec, 3700);
  assert.equal(items[2].date, Date.parse("2026-01-02T20:00:00Z"));
  assert.match(items[2].poster, /aaaaaaaa\.jpg\?.*X-Amz-Signature=/);
  assert.equal(items[1].poster, null);
});

test("a removed file takes its video off the page, and a storage failure doesn't", async () => {
  const key = "c/owl/My old_stream.mp4";
  c.renameVideo(owl.id, c.listVideos(owl.id, { q: "my old" }).items[0].id, "Renamed");
  files.delete(key);
  await c.sync(owl);
  assert.equal(c.listVideos(owl.id).total, 2);
  down = true;
  await assert.rejects(c.sync(owl));
  down = false;
  assert.equal(c.listVideos(owl.id).total, 2);
  files.set(key, "v");
  await c.sync(owl);
  assert.equal(c.listVideos(owl.id, { q: "renamed" }).total, 1);
});

test("a video whose details can't be read waits for the next look", async () => {
  const key = "c/owl/2026-02-01-cccccccc";
  files.set(`${key}.mp4`, "v");
  files.set(`${key}.json`, JSON.stringify({ title: "Right title" }));
  broken = "cccccccc.json";
  await c.sync(owl);
  assert.equal(c.listVideos(owl.id).total, 3);
  broken = "";
  await c.sync(owl);
  assert.equal(c.listVideos(owl.id, { q: "right title" }).total, 1);
});

test("hidden videos and empty collections stay off the public page", async () => {
  const [a, b] = c.listVideos(owl.id).items;
  c.addCollection(owl.id, "Horror nights");
  c.addCollection(owl.id, "日本語 ゲーム");
  assert.throws(() => c.addCollection(owl.id, "horror  NIGHTS!"), /already/);
  const [horror, japanese] = c.ownerLibrary(owl.id).collections;
  assert.equal(c.listCollections(owl.id).total, 0);
  c.sortVideos(owl.id, [a.id, b.id, "nope"], horror.id, true);
  c.showVideos(owl.id, [a.id], false);
  assert.deepEqual(c.listCollections(owl.id).items.map((x) => [x.slug, x.count]), [["horror-nights", 1]]);
  assert.equal(c.watchable(owl.id, a.id), null);
  assert.deepEqual(c.watchable(owl.id, b.id).collections, [{ slug: "horror-nights", name: "Horror nights" }]);
  assert.ok(c.collectionBySlug(owl.id, "日本語-ゲーム"));
  c.renameCollection(owl.id, horror.id, "Horror");
  c.sortVideos(owl.id, [b.id], horror.id, false);
  assert.equal(c.listCollections(owl.id).total, 0);
  c.removeCollection(owl.id, horror.id);
  c.removeCollection(owl.id, japanese.id);
  assert.equal(c.ownerLibrary(owl.id).videos.length, 4);
  c.showVideos(owl.id, [a.id], true);
});

test("one customer can't touch another's page", () => {
  assert.throws(() => c.saveChannel(fox.id, page({ slug: "OWL" })), /taken/);
  c.saveChannel(fox.id, page({ slug: "fox" }));
  c.addCollection(owl.id, "Mine");
  const mine = c.ownerLibrary(owl.id).collections[0];
  const video = c.listVideos(owl.id).items[0];
  assert.throws(() => c.sortVideos(fox.id, [video.id], mine.id, true), /gone/);
  c.addCollection(fox.id, "Fox");
  const foxes = c.ownerLibrary(fox.id).collections[0];
  c.sortVideos(fox.id, [video.id], foxes.id, true);
  c.renameVideo(fox.id, video.id, "Stolen");
  c.showVideos(fox.id, [video.id], false);
  c.renameCollection(fox.id, mine.id, "Stolen");
  c.removeCollection(fox.id, mine.id);
  assert.equal(c.watchable(fox.id, video.id), null);
  assert.deepEqual(c.listVideos(owl.id).items[0], video);
  assert.deepEqual(c.ownerLibrary(owl.id).collections, [mine]);
});

test("checks the address and links", () => {
  for (const slug of ["ab", "-owl", "owl/x", "../owl", "o wl", "x".repeat(41), ""]) assert.throws(() => c.saveChannel(owl.id, page({ slug })), /address/);
  for (const link of ["javascript:alert(1)", "https://", "data:text/html,x"]) assert.throws(() => c.saveChannel(owl.id, page({ links: [link] })), /web address/);
  c.saveChannel(owl.id, page({ slug: "Night_Owl", links: ["twitch.tv/owl", " ", "https://example.com"] }));
  assert.deepEqual(c.channelOf(owl.id).links, ["https://twitch.tv/owl", "https://example.com"]);
  assert.equal(c.channelBySlug("NIGHT_owl").accountId, owl.id);
});

test("searches for % and _ as typed, and keeps the page number in range", () => {
  assert.equal(c.listVideos(owl.id, { q: "%" }).total, 0);
  assert.equal(c.listVideos(owl.id, { q: "_" }).total, 0);
  const { page: at, pages } = c.listVideos(owl.id, { page: 99 });
  assert.deepEqual([at, pages], [1, 1]);
});

test("the page goes away when the storage is no longer hosted", () => {
  assert.ok(c.channelBySlug("night_owl"));
  hosts({ [owl.email]: { url: "https://x", token: "t" } });
  assert.equal(c.channelBySlug("night_owl"), null);
});

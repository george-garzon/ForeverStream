import { randomBytes } from "node:crypto";
import type { DatabaseSync } from "node:sqlite";
import { db as accountsDb, type Account } from "./accounts";
import { bucket, listFiles, readText, signedUrl, storageFor, type StoredFile } from "./storage";
import { isOn } from "./features";

/**
 * Public channel pages (/channel/<name>) for customers whose video storage we host. The videos are whatever
 * is in the customer's folder of our bucket; titles, visibility and collections are kept here.
 */
export interface Channel {
  accountId: string;
  slug: string;
  name: string;
  about: string;
  links: string[];
  published: boolean;
  /** Put new videos on the page without asking. */
  showNew: boolean;
}
export interface Video {
  id: string;
  title: string;
  /** Milliseconds. */
  date: number;
  durationSec: number | null;
  shown: boolean;
  poster: string | null;
  collections: string[];
}
export interface Collection { id: string; slug: string; name: string; count: number; latest: number; poster: string | null }

/** An error whose message is fit to show. */
export class Problem extends Error {}

const PAGE = 24;
const MINUTE = 60_000;
const VIDEO_FILE = /\.(mp4|m4v|webm|mov)$/i;
const SLUG = /^[a-z0-9][a-z0-9_-]{1,38}[a-z0-9]$/;
const newId = () => randomBytes(6).toString("hex");

let ready: DatabaseSync | null = null;
function db(): DatabaseSync {
  const d = accountsDb();
  if (ready === d) return d;
  d.exec(`
    CREATE TABLE IF NOT EXISTS channels (
      account_id TEXT PRIMARY KEY REFERENCES accounts(id) ON DELETE CASCADE, slug TEXT NOT NULL UNIQUE, name TEXT NOT NULL,
      about TEXT NOT NULL, links TEXT NOT NULL, published INTEGER NOT NULL, show_new INTEGER NOT NULL, synced_at INTEGER NOT NULL DEFAULT 0);
    CREATE TABLE IF NOT EXISTS videos (
      id TEXT PRIMARY KEY, account_id TEXT NOT NULL REFERENCES accounts(id) ON DELETE CASCADE, key TEXT NOT NULL, title TEXT NOT NULL,
      date INTEGER NOT NULL, duration_sec INTEGER, poster_key TEXT, shown INTEGER NOT NULL, gone INTEGER NOT NULL DEFAULT 0, UNIQUE (account_id, key));
    CREATE TABLE IF NOT EXISTS collections (
      id TEXT PRIMARY KEY, account_id TEXT NOT NULL REFERENCES accounts(id) ON DELETE CASCADE, slug TEXT NOT NULL, name TEXT NOT NULL, UNIQUE (account_id, slug));
    CREATE TABLE IF NOT EXISTS collection_videos (
      collection_id TEXT NOT NULL REFERENCES collections(id) ON DELETE CASCADE, video_id TEXT NOT NULL REFERENCES videos(id) ON DELETE CASCADE,
      PRIMARY KEY (collection_id, video_id)) WITHOUT ROWID;
    CREATE INDEX IF NOT EXISTS collection_videos_by_video ON collection_videos (video_id);
  `);
  ready = d;
  return d;
}

function transaction<T>(run: (d: DatabaseSync) => T): T {
  const d = db();
  d.exec("BEGIN IMMEDIATE");
  try {
    const out = run(d);
    d.exec("COMMIT");
    return out;
  } catch (err) {
    d.exec("ROLLBACK");
    throw err;
  }
}

/** The account's folder, when we host its storage and the bucket is set up. */
/** The customer's folder in the hosted bucket. None while the CHANNEL_PAGES feature is switched off, so every channel page and its editor are gone. */
export const hostedFolder = (account: Pick<Account, "email">) => (isOn("CHANNEL_PAGES") && bucket() ? storageFor(account.email) : null);

const toChannel = (r: Record<string, unknown>): Channel => ({
  accountId: String(r.account_id), slug: String(r.slug), name: String(r.name), about: String(r.about),
  links: JSON.parse(String(r.links)), published: !!r.published, showNew: !!r.show_new,
});

export function channelOf(accountId: string): Channel | null {
  const row = db().prepare("SELECT * FROM channels WHERE account_id = ?").get(accountId);
  return row ? toChannel(row) : null;
}

/** A channel by its public name, only while we host its storage. The caller decides who may see an unpublished one. */
export function channelBySlug(slug: string): Channel | null {
  const row = db().prepare("SELECT c.*, a.email FROM channels c JOIN accounts a ON a.id = c.account_id WHERE c.slug = ?").get(slug.toLowerCase());
  return row && hostedFolder({ email: String(row.email) }) ? toChannel(row) : null;
}

const text = (v: unknown, max: number) => (typeof v === "string" ? v.trim().slice(0, max) : "");

export function saveChannel(accountId: string, input: Record<string, unknown>): void {
  const slug = text(input.slug, 60).toLowerCase();
  const name = text(input.name, 60);
  if (!SLUG.test(slug)) throw new Problem("Use 3 to 40 letters, numbers, dashes or underscores for the address. It has to start and end with a letter or number.");
  if (!name) throw new Problem("Give your channel a name.");
  const links = (Array.isArray(input.links) ? input.links : []).map((l) => text(l, 300)).filter(Boolean).map((l) => (/^[a-z][a-z0-9+.-]*:/i.test(l) ? l : `https://${l}`));
  if (links.length > 6) throw new Problem("Add up to 6 links.");
  const bad = links.find((l) => !/^https?:\/\//i.test(l) || !URL.canParse(l));
  if (bad) throw new Problem(`"${bad}" isn't a web address.`);
  const taken = db().prepare("SELECT 1 FROM channels WHERE slug = ? AND account_id <> ?").get(slug, accountId);
  if (taken) throw new Problem("That address is taken. Try another one.");
  db().prepare(`INSERT INTO channels (account_id, slug, name, about, links, published, show_new) VALUES (?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT (account_id) DO UPDATE SET slug = excluded.slug, name = excluded.name, about = excluded.about, links = excluded.links, published = excluded.published, show_new = excluded.show_new`)
    .run(accountId, slug, name, text(input.about, 500), JSON.stringify(links), input.published === true ? 1 : 0, input.showNew === true ? 1 : 0);
}

// ------------------------------------------------------------ keeping up with the storage

/** What the server saves beside a video as <name>.json. Anything missing or odd falls back to the file itself. */
async function details(file: StoredFile, sidecar: boolean): Promise<{ title: string; date: number; durationSec: number | null }> {
  const base = file.key.split("/").pop()!.replace(/\.[^.]+$/, "");
  const day = /^\d{4}-\d{2}-\d{2}/.exec(base)?.[0];
  let date = Date.parse(day ?? file.lastModified) || Date.now();
  // The server names files <day>-<id>, which says nothing to a viewer.
  const label = base.replace(/^\d{4}-\d{2}-\d{2}[\s_-]*/, "").replace(/[_\s]+/g, " ").trim();
  let title = label && !/^[a-f0-9]{8}$/.test(label) ? label : `Stream from ${new Date(date).toLocaleDateString("en-US", { dateStyle: "medium", timeZone: "UTC" })}`;
  let durationSec: number | null = null;
  if (sidecar) {
    const raw = await readText(bucket()!, file.key.replace(/\.[^.]+$/, ".json"));
    try {
      const d = JSON.parse(raw);
      title = text(d?.title, 200) || title;
      date = Date.parse(d?.startedAt) || date;
      if (Number.isFinite(d?.durationSec) && d.durationSec > 0) durationSec = Math.floor(d.durationSec);
    } catch { /* not ours; the file name will do */ }
  }
  return { title, date, durationSec };
}

const running = new Map<string, Promise<void>>();

/** Looks for new and removed videos in the customer's folder. Calls at the same time share one run. */
export function sync(account: Pick<Account, "id" | "email">): Promise<void> {
  const already = running.get(account.id);
  if (already) return already;
  const run = syncNow(account).finally(() => running.delete(account.id));
  running.set(account.id, run);
  return run;
}

async function syncNow(account: Pick<Account, "id" | "email">): Promise<void> {
  const b = bucket();
  const folder = hostedFolder(account);
  if (!b || !folder) return;
  // Marked first, so a storage problem isn't retried on every view.
  db().prepare("UPDATE channels SET synced_at = ? WHERE account_id = ?").run(Date.now(), account.id);
  const files = await listFiles(b, folder);
  const keys = new Set(files.map((f) => f.key));
  const videos = files.filter((f) => VIDEO_FILE.test(f.key) && f.size > 0);
  const beside = (key: string, ext: string) => { const k = key.replace(/\.[^.]+$/, ext); return keys.has(k) ? k : null; };
  const known = new Set(db().prepare("SELECT key FROM videos WHERE account_id = ?").all(account.id).map((r) => String(r.key)));

  const fresh = videos.filter((f) => !known.has(f.key));
  const found: Array<{ key: string; title: string; date: number; durationSec: number | null }> = [];
  for (let i = 0; i < fresh.length; i += 10) {
    const batch = await Promise.allSettled(fresh.slice(i, i + 10).map(async (f) => ({ key: f.key, ...(await details(f, !!beside(f.key, ".json"))) })));
    // One that couldn't be read is left for next time instead of getting a wrong title for good.
    for (const r of batch) if (r.status === "fulfilled") found.push(r.value);
  }
  transaction((d) => {
    const shown = d.prepare("SELECT show_new FROM channels WHERE account_id = ?").get(account.id)?.show_new ? 1 : 0;
    const add = d.prepare("INSERT OR IGNORE INTO videos (id, account_id, key, title, date, duration_sec, shown) VALUES (?, ?, ?, ?, ?, ?, ?)");
    for (const v of found) add.run(newId(), account.id, v.key, v.title, v.date, v.durationSec, shown);
    // A removed file only hides its video: the title and collections are still there if the file returns.
    d.prepare("UPDATE videos SET gone = 1 WHERE account_id = ?").run(account.id);
    const keep = d.prepare("UPDATE videos SET gone = 0, poster_key = ? WHERE account_id = ? AND key = ?");
    for (const f of videos) keep.run(beside(f.key, ".jpg"), account.id, f.key);
  });
}

/** Syncs when the last look is a few minutes old. Never throws: visitors see what we already know. */
export async function syncIfOld(accountId: string): Promise<void> {
  const row = db().prepare("SELECT c.synced_at, a.email FROM channels c JOIN accounts a ON a.id = c.account_id WHERE a.id = ?").get(accountId);
  if (!row || Date.now() - Number(row.synced_at) < 5 * MINUTE) return;
  await sync({ id: accountId, email: String(row.email) }).catch((err) => console.error(`[channels] ${(err as Error).message}`));
}

// ------------------------------------------------------------ reading

/** Signed at the start of the hour, so the link stays the same for a while and browsers can cache the picture. */
function posterUrl(key: unknown): string | null {
  const b = bucket();
  if (!b || typeof key !== "string") return null;
  return signedUrl(b, key, 3 * 3600, {}, new Date(Math.floor(Date.now() / 3600_000) * 3600_000));
}

const toVideo = (r: Record<string, unknown>): Video => ({
  id: String(r.id), title: String(r.title), date: Number(r.date), durationSec: r.duration_sec === null ? null : Number(r.duration_sec),
  shown: !!r.shown, poster: posterUrl(r.poster_key), collections: r.in_collections ? String(r.in_collections).split(",") : [],
});
const VIDEO_COLUMNS = "v.*, (SELECT group_concat(collection_id) FROM collection_videos WHERE video_id = v.id) AS in_collections";
const like = (q: string) => `%${q.replace(/[\\%_]/g, "\\$&")}%`;

export const VIDEO_SORTS = { newest: "v.date DESC, v.id", oldest: "v.date, v.id", longest: "v.duration_sec DESC, v.date DESC, v.id" };
export const COLLECTION_SORTS = { recent: "latest DESC, c.name", most: "count DESC, c.name", name: "c.name COLLATE NOCASE" };
export type VideoSort = keyof typeof VIDEO_SORTS;
export type CollectionSort = keyof typeof COLLECTION_SORTS;
export interface Listing<T> { items: T[]; total: number; page: number; pages: number }

function paged<T>(total: number, wanted: number, load: (limit: number, offset: number) => T[]): Listing<T> {
  const pages = Math.max(1, Math.ceil(total / PAGE));
  const page = Math.min(Math.max(1, Math.floor(wanted) || 1), pages);
  return { items: load(PAGE, (page - 1) * PAGE), total, page, pages };
}

/** Videos on the public page. */
export function listVideos(accountId: string, o: { q?: string; sort?: VideoSort; page?: number; collection?: string } = {}): Listing<Video> {
  const where = `v.account_id = ? AND v.shown = 1 AND v.gone = 0 AND v.title LIKE ? ESCAPE '\\'${o.collection ? " AND v.id IN (SELECT video_id FROM collection_videos WHERE collection_id = ?)" : ""}`;
  const args = [accountId, like(o.q ?? ""), ...(o.collection ? [o.collection] : [])];
  const total = Number(db().prepare(`SELECT count(*) AS n FROM videos v WHERE ${where}`).get(...args)!.n);
  return paged(total, o.page ?? 1, (limit, offset) =>
    db().prepare(`SELECT ${VIDEO_COLUMNS} FROM videos v WHERE ${where} ORDER BY ${VIDEO_SORTS[o.sort ?? "newest"]} LIMIT ? OFFSET ?`).all(...args, limit, offset).map(toVideo));
}

/** Collections with something to watch in them. The cover is the newest video's picture. */
export function listCollections(accountId: string, o: { q?: string; sort?: CollectionSort; page?: number } = {}): Listing<Collection> {
  const from = `FROM collections c JOIN collection_videos cv ON cv.collection_id = c.id JOIN videos v ON v.id = cv.video_id AND v.shown = 1 AND v.gone = 0
    WHERE c.account_id = ? AND c.name LIKE ? ESCAPE '\\'`;
  const args = [accountId, like(o.q ?? "")];
  const total = Number(db().prepare(`SELECT count(DISTINCT c.id) AS n ${from}`).get(...args)!.n);
  return paged(total, o.page ?? 1, (limit, offset) =>
    db().prepare(`SELECT c.id, c.slug, c.name, count(*) AS count, max(v.date) AS latest,
        (SELECT p.poster_key FROM videos p JOIN collection_videos x ON x.video_id = p.id WHERE x.collection_id = c.id AND p.shown = 1 AND p.gone = 0 AND p.poster_key IS NOT NULL ORDER BY p.date DESC LIMIT 1) AS cover
        ${from} GROUP BY c.id ORDER BY ${COLLECTION_SORTS[o.sort ?? "recent"]} LIMIT ? OFFSET ?`).all(...args, limit, offset)
      .map((r) => ({ id: String(r.id), slug: String(r.slug), name: String(r.name), count: Number(r.count), latest: Number(r.latest), poster: posterUrl(r.cover) })));
}

export function collectionBySlug(accountId: string, slug: string): { id: string; slug: string; name: string } | null {
  const r = db().prepare("SELECT id, slug, name FROM collections WHERE account_id = ? AND slug = ?").get(accountId, slug);
  return r ? { id: String(r.id), slug: String(r.slug), name: String(r.name) } : null;
}

/** One public video with a link to play it. The link outlasts a long stream, then stops working. */
export function watchable(accountId: string, id: string): { video: Video; src: string; collections: Array<{ slug: string; name: string }> } | null {
  const b = bucket();
  const r = db().prepare(`SELECT ${VIDEO_COLUMNS} FROM videos v WHERE v.account_id = ? AND v.id = ? AND v.shown = 1 AND v.gone = 0`).get(accountId, id);
  if (!b || !r) return null;
  const collections = db().prepare("SELECT c.slug, c.name FROM collections c JOIN collection_videos cv ON cv.collection_id = c.id WHERE cv.video_id = ? ORDER BY c.name COLLATE NOCASE").all(id);
  return { video: toVideo(r), src: signedUrl(b, String(r.key), 24 * 3600), collections: collections.map((c) => ({ slug: String(c.slug), name: String(c.name) })) };
}

/** Everything the owner can organize, hidden videos included. */
export function ownerLibrary(accountId: string): { videos: Video[]; collections: Array<{ id: string; name: string }> } {
  return {
    videos: db().prepare(`SELECT ${VIDEO_COLUMNS} FROM videos v WHERE v.account_id = ? AND v.gone = 0 ORDER BY v.date DESC, v.id`).all(accountId).map(toVideo),
    collections: db().prepare("SELECT id, name FROM collections WHERE account_id = ? ORDER BY name COLLATE NOCASE").all(accountId).map((r) => ({ id: String(r.id), name: String(r.name) })),
  };
}

// ------------------------------------------------------------ organizing

function collectionName(d: DatabaseSync, accountId: string, raw: unknown, except = ""): { name: string; slug: string } {
  const name = text(raw, 80);
  if (!name) throw new Problem("Give the collection a name.");
  // Letters of any alphabet stay, so a Japanese or Arabic name gets a readable address too.
  const slug = name.toLowerCase().normalize("NFKC").replace(/[^\p{L}\p{M}\p{N}]+/gu, "-").replace(/^-+|-+$/g, "") || newId();
  if (d.prepare("SELECT 1 FROM collections WHERE account_id = ? AND slug = ? AND id <> ?").get(accountId, slug, except)) throw new Problem("You already have a collection with that name.");
  return { name, slug };
}

export function addCollection(accountId: string, rawName: unknown): void {
  transaction((d) => {
    const { name, slug } = collectionName(d, accountId, rawName);
    d.prepare("INSERT INTO collections (id, account_id, slug, name) VALUES (?, ?, ?, ?)").run(newId(), accountId, slug, name);
  });
}

export function renameCollection(accountId: string, id: string, rawName: unknown): void {
  transaction((d) => {
    const { name, slug } = collectionName(d, accountId, rawName, id);
    d.prepare("UPDATE collections SET name = ?, slug = ? WHERE id = ? AND account_id = ?").run(name, slug, id, accountId);
  });
}

/** Removes the collection only. Its videos stay. */
export function removeCollection(accountId: string, id: string): void {
  db().prepare("DELETE FROM collections WHERE id = ? AND account_id = ?").run(id, accountId);
}

export function renameVideo(accountId: string, id: string, rawTitle: unknown): void {
  const title = text(rawTitle, 200);
  if (!title) throw new Problem("Give the video a title.");
  db().prepare("UPDATE videos SET title = ? WHERE id = ? AND account_id = ?").run(title, id, accountId);
}

export function showVideos(accountId: string, ids: string[], shown: boolean): void {
  transaction((d) => {
    const set = d.prepare("UPDATE videos SET shown = ? WHERE id = ? AND account_id = ?");
    for (const id of ids) set.run(shown ? 1 : 0, id, accountId);
  });
}

/** Puts videos in a collection or takes them out. Both have to belong to the account. */
export function sortVideos(accountId: string, ids: string[], collection: string, member: boolean): void {
  transaction((d) => {
    if (!d.prepare("SELECT 1 FROM collections WHERE id = ? AND account_id = ?").get(collection, accountId)) throw new Problem("That collection is gone. Reload the page.");
    const set = member
      ? d.prepare("INSERT OR IGNORE INTO collection_videos (collection_id, video_id) SELECT ?, id FROM videos WHERE id = ? AND account_id = ?")
      : d.prepare("DELETE FROM collection_videos WHERE collection_id = ? AND video_id = (SELECT id FROM videos WHERE id = ? AND account_id = ?)");
    for (const id of ids) set.run(collection, id, accountId);
  });
}

import { createHash, randomBytes, randomInt, randomUUID, timingSafeEqual } from "node:crypto";
import { mkdirSync } from "node:fs";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { cookies } from "next/headers";

/**
 * Website accounts, for the hosted plan. They are separate from the dashboard accounts on a
 * ForeverStream server. Only an account listed in hosts.json can reach a server, through hosting.ts.
 */
export interface Account {
  id: string;
  email: string;
  createdAt: number;
}

export const SESSION_COOKIE = "fs_account"; // not fs_session: the dashboard uses that, and cookies are shared across ports
export const SIGNED_IN_COOKIE = "fs_signed_in"; // readable marker so the header can switch without a request; grants nothing
export const SESSION_SECONDS = 30 * 86400;

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const CODE_MS = 10 * MINUTE;
const MAX_ATTEMPTS = 5;

const sha = (s: string) => createHash("sha256").update(s).digest("hex");

const shared = globalThis as typeof globalThis & { accountsDb?: DatabaseSync };

/** The website's database. Other modules keep their own tables in it. */
export function db(): DatabaseSync {
  if (shared.accountsDb) return shared.accountsDb;
  const dir = process.env.DATA_DIR || path.join(/* turbopackIgnore: true */ process.cwd(), "data");
  mkdirSync(dir, { recursive: true });
  const d = new DatabaseSync(path.join(/* turbopackIgnore: true */ dir, "accounts.db"));
  d.exec(`
    PRAGMA busy_timeout = 3000;
    PRAGMA foreign_keys = ON;
    CREATE TABLE IF NOT EXISTS accounts (id TEXT PRIMARY KEY, email TEXT NOT NULL UNIQUE, created_at INTEGER NOT NULL);
    CREATE TABLE IF NOT EXISTS sessions (hash TEXT PRIMARY KEY, account_id TEXT NOT NULL REFERENCES accounts(id) ON DELETE CASCADE, expires_at INTEGER NOT NULL);
    CREATE TABLE IF NOT EXISTS codes (email TEXT PRIMARY KEY, hash TEXT NOT NULL, expires_at INTEGER NOT NULL, attempts INTEGER NOT NULL DEFAULT 0);
    CREATE TABLE IF NOT EXISTS sends (key TEXT NOT NULL, at INTEGER NOT NULL);
  `);
  return (shared.accountsDb = d);
}

export function normalizeEmail(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  const email = raw.trim().toLowerCase();
  return /^[^\s@,;<>]+@[^\s@,;<>]+\.[^\s@,;<>]+$/.test(email) && email.length <= 254 ? email : null;
}

/** Counts a request for an email. False when this address, visitor or the whole site asked too often. */
export function allowSend(email: string, visitor: string): boolean {
  const now = Date.now();
  const d = db();
  d.prepare("DELETE FROM sends WHERE at < ?").run(now - HOUR);
  const count = (key: string, since: number) =>
    Number(d.prepare("SELECT count(*) AS n FROM sends WHERE key = ? AND at > ?").get(key, now - since)!.n);
  const keys = [`e:${email}`, "all"]; // the visitor address can be forged, so there is a total limit too
  if (visitor) keys.push(`v:${visitor}`);
  if (count(keys[0], MINUTE) >= 1 || count(keys[0], HOUR) >= 5 || count("all", 10 * MINUTE) >= 60) return false;
  if (visitor && count(`v:${visitor}`, HOUR) >= 20) return false;
  for (const key of keys) d.prepare("INSERT INTO sends (key, at) VALUES (?, ?)").run(key, now);
  return true;
}

/** Makes a one-time code. Returns null when logging in with an address that has no account. */
export function createCode(email: string, register: boolean): string | null {
  const d = db();
  if (!register && !d.prepare("SELECT 1 FROM accounts WHERE email = ?").get(email)) return null;
  const code = String(randomInt(0, 1_000_000)).padStart(6, "0");
  d.prepare("DELETE FROM codes WHERE expires_at < ?").run(Date.now());
  d.prepare("INSERT OR REPLACE INTO codes (email, hash, expires_at) VALUES (?, ?, ?)").run(email, sha(`${email}:${code}`), Date.now() + CODE_MS);
  return code;
}

/** Uses up a code, creates the account if it is new, and returns a session token. */
export function redeemCode(email: string, code: string): string | null {
  const d = db();
  const now = Date.now();
  const pending = d
    .prepare("UPDATE codes SET attempts = attempts + 1 WHERE email = ? AND expires_at > ? AND attempts < ? RETURNING hash")
    .get(email, now, MAX_ATTEMPTS);
  if (!pending || !timingSafeEqual(Buffer.from(sha(`${email}:${code}`)), Buffer.from(String(pending.hash)))) return null;

  d.prepare("DELETE FROM codes WHERE email = ?").run(email);
  d.prepare("INSERT OR IGNORE INTO accounts (id, email, created_at) VALUES (?, ?, ?)").run(randomUUID(), email, now);
  const account = d.prepare("SELECT id FROM accounts WHERE email = ?").get(email)!;
  const token = randomBytes(32).toString("base64url");
  d.prepare("DELETE FROM sessions WHERE expires_at < ?").run(now);
  d.prepare("INSERT INTO sessions (hash, account_id, expires_at) VALUES (?, ?, ?)").run(sha(token), account.id, now + SESSION_SECONDS * 1000);
  return token;
}

export function endSession(token: string): void {
  db().prepare("DELETE FROM sessions WHERE hash = ?").run(sha(token));
}

/** The signed-in account for the current request, or null. */
export async function currentAccount(): Promise<Account | null> {
  const token = (await cookies()).get(SESSION_COOKIE)?.value;
  if (!token) return null;
  const row = db()
    .prepare("SELECT a.id, a.email, a.created_at FROM sessions s JOIN accounts a ON a.id = s.account_id WHERE s.hash = ? AND s.expires_at > ?")
    .get(sha(token), Date.now());
  return row ? { id: String(row.id), email: String(row.email), createdAt: Number(row.created_at) } : null;
}

/** Reads a JSON body of up to `max` characters. Requiring JSON keeps other sites from posting here with a plain form. */
export async function readJson(request: Request, max = 2000): Promise<Record<string, unknown> | null> {
  if (!request.headers.get("content-type")?.startsWith("application/json")) return null;
  const raw = await request.text();
  if (raw.length > max) return null;
  try {
    const body = JSON.parse(raw);
    return body && typeof body === "object" ? body : null;
  } catch {
    return null;
  }
}

export const reply = (status: number, error?: string) => Response.json(error ? { error } : { ok: true }, { status });

import { createHash, randomBytes, randomInt, randomUUID, timingSafeEqual } from "node:crypto";
import { existsSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import path from "node:path";
import { logger } from "./log.js";

const log = logger("users");

export type Role = "owner" | "editor" | "viewer";
export const ROLES: Role[] = ["owner", "editor", "viewer"];
const RANK: Record<Role, number> = { viewer: 0, editor: 1, owner: 2 };

export function atLeast(role: Role, needed: Role): boolean {
  return RANK[role] >= RANK[needed];
}

export interface User {
  id: string;
  email: string;
  name: string;
  role: Role;
  createdAt: string;
  lastLoginAt: string | null;
  disabled: boolean;
}

interface Session {
  /** sha256 of the cookie value; the raw value is never stored. */
  hash: string;
  userId: string;
  createdAt: string;
  expiresAt: string;
  lastSeenAt: string;
  userAgent: string;
}

interface PendingCode {
  hash: string;
  expiresAt: number;
  attempts: number;
}

const SESSION_DAYS = 30;
const CODE_MINUTES = 10;
const MAX_ATTEMPTS = 5;

const sha = (s: string) => createHash("sha256").update(s).digest("hex");

export function normalizeEmail(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  const email = raw.trim().toLowerCase();
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) && email.length <= 254 ? email : null;
}

/** Dashboard accounts, one-time sign-in codes and sessions. */
export class UserStore {
  users: User[] = [];
  private sessions: Session[] = [];
  private codes = new Map<string, PendingCode>();
  private sendLog = new Map<string, number[]>();
  private usersFile: string;
  private sessionsFile: string;

  constructor(dataDir: string) {
    this.usersFile = path.join(dataDir, "users.json");
    this.sessionsFile = path.join(dataDir, "sessions.json");
    this.users = this.read(this.usersFile, []);
    this.sessions = this.read<Session[]>(this.sessionsFile, []).filter((s) => Date.parse(s.expiresAt) > Date.now());
  }

  private read<T>(file: string, fallback: T): T {
    if (!existsSync(file)) return fallback;
    try {
      return JSON.parse(readFileSync(file, "utf8"));
    } catch (err) {
      log.error(`Could not read ${file}: ${(err as Error).message}`);
      return fallback;
    }
  }

  private write(file: string, data: unknown): void {
    const tmp = file + ".tmp";
    writeFileSync(tmp, JSON.stringify(data, null, 2), { mode: 0o600 });
    renameSync(tmp, file);
  }

  private saveUsers(): void {
    this.write(this.usersFile, this.users);
  }

  private saveSessions(): void {
    this.write(this.sessionsFile, this.sessions);
  }

  byEmail(email: string): User | undefined {
    return this.users.find((u) => u.email === email);
  }

  byId(id: string): User | undefined {
    return this.users.find((u) => u.id === id);
  }

  owners(): User[] {
    return this.users.filter((u) => u.role === "owner" && !u.disabled);
  }

  /** Make sure OWNER_EMAIL from the environment exists as an owner. */
  ensureOwner(email: string | null): void {
    if (!email) return;
    const existing = this.byEmail(email);
    if (existing) {
      if (existing.role !== "owner") {
        existing.role = "owner";
        this.saveUsers();
      }
      return;
    }
    this.add({ email, name: email.split("@")[0], role: "owner" });
    log.info(`Added owner ${email} from OWNER_EMAIL`);
  }

  add(input: { email: string; name?: string; role: Role }): User {
    const email = normalizeEmail(input.email);
    if (!email) throw new Error("Enter a valid email address");
    if (this.byEmail(email)) throw new Error("Someone with that email already has an account");
    const user: User = {
      id: randomUUID(),
      email,
      name: (input.name || email.split("@")[0]).slice(0, 80),
      role: ROLES.includes(input.role) ? input.role : "viewer",
      createdAt: new Date().toISOString(),
      lastLoginAt: null,
      disabled: false,
    };
    this.users.push(user);
    this.saveUsers();
    return user;
  }

  update(id: string, patch: { name?: unknown; role?: unknown; disabled?: unknown }): User {
    const user = this.byId(id);
    if (!user) throw new Error("Not found");
    const nextRole = typeof patch.role === "string" && ROLES.includes(patch.role as Role) ? (patch.role as Role) : user.role;
    const nextDisabled = typeof patch.disabled === "boolean" ? patch.disabled : user.disabled;
    const losesOwner = user.role === "owner" && !user.disabled && (nextRole !== "owner" || nextDisabled);
    if (losesOwner && this.owners().length <= 1) throw new Error("Keep at least one active owner");
    if (typeof patch.name === "string" && patch.name.trim()) user.name = patch.name.trim().slice(0, 80);
    user.role = nextRole;
    user.disabled = nextDisabled;
    if (user.disabled) this.revokeUser(user.id);
    this.saveUsers();
    return user;
  }

  remove(id: string): void {
    const user = this.byId(id);
    if (!user) throw new Error("Not found");
    if (user.role === "owner" && !user.disabled && this.owners().length <= 1) throw new Error("Keep at least one active owner");
    this.users = this.users.filter((u) => u.id !== id);
    this.revokeUser(id);
    this.saveUsers();
  }

  /**
   * Create a one-time code for an email. Returns null (and sends nothing) for unknown or disabled
   * accounts, so the sign-in page can't be used to find out who has an account.
   * Throws when the email or IP asks too often.
   */
  createCode(email: string, ip: string): string | null {
    const now = Date.now();
    this.prune(now);
    for (const key of [`e:${email}`, `i:${ip}`]) {
      const recent = (this.sendLog.get(key) ?? []).filter((t) => now - t < 3600_000);
      const lastMinute = recent.filter((t) => now - t < 60_000).length;
      const limitHour = key.startsWith("e:") ? 5 : 20;
      if (lastMinute >= (key.startsWith("e:") ? 1 : 5) || recent.length >= limitHour) {
        throw new Error("Too many codes requested. Wait a minute and try again.");
      }
      recent.push(now);
      this.sendLog.set(key, recent);
    }
    const user = this.byEmail(email);
    if (!user || user.disabled) return null;
    const code = String(randomInt(0, 1_000_000)).padStart(6, "0");
    this.codes.set(email, { hash: sha(`${email}:${code}`), expiresAt: now + CODE_MINUTES * 60_000, attempts: 0 });
    return code;
  }

  /** Drop rate-limit entries and codes older than an hour, so the maps can't grow without end. */
  private prune(now: number): void {
    if (this.sendLog.size < 1000 && this.codes.size < 1000) return;
    for (const [k, times] of this.sendLog) if (!times.some((t) => now - t < 3600_000)) this.sendLog.delete(k);
    for (const [k, c] of this.codes) if (c.expiresAt < now) this.codes.delete(k);
  }

  /** Check a code. On success it is used up and a session cookie value is returned. */
  verifyCode(email: string, code: string, userAgent: string): { token: string; user: User } | null {
    const pending = this.codes.get(email);
    const user = this.byEmail(email);
    if (!pending || !user || user.disabled) return null;
    if (Date.now() > pending.expiresAt || pending.attempts >= MAX_ATTEMPTS) {
      this.codes.delete(email);
      return null;
    }
    pending.attempts++;
    const given = Buffer.from(sha(`${email}:${code.trim()}`));
    if (!timingSafeEqual(given, Buffer.from(pending.hash))) return null;
    this.codes.delete(email);
    user.lastLoginAt = new Date().toISOString();
    this.saveUsers();
    return { token: this.createSession(user.id, userAgent), user };
  }

  createSession(userId: string, userAgent: string): string {
    const token = randomBytes(32).toString("base64url");
    const now = new Date();
    this.sessions.push({
      hash: sha(token),
      userId,
      createdAt: now.toISOString(),
      expiresAt: new Date(now.getTime() + SESSION_DAYS * 86400_000).toISOString(),
      lastSeenAt: now.toISOString(),
      userAgent: userAgent.slice(0, 200),
    });
    this.saveSessions();
    return token;
  }

  userForSession(token: string): User | null {
    if (!token) return null;
    const hash = sha(token);
    const session = this.sessions.find((s) => s.hash === hash);
    if (!session || Date.parse(session.expiresAt) < Date.now()) return null;
    const user = this.byId(session.userId);
    if (!user || user.disabled) return null;
    const last = Date.parse(session.lastSeenAt);
    if (Date.now() - last > 3600_000) {
      session.lastSeenAt = new Date().toISOString();
      this.saveSessions();
    }
    return user;
  }

  sessionsFor(userId: string, currentToken?: string): Array<{ id: string; createdAt: string; lastSeenAt: string; userAgent: string; current: boolean }> {
    const currentHash = currentToken ? sha(currentToken) : "";
    return this.sessions
      .filter((s) => s.userId === userId)
      .map((s) => ({ id: s.hash.slice(0, 16), createdAt: s.createdAt, lastSeenAt: s.lastSeenAt, userAgent: s.userAgent, current: s.hash === currentHash }));
  }

  revoke(token: string): void {
    const hash = sha(token);
    this.sessions = this.sessions.filter((s) => s.hash !== hash);
    this.saveSessions();
  }

  revokeById(userId: string, shortId: string): void {
    this.sessions = this.sessions.filter((s) => !(s.userId === userId && s.hash.startsWith(shortId)));
    this.saveSessions();
  }

  revokeUser(userId: string): void {
    this.sessions = this.sessions.filter((s) => s.userId !== userId);
    this.saveSessions();
  }
}

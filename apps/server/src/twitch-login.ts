import { existsSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";
import type { Destination, SettingsStore } from "./config.js";
import { logger } from "./log.js";
import { Helix } from "./twitch.js";

const ID = "https://id.twitch.tv/oauth2";
const SCOPES = "chat:read chat:edit channel:manage:broadcast channel:read:stream_key";
const INGEST = "rtmp://live.twitch.tv/app";
const TICK_MS = 60_000;
/** Twitch asks apps to validate a login when they start and every hour. */
const VALIDATE_MS = 60 * 60_000;
/** Tokens last about four hours. Renew early, so a short network problem doesn't end the login. */
const RENEW_BEFORE_MS = 30 * 60_000;

/** Kept in its own file, so the refresh token is never part of the settings the dashboard reads. */
interface Saved {
  clientId: string;
  login: string;
  userId: string;
  accessToken: string;
  refreshToken: string;
  expiresAt: number;
}

interface Pending {
  userCode: string;
  url: string;
  expiresAt: number;
  deviceCode: string;
  intervalMs: number;
}

export interface TwitchLoginStatus {
  /** False when this server has no Twitch Client ID, so the dashboard hides the button. */
  available: boolean;
  account: string | null;
  pending: { userCode: string; url: string; expiresAt: number } | null;
  /** Something the person should know or do. */
  message: string;
}

class TwitchError extends Error {
  constructor(public status: number, message: string) {
    super(message);
  }
}

async function call(url: string, init: RequestInit = {}): Promise<any> {
  const res = await fetch(url, { ...init, signal: AbortSignal.timeout(15_000) });
  const data: any = await res.json().catch(() => ({}));
  if (!res.ok) throw new TwitchError(res.status, String(data?.message || `Twitch answered ${res.status}`));
  return data;
}
const post = (route: string, form: Record<string, string>) => call(`${ID}/${route}`, { method: "POST", body: new URLSearchParams(form) });
const validate = (token: string) => call(`${ID}/validate`, { headers: { Authorization: `OAuth ${token}` } });

/**
 * "Sign in with Twitch" for one channel, using Twitch's device code flow: the person approves a code on twitch.tv,
 * so there is no client secret or redirect address. Fills in the stream key and keeps the token in the settings fresh.
 */
export class TwitchLogin {
  private file: string;
  private saved: Saved | null = null;
  private pending: Pending | null = null;
  private message = "";
  private pollTimer: NodeJS.Timeout | null = null;
  private tickTimer: NodeJS.Timeout | null = null;
  private validatedAt = 0;
  private checking: Promise<void> | null = null;
  private closed = false;
  private log: ReturnType<typeof logger>;

  constructor(dataDir: string, private store: SettingsStore, private clientId: string, scope = "twitch-login") {
    this.log = logger(scope);
    this.file = path.join(dataDir, "twitch-login.json");
    if (existsSync(this.file)) {
      try {
        this.saved = JSON.parse(readFileSync(this.file, "utf8"));
      } catch (err) {
        this.log.warn(`Could not read the Twitch login: ${(err as Error).message}`);
      }
    }
  }

  /** Resolves once a saved login has been checked, so the chat bot doesn't start with an old token. */
  async start(): Promise<void> {
    this.tickTimer = setInterval(() => void this.check(), TICK_MS);
    this.tickTimer.unref();
    await this.check();
  }

  close(): void {
    this.closed = true;
    this.cancel();
    if (this.tickTimer) clearInterval(this.tickTimer);
  }

  status(): TwitchLoginStatus {
    const p = this.pending;
    return {
      available: !!this.clientId || !!this.saved,
      account: this.saved?.login ?? null,
      pending: p ? { userCode: p.userCode, url: p.url, expiresAt: p.expiresAt } : null,
      message: this.message,
    };
  }

  /** While signed in, the login owns these settings. A form that was open since before can't undo them. */
  protect(patch: any): any {
    if (!this.saved || !patch || typeof patch.twitch !== "object" || patch.twitch === null) return patch;
    const { oauthToken, clientId, rerunChannel, ...twitch } = patch.twitch;
    return { ...patch, twitch };
  }

  async begin(): Promise<void> {
    if (!this.clientId) throw new Error("Sign in with Twitch isn't set up on this server");
    this.cancel();
    this.message = "";
    const d = await post("device", { client_id: this.clientId, scopes: SCOPES });
    // The address becomes a link in the dashboard.
    if (!/^https:\/\/(www\.)?twitch\.tv\//.test(String(d.verification_uri))) throw new Error("Twitch sent an unexpected sign-in address");
    if (this.closed) return;
    this.cancel(); // a second click may have finished first
    this.pending = {
      userCode: String(d.user_code),
      url: d.verification_uri,
      deviceCode: String(d.device_code),
      expiresAt: Date.now() + Number(d.expires_in) * 1000,
      intervalMs: Math.max(Number(d.interval) || 5, 1) * 1000,
    };
    this.schedule(this.pending);
  }

  cancel(): void {
    this.pending = null;
    if (this.pollTimer) clearTimeout(this.pollTimer);
    this.pollTimer = null;
  }

  private schedule(p: Pending): void {
    this.pollTimer = setTimeout(() => void this.poll(p), p.intervalMs);
    this.pollTimer.unref();
  }

  private async poll(p: Pending): Promise<void> {
    if (this.pending !== p) return;
    if (Date.now() > p.expiresAt) {
      this.cancel();
      this.message = "The code ran out. Try again.";
      return;
    }
    let token: any;
    try {
      token = await post("token", {
        client_id: this.clientId,
        scopes: SCOPES,
        device_code: p.deviceCode,
        grant_type: "urn:ietf:params:oauth:grant-type:device_code",
      });
    } catch (err) {
      if (this.pending !== p) return;
      const waiting = !(err instanceof TwitchError) || err.status >= 500 || err.status === 429 || /authorization_pending|slow_down/i.test(err.message);
      if (waiting) return this.schedule(p);
      this.cancel();
      this.message = "Twitch didn't accept the sign-in. Try again.";
      this.log.warn(`Sign-in failed: ${(err as Error).message}`);
      return;
    }
    if (this.pending !== p) return void this.revoke(this.clientId, token.access_token); // cancelled meanwhile
    try {
      await this.finish(p, token);
    } catch (err) {
      this.log.warn(`Sign-in failed: ${(err as Error).message}`);
      if (this.pending === p) this.message = "Twitch approved the sign-in, but it couldn't be finished. Try again.";
    }
    if (this.pending === p) this.cancel();
  }

  private async finish(p: Pending, token: any): Promise<void> {
    const who = await validate(token.access_token);
    let key = "";
    let message = "";
    try {
      key = await new Helix(this.clientId, token.access_token).streamKey(who.user_id);
    } catch (err) {
      this.log.warn(`Could not get the stream key: ${(err as Error).message}`);
      message = "Signed in, but Twitch didn't share the stream key. Check that the account can stream (Twitch asks for two-factor authentication), then sign in again or paste the key below.";
    }
    if (this.pending !== p) return void this.revoke(this.clientId, token.access_token);
    // Let a renewal of the previous login finish, so it can't write over this one.
    await this.checking;
    if (this.pending !== p) return void this.revoke(this.clientId, token.access_token);
    this.save({
      clientId: this.clientId,
      login: who.login,
      userId: who.user_id,
      accessToken: token.access_token,
      refreshToken: token.refresh_token,
      expiresAt: Date.now() + Number(token.expires_in) * 1000,
    });
    this.validatedAt = Date.now();
    this.message = message;
    const s = this.store.settings;
    this.store.update({
      twitch: { enabled: true, rerunChannel: who.login, oauthToken: token.access_token, clientId: this.clientId },
      ...(s.watchUrl ? {} : { watchUrl: `https://www.twitch.tv/${who.login}` }),
      ...(key ? { destinations: withTwitchKey(s.destinations, key) } : {}),
    });
    this.log.info(`Signed in to Twitch as ${who.login}`);
  }

  async signOut(): Promise<void> {
    this.cancel();
    await this.checking;
    const old = this.saved;
    this.forget("");
    if (old) await this.revoke(old.clientId, old.accessToken);
  }

  private async revoke(clientId: string, token: string): Promise<void> {
    await post("revoke", { client_id: clientId, token }).catch((err) => this.log.warn(`Twitch didn't confirm the sign-out: ${err.message}`));
  }

  private forget(message: string): void {
    this.message = message;
    if (!this.saved) return;
    this.saved = null;
    rmSync(this.file, { force: true });
    this.store.update({ twitch: { enabled: false, oauthToken: "", clientId: "" } });
  }

  private save(next: Saved): void {
    const tmp = this.file + ".tmp";
    writeFileSync(tmp, JSON.stringify(next, null, 2), { mode: 0o600 });
    renameSync(tmp, this.file);
    this.saved = next;
  }

  /** Validate every hour and renew before the token runs out. Runs every minute, so it also catches up after sleep. */
  check(): Promise<void> {
    this.checking ??= this.runCheck().finally(() => (this.checking = null));
    return this.checking;
  }

  private async runCheck(): Promise<void> {
    const s = this.saved;
    if (!s || this.closed) return;
    try {
      let renew = s.expiresAt - Date.now() < RENEW_BEFORE_MS;
      if (!renew && Date.now() - this.validatedAt >= VALIDATE_MS) {
        try {
          await validate(s.accessToken);
          this.validatedAt = Date.now();
        } catch (err) {
          if (!(err instanceof TwitchError) || err.status !== 401) throw err;
          renew = true;
        }
      }
      if (renew) await this.renew(s);
    } catch (err) {
      this.log.warn(`Could not check the Twitch login, trying again in a minute: ${(err as Error).message}`);
    }
  }

  private async renew(s: Saved): Promise<void> {
    let token: any;
    try {
      token = await post("token", { client_id: s.clientId, grant_type: "refresh_token", refresh_token: s.refreshToken });
    } catch (err) {
      if (!(err instanceof TwitchError) || (err.status !== 400 && err.status !== 401)) throw err;
      this.log.warn(`Twitch ended the login: ${err.message}`);
      if (!this.closed) this.forget("Your Twitch sign-in ended. Sign in again to bring back chat, titles and viewer counts.");
      return;
    }
    // Each refresh token works once, so keep the new one before anything else.
    this.save({ ...s, accessToken: token.access_token, refreshToken: token.refresh_token, expiresAt: Date.now() + Number(token.expires_in) * 1000 });
    this.validatedAt = Date.now();
    if (!this.closed) this.store.update({ twitch: { oauthToken: token.access_token, clientId: s.clientId } });
  }
}

/** Puts the key in the first Twitch destination, or adds one. */
export function withTwitchKey(list: Destination[], key: string): Partial<Destination>[] {
  const i = list.findIndex((d) => d.platform === "twitch");
  if (i < 0) return [...list, { name: "Twitch", platform: "twitch", url: INGEST, key, enabled: true }];
  return list.map((d, n) => (n === i ? { ...d, url: d.url || INGEST, key, enabled: true } : d));
}

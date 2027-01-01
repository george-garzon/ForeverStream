import { createReadStream, existsSync, statSync } from "node:fs";
import http, { type IncomingMessage, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";
import path from "node:path";
import { timingSafeEqual } from "node:crypto";
import { fileURLToPath } from "node:url";
import type { Channel, ChannelManager } from "./channels.js";
import { clipper } from "./clipper.js";
import type { Env } from "./config.js";
import { features, isOn, offMessage, type Feature } from "./features.js";
import { logger, recentLogs } from "./log.js";
import { monetizationFor, monetizationReport } from "./monetization/index.js";
import type { Mailer } from "./mailer.js";
import { atLeast, normalizeEmail, type Role, type User, type UserStore } from "./users.js";

const log = logger("http");
const PUBLIC_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../public");
const TYPES: Record<string, string> = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".json": "application/json",
};

interface Ctx {
  env: Env;
  channels: ChannelManager;
  users: UserStore;
  mailer: Mailer;
}

interface Auth {
  via: "token" | "session";
  role: Role;
  user: User | null;
  sessionToken: string | null;
}

const COOKIE = "fs_session";

/** Refuses a request for a feature that is switched off (see features.ts). */
function requireOn(...keys: Feature[]): void {
  const off = keys.find((k) => !isOn(k));
  if (off) throw new HttpError(403, offMessage(off));
}

class HttpError extends Error {
  constructor(public status: number, message: string) {
    super(message);
  }
}

function send(res: ServerResponse, status: number, body: unknown, headers: Record<string, string> = {}): void {
  const json = JSON.stringify(body);
  res.writeHead(status, { "Content-Type": "application/json", "Cache-Control": "no-store", ...headers });
  res.end(json);
}

async function readJson(req: IncomingMessage): Promise<any> {
  let size = 0;
  const chunks: Buffer[] = [];
  for await (const chunk of req) {
    size += (chunk as Buffer).length;
    if (size > 1_000_000) throw new HttpError(413, "Request too large");
    chunks.push(chunk as Buffer);
  }
  if (!chunks.length) return {};
  try {
    return JSON.parse(Buffer.concat(chunks).toString("utf8"));
  } catch {
    throw new HttpError(400, "Invalid JSON");
  }
}

function parseCookies(req: IncomingMessage): Record<string, string> {
  const out: Record<string, string> = {};
  for (const part of (req.headers.cookie ?? "").split(";")) {
    const i = part.indexOf("=");
    if (i > 0) out[part.slice(0, i).trim()] = decodeURIComponent(part.slice(i + 1).trim());
  }
  return out;
}

function tokenMatches(given: string, token: string): boolean {
  const a = Buffer.from(given);
  const b = Buffer.from(token);
  return a.length === b.length && timingSafeEqual(a, b);
}

function authenticate(ctx: Ctx, req: IncomingMessage): Auth | null {
  const header = req.headers.authorization ?? "";
  if (header.startsWith("Bearer ")) {
    return tokenMatches(header.slice(7), ctx.env.adminToken) ? { via: "token", role: "owner", user: null, sessionToken: null } : null;
  }
  const sessionToken = parseCookies(req)[COOKIE];
  const user = sessionToken ? ctx.users.userForSession(sessionToken) : null;
  return user ? { via: "session", role: user.role, user, sessionToken } : null;
}

function clientIp(req: IncomingMessage): string {
  return req.socket.remoteAddress ?? "unknown";
}

function isHttps(req: IncomingMessage): boolean {
  return process.env.COOKIE_SECURE === "true" || req.headers["x-forwarded-proto"] === "https";
}

function sessionCookie(req: IncomingMessage, value: string, maxAgeSec: number): string {
  return `${COOKIE}=${encodeURIComponent(value)}; Path=/; HttpOnly; SameSite=Strict; Max-Age=${maxAgeSec}${isHttps(req) ? "; Secure" : ""}`;
}

const verifyLog = new Map<string, number[]>();
function tooManyVerifies(ip: string): boolean {
  const now = Date.now();
  if (verifyLog.size > 5000) for (const [k, t] of verifyLog) if (!t.some((x) => now - x < 3600_000)) verifyLog.delete(k);
  const recent = (verifyLog.get(ip) ?? []).filter((t) => now - t < 3600_000);
  recent.push(now);
  verifyLog.set(ip, recent);
  return recent.length > 30;
}

export function channelSummary(ch: Channel) {
  return {
    id: ch.meta.id,
    slug: ch.meta.slug,
    name: ch.meta.name,
    state: ch.streamer.state,
    onAir: ch.streamer.state === "on-air",
    nowPlaying: ch.streamer.now ? ch.streamer.now.item.title : null,
    mainLive: ch.community.main?.live ?? false,
  };
}

/** People watching the rerun channel now, from the last check on Twitch. Null when off air or not known. */
export function viewersNow(ch: Pick<Channel, "streamer" | "community">): number | null {
  const { rerun } = ch.community;
  return ch.streamer.state === "on-air" && rerun?.live ? rerun.viewers : null;
}

export function publicStatus(ch: Channel) {
  const { streamer, playlist, community, settings } = ch;
  const s = settings.settings;
  const now = streamer.now;
  const next = playlist.peek();
  return {
    channel: { id: ch.meta.id, slug: ch.meta.slug },
    name: ch.meta.name,
    state: streamer.state,
    onAir: streamer.state === "on-air",
    watchUrl: s.watchUrl || null,
    sessionStartedAt: streamer.sessionStartedAt ? new Date(streamer.sessionStartedAt).toISOString() : null,
    nextRestartAt: streamer.nextRestartAt ? new Date(streamer.nextRestartAt).toISOString() : null,
    nowPlaying: now
      ? {
          id: now.item.id,
          title: now.item.title,
          isStinger: now.isStinger,
          isLive: !!now.isLive,
          positionSec: Math.floor(streamer.positionSec),
          durationSec: now.item.durationSec,
          originalDate: now.item.originalDate,
          sinceSec: Math.max(0, (Date.now() - now.startedAt) / 1000),
        }
      : null,
    loading: streamer.loading ? { title: streamer.loading.title } : null,
    upNext: next ? { id: next.id, title: next.title, durationSec: next.durationSec } : null,
    vote: isOn("CHAT_BOT") ? community.vote : null,
    main: community.main ? { ...community.main, url: community.mainUrl, channel: s.twitch.mainChannel } : null,
    destinations: streamer.destinationHealth(),
    youtubeProblem: streamer.youtubeProblem,
    serverTime: new Date().toISOString(),
  };
}

async function route(ctx: Ctx, req: IncomingMessage, res: ServerResponse, url: URL): Promise<void> {
  const { channels, users, mailer } = ctx;
  const method = req.method ?? "GET";
  const p = url.pathname;
  const cors = { "Access-Control-Allow-Origin": "*" };

  // ---------- Public, read-only feeds (extension, overlays) ----------
  if (p === "/api/status" && method === "GET") {
    // The first channel, plus a list of all of them. Kept for single-channel clients.
    const ch = channels.channels[0];
    ch.analytics.count("statusHits");
    return send(res, 200, { ...publicStatus(ch), channels: channels.channels.map(channelSummary) }, cors);
  }
  if (p === "/api/channels/public" && method === "GET") {
    return send(res, 200, { channels: channels.channels.map(channelSummary) }, cors);
  }
  const statusMatch = /^\/api\/channels\/([a-z0-9-]+)\/status$/.exec(p);
  if (statusMatch && method === "GET") {
    const ch = channels.find(statusMatch[1]);
    if (!ch) throw new HttpError(404, "No such channel");
    ch.analytics.count("statusHits");
    return send(res, 200, publicStatus(ch), cors);
  }
  if (p === "/api/health") return send(res, 200, { ok: true });

  // ---------- Sign-in with an emailed one-time code ----------
  if (p === "/api/auth/request" && method === "POST") {
    const email = normalizeEmail((await readJson(req)).email);
    if (!email) throw new HttpError(400, "Enter a valid email address");
    let code: string | null;
    try {
      code = users.createCode(email, clientIp(req));
    } catch (err) {
      throw new HttpError(429, (err as Error).message);
    }
    if (code) {
      try {
        await mailer.sendCode(email, code, process.env.SERVER_NAME || "ForeverStream");
      } catch (err) {
        log.error(`Could not send the sign-in email: ${(err as Error).message}`);
        throw new HttpError(502, "The sign-in email couldn't be sent. Check the mail settings on the server.");
      }
    }
    // Same answer whether or not the address has an account.
    return send(res, 200, { ok: true });
  }
  if (p === "/api/auth/verify" && method === "POST") {
    if (tooManyVerifies(clientIp(req))) throw new HttpError(429, "Too many tries. Wait a while and try again.");
    const body = await readJson(req);
    const email = normalizeEmail(body.email);
    const code = typeof body.code === "string" ? body.code.replace(/\s+/g, "") : "";
    const result = email && /^\d{6}$/.test(code) ? users.verifyCode(email, code, String(req.headers["user-agent"] ?? "")) : null;
    if (!result) throw new HttpError(401, "That code didn't work. Check it, or ask for a new one.");
    log.info(`${result.user.email} signed in`);
    return send(res, 200, { user: result.user }, { "Set-Cookie": sessionCookie(req, result.token, 30 * 86400) });
  }
  if (p === "/api/auth/setup" && method === "GET") {
    return send(res, 200, { hasUsers: users.users.length > 0, mailConfigured: mailer.configured, desktop: ctx.env.desktop, features: features() });
  }

  const auth = authenticate(ctx, req);
  if (!auth) throw new HttpError(401, "Sign in first");
  // Cookie-based requests that change something must carry this header. Other sites can't add it
  // without a CORS preflight, which this server never allows.
  if (auth.via === "session" && method !== "GET" && req.headers["x-foreverstream"] !== "1") {
    throw new HttpError(403, "Missing request header");
  }
  const need = (role: Role) => {
    if (!atLeast(auth.role, role)) throw new HttpError(403, `This needs the ${role} role`);
  };

  if (p === "/api/auth/logout" && method === "POST") {
    if (auth.sessionToken) users.revoke(auth.sessionToken);
    return send(res, 200, { ok: true }, { "Set-Cookie": sessionCookie(req, "", 0) });
  }
  if (p === "/api/me" && method === "GET") {
    return send(res, 200, {
      via: auth.via,
      role: auth.role,
      user: auth.user,
      sessions: auth.user ? users.sessionsFor(auth.user.id, auth.sessionToken ?? undefined) : [],
      mailConfigured: mailer.configured,
      desktop: ctx.env.desktop,
      docsUrl: docsUrl(),
      features: features(),
    });
  }
  const mySession = /^\/api\/me\/sessions\/([a-f0-9]{16})$/.exec(p);
  if (mySession && method === "DELETE" && auth.user) {
    users.revokeById(auth.user.id, mySession[1]);
    return send(res, 200, { ok: true });
  }

  // ---------- Team (multiple accounts) ----------
  if (p === "/api/users") {
    need("owner");
    requireOn("TEAM");
    if (method === "GET") return send(res, 200, { users: users.users });
    if (method === "POST") {
      const body = await readJson(req);
      try {
        const user = users.add({ email: body.email, name: body.name, role: body.role });
        log.info(`${auth.user?.email ?? "admin token"} added ${user.email} as ${user.role}`);
        return send(res, 201, user);
      } catch (err) {
        throw new HttpError(400, (err as Error).message);
      }
    }
  }
  const userMatch = /^\/api\/users\/([0-9a-f-]{36})$/.exec(p);
  if (userMatch) {
    need("owner");
    requireOn("TEAM");
    try {
      if (method === "PATCH") return send(res, 200, users.update(userMatch[1], await readJson(req)));
      if (method === "DELETE") {
        users.remove(userMatch[1]);
        return send(res, 200, { ok: true });
      }
    } catch (err) {
      throw new HttpError((err as Error).message === "Not found" ? 404 : 400, (err as Error).message);
    }
  }

  // ---------- Channels ----------
  if (p === "/api/channels") {
    if (method === "GET") return send(res, 200, { channels: channels.channels.map((ch) => ({ ...channelSummary(ch), viewers: viewersNow(ch) })) });
    if (method === "POST") {
      need("owner");
      requireOn("CHANNELS");
      const body = await readJson(req);
      try {
        const ch = await channels.create(body.name, body.slug);
        return send(res, 201, channelSummary(ch));
      } catch (err) {
        throw new HttpError(400, (err as Error).message);
      }
    }
  }
  if (p === "/api/logs" && method === "GET") {
    need("owner");
    return send(res, 200, { logs: recentLogs(300) });
  }
  const chMatch = /^\/api\/channels\/([a-z0-9-]+)(\/.*)?$/.exec(p);
  if (chMatch) {
    const ch = channels.find(chMatch[1]);
    if (!ch) throw new HttpError(404, "No such channel");
    const rest = chMatch[2] ?? "";
    if (rest === "") {
      need("owner");
      if (method === "PATCH" || method === "DELETE") requireOn("CHANNELS");
      try {
        if (method === "PATCH") {
          channels.rename(ch, (await readJson(req)).name);
          return send(res, 200, channelSummary(ch));
        }
        if (method === "DELETE") {
          channels.remove(ch);
          return send(res, 200, { ok: true });
        }
      } catch (err) {
        throw new HttpError(409, (err as Error).message);
      }
    }
    if (rest === "/clips" || rest.startsWith("/clips/")) return clipsRoute(ch, auth, need, req, res, url, rest.slice("/clips".length));
    return channelRoute(ch, channels, need, req, res, url, "/api" + rest);
  }
  throw new HttpError(404, "Not found");
}

/** With Sign in with Twitch switched off, the dashboard offers no button. An account already signed in can still sign out. */
function twitchLoginStatus(ch: Channel) {
  const s = ch.twitchLogin.status();
  return isOn("TWITCH_LOGIN") ? s : { ...s, available: !!s.account };
}

let portsOf: (ch: Channel) => number[] = () => [];
function channelsPorts(ch: Channel): number[] {
  return portsOf(ch);
}

/** The website that holds the full guides (DOCS_URL), for links in the dashboard's help. Null when unset or not a web address. */
export function docsUrl(raw = process.env.DOCS_URL ?? ""): string | null {
  const url = raw.trim().replace(/\/+$/, "");
  return /^https?:\/\/[^/]/i.test(url) && URL.canParse(url) ? url : null;
}

/** Auto clips: checks the role, adds what the clipper needs to know about the channel's videos, then forwards. */
async function clipsRoute(ch: Channel, auth: Auth, need: (r: Role) => void, req: IncomingMessage, res: ServerResponse, url: URL, sub: string): Promise<void> {
  const method = req.method ?? "GET";
  requireOn("AUTO_CLIPS");
  if (!clipper.configured) throw new HttpError(503, "Auto clips isn't set up on this server. See the self-host guide.");
  if (method !== "GET") need("editor");
  const base = `/channels/${ch.meta.id}`;
  if (method === "GET" && /^\/clips\/[a-f0-9]{12}\.(mp4|jpg)$/.test(sub)) return clipper.pipe(req, res, base + sub);
  if (method === "GET" && sub === "/frame.jpg") return clipper.pipe(req, res, base + sub);

  const itemInfo = (id: unknown) => {
    const item = ch.library.get(String(id));
    if (!item) throw new HttpError(404, "No such video in this channel's library");
    return { id: item.id, title: item.title, path: ch.library.inputFor(item), durationSec: item.durationSec };
  };
  let body: any = method === "GET" || method === "DELETE" ? undefined : await readJson(req);
  if (sub === "/scan" && method === "POST") {
    const ids: unknown[] = body.all ? ch.library.playable().map((i) => i.id) : Array.isArray(body.itemIds) ? body.itemIds : [];
    body = { items: ids.map(itemInfo) };
  } else if ((sub === "/frame" || sub === "/detect-webcam") && method === "POST") {
    const info = itemInfo(body.itemId);
    body = { path: info.path, durationSec: info.durationSec, t: Number(body.t) || 60 };
  } else if (sub === "/marker" && method === "POST") {
    // Never forward a path from the browser: the clipper reads whatever file or link it is given.
    const info = itemInfo(body.itemId);
    const t = Number(body.t);
    body = { itemId: info.id, title: info.title, path: info.path, t: Number.isFinite(t) && t >= 0 ? t : 0, reason: typeof body.reason === "string" ? body.reason.slice(0, 120) : undefined };
  } else if (/\/approve$|\/reject$/.test(sub)) {
    body = { ...body, by: auth.user?.email ?? "admin token" };
  } else if (/\/post$/.test(sub)) {
    body = { channelName: ch.meta.name, watchUrl: ch.settings.settings.watchUrl };
  }
  const path = base + sub + (url.search || "");
  try {
    const { status, data } = await clipper.json(method, path, body);
    return send(res, status, data);
  } catch (err) {
    throw new HttpError(502, `Couldn't reach the clipper: ${(err as Error).message}`);
  }
}

/** Routes for one channel. `p` is the path with /api/channels/:id replaced by /api. */
async function channelRoute(ch: Channel, channels: ChannelManager, need: (r: Role) => void, req: IncomingMessage, res: ServerResponse, url: URL, p: string): Promise<void> {
  const { settings, library, playlist, streamer, analytics } = ch;
  const method = req.method ?? "GET";

  // ---------- On air: live relay, schedule, overlays ----------
  if (p === "/api/onair") {
    need("editor");
    if (!isOn("LIVE_RELAY") && !isOn("SCHEDULE") && !isOn("OVERLAYS")) requireOn("LIVE_RELAY", "SCHEDULE", "OVERLAYS");
    if (method === "PUT") {
      try {
        // Parts that are switched off keep what they had, so they can't be turned on from here.
        const body = await readJson(req);
        const prev = ch.onair.settings;
        if (body && typeof body === "object") {
          if (!isOn("LIVE_RELAY")) body.live = prev.live;
          if (!isOn("SCHEDULE")) body.schedule = prev.schedule;
          if (!isOn("OVERLAYS")) body.overlays = prev.overlays;
        }
        ch.onair.update(body);
      } catch (err) {
        throw new HttpError(400, (err as Error).message);
      }
    }
    if (method === "GET" || method === "PUT") {
      return send(res, 200, {
        settings: ch.onair.settings,
        images: ch.onair.images(),
        block: ch.onair.block,
        live: streamer.isLive,
        fontFound: ch.onair.fontFound,
        copyMode: settings.settings.output.quality === "copy",
        recorderOn: ch.vod.settings.enabled,
        timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone,
      });
    }
  }

  // ---------- VOD uploader ----------
  if (p === "/api/vods" || p.startsWith("/api/vods/")) requireOn("UPLOADS");
  if (p === "/api/vods" && method === "GET") {
    const editor = (() => { try { need("editor"); return true; } catch { return false; } })();
    return send(res, 200, {
      history: ch.vod.publicHistory(),
      live: ch.vod.live,
      settings: editor ? ch.vod.redacted() : null,
      obsUrl: editor ? ch.vod.obsUrl(String(req.headers.host ?? "your-server").replace(/:\d+$/, "")) : null,
      ports: channelsPorts(ch),
    });
  }
  if (p === "/api/vods/settings" && method === "PUT") {
    need("editor");
    try {
      return send(res, 200, ch.vod.update(await readJson(req)));
    } catch (err) {
      throw new HttpError(400, (err as Error).message);
    }
  }
  const vodRetry = /^\/api\/vods\/([a-f0-9]{8})\/retry$/.exec(p);
  if (vodRetry && method === "POST") {
    need("editor");
    try {
      return send(res, 200, ch.vod.retry(vodRetry[1]));
    } catch (err) {
      throw new HttpError(409, (err as Error).message);
    }
  }

  // ---------- Automatic sources ----------
  if (p === "/api/sources" || p.startsWith("/api/sources/")) requireOn("SOURCES");
  if (p === "/api/sources") {
    need("editor");
    if (method === "GET") return send(res, 200, { sources: ch.sources.redacted() });
    if (method === "PUT") {
      try {
        ch.sources.replace((await readJson(req)).sources);
      } catch (err) {
        throw new HttpError(400, (err as Error).message);
      }
      return send(res, 200, { sources: ch.sources.redacted() });
    }
  }
  const srcRun = /^\/api\/sources\/([A-Za-z0-9-]{1,40})\/run$/.exec(p);
  if (srcRun && method === "POST") {
    need("editor");
    try {
      ch.sources.runNow(srcRun[1]);
    } catch {
      throw new HttpError(404, "No such source");
    }
    return send(res, 202, { ok: true });
  }

  // ---------- Analytics ----------
  if (p === "/api/analytics" && method === "GET") {
    requireOn("ANALYTICS");
    const range = url.searchParams.get("range") ?? "7d";
    if (!["24h", "7d", "30d", "90d"].includes(range)) throw new HttpError(400, "range must be 24h, 7d, 30d or 90d");
    analytics.flush();
    return send(res, 200, analytics.report(range as "24h", (id) => library.get(id)?.title ?? null));
  }

  // ---------- Monetization ----------
  if (p === "/api/monetization" || p.startsWith("/api/monetization/")) requireOn("MONETIZATION");
  if (p === "/api/monetization" && method === "GET") {
    // Earnings are money, so only owners see them. Progress and the policy check are for everyone.
    const owner = (() => { try { need("owner"); return true; } catch { return false; } })();
    const refresh = url.searchParams.get("refresh") === "1";
    if (refresh) need("editor");
    return send(res, 200, await monetizationReport(ch, { refresh, showEarnings: owner }));
  }
  if (p === "/api/monetization/inputs" && method === "PUT") {
    need("editor");
    return send(res, 200, { inputs: monetizationFor(ch).update(await readJson(req)) });
  }

  // Everything below changes playback or reads private settings.
  if (method !== "GET" || p === "/api/settings") need("editor");
  if (p === "/api/test/discord") need("owner");

  // ---------- Sign in with Twitch ----------
  if (p === "/api/twitch-login") {
    need("editor");
    if (method === "POST") {
      requireOn("TWITCH_LOGIN");
      try {
        await ch.twitchLogin.begin();
      } catch (err) {
        throw new HttpError(502, `Couldn't start the Twitch sign-in: ${(err as Error).message}`);
      }
    }
    if (method === "DELETE") await ch.twitchLogin.signOut();
    if (["GET", "POST", "DELETE"].includes(method)) return send(res, 200, twitchLoginStatus(ch));
  }
  if (p === "/api/twitch-login/cancel" && method === "POST") {
    ch.twitchLogin.cancel();
    return send(res, 200, twitchLoginStatus(ch));
  }

  if (p === "/api/settings") {
    if (method === "GET") return send(res, 200, settings.redacted());
    if (method === "PUT") {
      try {
        const body = await readJson(req);
        if (typeof body.channelName === "string" && !body.channelName.trim()) throw new Error("Give the channel a name");
        settings.update(ch.twitchLogin.protect(body));
        if (settings.settings.channelName !== ch.meta.name) channels.rename(ch, settings.settings.channelName);
      } catch (err) {
        throw new HttpError(400, (err as Error).message);
      }
      return send(res, 200, settings.redacted());
    }
  }
  if (p === "/api/library" && method === "GET") {
    return send(res, 200, {
      items: library.items, queue: playlist.queue, jobs: library.jobs,
      folders: library.folders, mediaDir: library.allowFolders ? ch.mediaDir : undefined, scanning: library.scanning,
      ...(library.allowFolders ? { downloadDir: library.downloadDir, downloadDirs: library.downloadDirs, downloadProblem: await library.downloadProblem() } : {}),
    });
  }
  if (p === "/api/library/jobs" && method === "GET") return send(res, 200, { jobs: library.jobs });
  if (p === "/api/library/scan" && method === "POST") return send(res, 200, await library.scan());
  if (p === "/api/library/folders" && library.allowFolders && (method === "POST" || method === "DELETE")) {
    need("owner");
    const folder = (await readJson(req)).path;
    if (method === "POST") {
      try {
        await library.addFolder(folder);
      } catch (err) {
        throw new HttpError(400, (err as Error).message);
      }
    } else {
      let removed;
      try {
        removed = library.removeFolder(folder);
      } catch (err) {
        throw new HttpError(400, (err as Error).message);
      }
      if (!removed) throw new HttpError(404, "Not found");
      playlist.refresh(streamer.now?.item.id);
    }
    return send(res, 200, { folders: library.folders });
  }
  if (p === "/api/library/downloads" && library.allowFolders && method === "PUT") {
    need("owner");
    try {
      await library.setDownloads((await readJson(req)).path);
    } catch (err) {
      throw new HttpError(400, (err as Error).message);
    }
    return send(res, 200, { downloadDir: library.downloadDir, folders: library.folders });
  }
  if (p === "/api/library/bulk" && method === "POST") {
    const body = await readJson(req);
    if (typeof body.enabled !== "boolean") throw new HttpError(400, "enabled must be true or false");
    try {
      const changed = library.setEnabled(body.ids, body.enabled);
      if (changed) playlist.rebuild(streamer.now?.item.id ?? playlist.resumePoint?.id);
      return send(res, 200, { changed });
    } catch (err) {
      throw new HttpError(400, (err as Error).message);
    }
  }
  if ((p === "/api/library/url" || p === "/api/library/import") && method === "POST") requireOn("LIBRARY_LINKS");
  if (p === "/api/library/url" && method === "POST") {
    const body = await readJson(req);
    if (typeof body.url !== "string") throw new HttpError(400, "url is required");
    try {
      return send(res, 201, await library.addUrl(body.url, typeof body.title === "string" ? body.title : undefined));
    } catch (err) {
      throw new HttpError(400, (err as Error).message);
    }
  }
  if (p === "/api/library/import" && method === "POST") {
    const body = await readJson(req);
    if (typeof body.url !== "string") throw new HttpError(400, "url is required");
    try {
      return send(res, 202, await library.startImport(body.url));
    } catch (err) {
      throw new HttpError(400, (err as Error).message);
    }
  }
  const thumbMatch = /^\/api\/library\/([a-f0-9]{12})\/thumb$/.exec(p);
  if (thumbMatch && method === "GET") {
    const file = await library.thumb(thumbMatch[1]);
    if (!file) throw new HttpError(404, "Not found");
    res.writeHead(200, { "Content-Type": "image/jpeg", "Cache-Control": "private, max-age=86400" });
    createReadStream(file).pipe(res);
    return;
  }
  const itemMatch = /^\/api\/library\/([a-f0-9]{12})$/.exec(p);
  if (itemMatch) {
    const id = itemMatch[1];
    if (method === "PATCH") {
      const body = await readJson(req);
      const before = library.get(id);
      if (!before) throw new HttpError(404, "Not found");
      const wasPlayable = before.enabled && !before.error;
      const item = library.update(id, body);
      // Renaming must not send the playlist back to the start.
      if (wasPlayable !== (item.enabled && !item.error) || typeof body.originalDate === "string") playlist.rebuild(streamer.now?.item.id ?? playlist.resumePoint?.id);
      return send(res, 200, item);
    }
    if (method === "DELETE") {
      if (!library.remove(id)) throw new HttpError(404, "Not found");
      playlist.rebuild(streamer.now?.item.id ?? playlist.resumePoint?.id);
      return send(res, 200, { ok: true });
    }
  }
  if (p === "/api/queue" && method === "POST") {
    const body = await readJson(req);
    try {
      playlist.enqueue(String(body.id));
    } catch {
      throw new HttpError(404, "Not found");
    }
    return send(res, 200, { queue: playlist.queue });
  }
  const queueMatch = /^\/api\/queue\/(\d+)$/.exec(p);
  if (queueMatch && method === "DELETE") {
    playlist.dequeue(Number(queueMatch[1]));
    return send(res, 200, { queue: playlist.queue });
  }
  const control = /^\/api\/control\/(start|stop|skip|restart)$/.exec(p);
  if (control && method === "POST") {
    try {
      switch (control[1]) {
        case "start":
          await streamer.start();
          break;
        case "stop":
          streamer.stop();
          break;
        case "skip":
          streamer.skip();
          break;
        case "restart":
          void streamer.restart("restart requested from the dashboard");
          break;
      }
    } catch (err) {
      throw new HttpError(409, (err as Error).message);
    }
    return send(res, 200, publicStatus(ch));
  }
  if (p === "/api/test/discord" && method === "POST") {
    requireOn("LIVE_ALERTS");
    await ch.community.discord(`Test message from ${settings.settings.channelName} (ForeverStream).`);
    return send(res, 200, { ok: true });
  }
  throw new HttpError(404, "Not found");
}

function serveStatic(res: ServerResponse, pathname: string): boolean {
  const rel = pathname === "/" ? "index.html" : pathname.slice(1);
  const file = path.resolve(PUBLIC_DIR, rel);
  if (!file.startsWith(PUBLIC_DIR + path.sep) || !existsSync(file) || !statSync(file).isFile()) return false;
  res.writeHead(200, {
    "Content-Type": TYPES[path.extname(file)] ?? "application/octet-stream",
    "X-Content-Type-Options": "nosniff",
    "Content-Security-Policy": "default-src 'self'; img-src 'self' data:; style-src 'self'; script-src 'self'; connect-src 'self'",
    "Referrer-Policy": "no-referrer",
  });
  createReadStream(file).pipe(res);
  return true;
}

export function startHttp(ctx: Ctx, onListening?: (port: number) => void): http.Server {
  // SRT ports other channels already use, so the dashboard can warn about clashes.
  portsOf = (ch) => ctx.channels.channels.filter((c) => c !== ch && c.vod.settings.enabled).map((c) => c.vod.settings.ingest.port);
  const server = http.createServer(async (req, res) => {
    const url = new URL(req.url ?? "/", "http://localhost");
    try {
      if (req.method === "OPTIONS" && url.pathname === "/api/status") {
        res.writeHead(204, { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Methods": "GET" });
        return res.end();
      }
      if (url.pathname.startsWith("/api/")) return await route(ctx, req, res, url);
      if (req.method === "GET" && serveStatic(res, url.pathname)) return;
      send(res, 404, { error: "Not found" });
    } catch (err) {
      const status = err instanceof HttpError ? err.status : 500;
      if (status === 500) log.error((err as Error).stack ?? String(err));
      send(res, status, { error: status === 500 ? "Server error" : (err as Error).message });
    }
  });
  server.listen(ctx.env.port, ctx.env.host, () => {
    // Port 0 asks for any free port.
    const { port } = server.address() as AddressInfo;
    log.info(`Dashboard on http://${ctx.env.host}:${port}`);
    onListening?.(port);
  });
  return server;
}

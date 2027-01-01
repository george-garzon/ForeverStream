import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import type { Account, Action, Channel, First, Library, Plan, Report, Status } from "./hosted";
import { isOn } from "./features";

/**
 * Lets a signed-in customer run their own hosted ForeverStream server from the website.
 *
 * The website holds each server's admin token, which can do anything there. So nothing is passed through:
 * every request is one of the few below, and every answer is copied field by field. Tokens, server
 * addresses, stream keys, file paths and server error text stay here.
 */
export interface Host {
  url: string;
  token: string;
  /** Ids or short names of this customer's channels, when several customers share a server. Leave out for all. */
  channels?: string[];
  plan?: Plan;
}
export interface Answer { status: number; body: unknown }

const ID = /^[a-z0-9-]{1,64}$/;
const VIDEO = /^[a-f0-9]{12}$/;
const RANGES = ["24h", "7d", "30d", "90d"];
const fail = (status: number, error: string): Answer => ({ status, body: { error } });
const OK: Answer = { status: 200, body: { ok: true } };

/** The server that belongs to an account, from DATA_DIR/hosts.json. Read each time, so adding a customer needs no restart. */
/** The server a hosted customer runs, from hosts.json. None while the HOSTED_DASHBOARD feature is switched off. */
export function hostFor(email: string): Host | null {
  if (!isOn("HOSTED_DASHBOARD")) return null;
  const dir = process.env.DATA_DIR || path.join(/* turbopackIgnore: true */ process.cwd(), "data");
  const file = path.join(/* turbopackIgnore: true */ dir, "hosts.json");
  if (!existsSync(file)) return null;
  try {
    const all = JSON.parse(readFileSync(file, "utf8")) as Record<string, Host>;
    const host = Object.entries(all).find(([key]) => key.trim().toLowerCase() === email)?.[1];
    if (!host) return null;
    if (!/^https?:\/\//.test(host.url) || !host.token) throw new Error("an entry needs a url and a token");
    // A mistyped list must not open every channel on a shared server.
    if (host.channels !== undefined && !Array.isArray(host.channels)) throw new Error("channels must be a list");
    return host;
  } catch (err) {
    console.error(`[hosting] hosts.json can't be used: ${(err as Error).message}`);
    return null;
  }
}

class Unreachable extends Error {}
class Refused extends Error {
  status: number;
  constructor(status: number) {
    super(`The server answered ${status}`);
    this.status = status;
  }
}

async function call(host: Host, method: string, route: string, body?: object): Promise<any> {
  let res: Response;
  try {
    res = await fetch(host.url.replace(/\/+$/, "") + route, {
      method,
      headers: { Authorization: `Bearer ${host.token}`, ...(body ? { "Content-Type": "application/json" } : {}) },
      body: body ? JSON.stringify(body) : undefined,
      redirect: "error", // never carry the token to another address
      cache: "no-store",
      signal: AbortSignal.timeout(10_000),
    });
  } catch (err) {
    throw new Unreachable((err as Error).message);
  }
  if (!res.ok) throw new Refused(res.status);
  return res.json().catch(() => { throw new Unreachable("not JSON"); });
}

async function channelsOf(host: Host): Promise<Channel[]> {
  const { channels } = await call(host, "GET", "/api/channels");
  return channels
    .filter((c: any) => !host.channels || host.channels.includes(c.id) || host.channels.includes(c.slug))
    .map((c: any) => ({ id: c.id, name: c.name, state: c.state, viewers: typeof c.viewers === "number" ? c.viewers : null }));
}

/** GET /api/hosted, /api/hosted/<channel>/status, /library and /report. */
export async function read(host: Host, parts: string[], range: string): Promise<Answer> {
  return guard(async () => {
    const channels = await channelsOf(host);
    if (!parts.length) return { status: 200, body: { channels, plan: host.plan ?? {} } satisfies Account };
    const [id, what, ...rest] = parts;
    if (rest.length || !ID.test(id) || !channels.some((c) => c.id === id)) return fail(404, "Not found");
    const base = `/api/channels/${id}`;
    if (what === "status") {
      const s = await call(host, "GET", `${base}/status`);
      const now = s.nowPlaying;
      return { status: 200, body: {
        state: s.state,
        watchUrl: typeof s.watchUrl === "string" && /^https?:\/\//.test(s.watchUrl) ? s.watchUrl : null,
        now: now ? { id: now.id, title: now.title, isLive: !!now.isLive, positionSec: now.positionSec, durationSec: now.durationSec } : null,
        next: s.upNext?.title ?? null,
        destinations: s.destinations.map((d: any) => ({ name: d.name, platform: d.platform })),
      } satisfies Status };
    }
    if (what === "library") {
      const l = await call(host, "GET", `${base}/library`);
      return { status: 200, body: {
        videos: l.items.map((i: any) => ({ id: i.id, title: i.title, durationSec: i.durationSec, date: i.originalDate ?? null, plays: i.plays, enabled: i.enabled, problem: !!i.error })),
        queue: l.queue,
      } satisfies Library };
    }
    if (what === "report") {
      if (!RANGES.includes(range)) return fail(400, "Choose a time range from the list.");
      const r = await call(host, "GET", `${base}/analytics?range=${range}`);
      const t = r.totals;
      return { status: 200, body: {
        step: r.step === "hour" ? 1 : 24,
        points: r.points.map((p: any) => ({ t: Date.parse(p.t), onAirHours: p.onAirHours, avgViewers: p.avgViewers, peakViewers: p.peakViewers, chatMessages: p.chatMessages })),
        totals: { onAirHours: t.onAirHours, uptimePct: t.uptimePct, avgViewers: t.avgViewers, peakViewers: t.peakViewers, viewerHours: t.viewerHours, chatMessages: t.chatMessages },
        topItems: r.topItems.map((i: any) => ({ title: i.title ?? "Removed video", airHours: i.airHours })),
        hasViewerData: !!r.hasViewerData,
      } satisfies Report };
    }
    return fail(404, "Not found");
  });
}

/** The first view's data. Gives up quickly: a slow server must not hold up the page, which asks again by itself. */
export async function first(host: Host, limitMs = 1500): Promise<First | null> {
  const load = async (): Promise<First | null> => {
    const answer = await read(host, [], "");
    if (answer.status !== 200) return null;
    const account = answer.body as Account;
    const id = account.channels[0]?.id;
    const status = id ? await read(host, [id, "status"], "") : null;
    return { account, status: status?.status === 200 ? { id, at: Date.now(), data: status.body as Status } : null };
  };
  let timer: NodeJS.Timeout | undefined;
  const late = new Promise<null>((resolve) => { timer = setTimeout(resolve, limitMs, null); });
  return Promise.race([load(), late]).finally(() => clearTimeout(timer));
}

/** POST /api/hosted/<channel> with { action, video?, index? }. */
export async function act(host: Host, parts: string[], body: Record<string, unknown>): Promise<Answer> {
  const [id, ...rest] = parts;
  if (!id || rest.length || !ID.test(id)) return fail(404, "Not found");
  const action = body.action as Action;
  const video = typeof body.video === "string" && VIDEO.test(body.video) ? body.video : null;
  return guard(async () => {
    if (!(await channelsOf(host)).some((c) => c.id === id)) return fail(404, "Not found");
    const base = `/api/channels/${id}`;
    if (action === "start" || action === "stop" || action === "skip") {
      await call(host, "POST", `${base}/control/${action}`);
      return OK;
    }
    if (!video) return fail(400, "That can't be done from here.");
    if (action === "play-next") await call(host, "POST", `${base}/queue`, { id: video });
    else if (action === "enable" || action === "disable") await call(host, "PATCH", `${base}/library/${video}`, { enabled: action === "enable" });
    else if (action === "unqueue") {
      // The queue moves on by itself, so make sure this place still holds the video the customer saw.
      const { queue } = await call(host, "GET", `${base}/library`);
      const index = Number.isInteger(body.index) ? (body.index as number) : -1;
      if (queue[index] !== video) return fail(409, "The queue just changed. Try again.");
      await call(host, "DELETE", `${base}/queue/${index}`);
    } else return fail(400, "That can't be done from here.");
    return OK;
  }, action === "start" ? "The channel couldn't start. It needs at least one video turned on and a streaming platform." : undefined);
}

async function guard(run: () => Promise<Answer>, refused = "Your server couldn't do that. Try again in a minute."): Promise<Answer> {
  try {
    return await run();
  } catch (err) {
    if (err instanceof Refused) {
      // 401 and 403 mean our token is wrong: that is ours to fix, not a sign the customer is logged out.
      if (err.status === 401 || err.status === 403 || err.status >= 500) console.error(`[hosting] ${err.message}`);
      if (err.status === 401 || err.status === 403) return fail(502, "We can't reach your server right now. We'll keep trying.");
      return fail(err.status === 404 ? 404 : 409, err.status === 404 ? "Not found" : refused);
    }
    console.error(`[hosting] ${(err as Error).message}`);
    return fail(502, "We can't reach your server right now. We'll keep trying.");
  }
}

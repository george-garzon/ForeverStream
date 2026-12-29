import { EventEmitter } from "node:events";
import tls from "node:tls";
import { logger } from "./log.js";

const log = logger("twitch");

export interface ChatMessage {
  user: string;
  text: string;
  isMod: boolean;
}

/** Minimal Twitch chat (IRC over TLS) client: join one channel, read and send messages. */
export class TwitchChat extends EventEmitter {
  private socket: tls.TLSSocket | null = null;
  private buffer = "";
  private closed = true;
  private reconnectMs = 2000;
  private sendQueue: string[] = [];
  private sendTimer: NodeJS.Timeout | null = null;

  constructor(private login: string, private token: string, private channel: string) {
    super();
  }

  connect(): void {
    this.closed = false;
    const socket = tls.connect(6697, "irc.chat.twitch.tv", { servername: "irc.chat.twitch.tv" });
    this.socket = socket;
    socket.setEncoding("utf8");
    socket.on("secureConnect", () => {
      const pass = this.token.startsWith("oauth:") ? this.token : `oauth:${this.token}`;
      this.raw("CAP REQ :twitch.tv/tags twitch.tv/commands");
      this.raw(`PASS ${pass}`);
      this.raw(`NICK ${this.login.toLowerCase()}`);
      this.raw(`JOIN #${this.channel.toLowerCase()}`);
    });
    socket.on("data", (chunk: string) => {
      this.buffer += chunk;
      let idx: number;
      while ((idx = this.buffer.indexOf("\r\n")) >= 0) {
        const line = this.buffer.slice(0, idx);
        this.buffer = this.buffer.slice(idx + 2);
        this.handle(line);
      }
    });
    socket.on("error", (err) => log.warn(`Chat connection error: ${err.message}`));
    socket.on("close", () => {
      this.socket = null;
      if (this.closed) return;
      log.warn(`Chat disconnected, reconnecting in ${this.reconnectMs / 1000}s`);
      setTimeout(() => !this.closed && this.connect(), this.reconnectMs);
      this.reconnectMs = Math.min(this.reconnectMs * 2, 60_000);
    });
  }

  close(): void {
    this.closed = true;
    this.socket?.end();
    if (this.sendTimer) clearInterval(this.sendTimer);
    this.sendTimer = null;
  }

  /** Queue a chat message. Sent at most one per 1.5s to stay under Twitch rate limits. */
  say(text: string): void {
    const clean = text.replace(/[\r\n]+/g, " ").slice(0, 480);
    if (!clean) return;
    // A busy chat can ask faster than Twitch lets us answer; drop extras instead of queueing without end.
    if (this.sendQueue.length >= 20) return;
    this.sendQueue.push(clean);
    if (!this.sendTimer) {
      this.sendTimer = setInterval(() => {
        const next = this.sendQueue.shift();
        if (next && this.socket) this.raw(`PRIVMSG #${this.channel.toLowerCase()} :${next}`);
        if (!this.sendQueue.length && this.sendTimer) {
          clearInterval(this.sendTimer);
          this.sendTimer = null;
        }
      }, 1500);
    }
  }

  private raw(line: string): void {
    this.socket?.write(line + "\r\n");
  }

  private handle(line: string): void {
    if (line.startsWith("PING")) {
      this.raw(line.replace("PING", "PONG"));
      return;
    }
    let rest = line;
    let tags: Record<string, string> = {};
    if (rest.startsWith("@")) {
      const sp = rest.indexOf(" ");
      tags = Object.fromEntries(rest.slice(1, sp).split(";").map((kv) => kv.split("=") as [string, string]));
      rest = rest.slice(sp + 1);
    }
    const m = /^:([^!]+)![^ ]+ PRIVMSG #[^ ]+ :(.*)$/.exec(rest);
    if (m) {
      const badges = tags.badges ?? "";
      this.emit("message", {
        user: tags["display-name"] || m[1],
        text: m[2],
        isMod: tags.mod === "1" || badges.includes("broadcaster"),
      } satisfies ChatMessage);
      return;
    }
    if (/ 001 /.test(rest)) {
      this.reconnectMs = 2000;
      log.info(`Connected to chat as ${this.login}`);
    } else if (/NOTICE \* :Login authentication failed/.test(rest) || /Improperly formatted auth/.test(rest)) {
      log.error("Twitch rejected the chat token. Check the OAuth token in Settings.");
      this.close();
    }
  }
}

export interface LiveStatus {
  live: boolean;
  title: string;
  game: string;
  startedAt: string | null;
  viewers: number;
  checkedAt: string;
}

/** Twitch Helix API helpers. */
export class Helix {
  private userIds = new Map<string, string>();

  constructor(private clientId: string, private token: string) {}

  private async req(method: string, path: string, body?: unknown): Promise<any> {
    const res = await fetch(`https://api.twitch.tv/helix${path}`, {
      method,
      headers: {
        "Client-Id": this.clientId,
        Authorization: `Bearer ${this.token.replace(/^oauth:/, "")}`,
        ...(body ? { "Content-Type": "application/json" } : {}),
      },
      body: body ? JSON.stringify(body) : undefined,
      signal: AbortSignal.timeout(15_000),
    });
    if (!res.ok) throw new Error(`Twitch API ${res.status}: ${(await res.text()).slice(0, 200)}`);
    return res.status === 204 ? null : res.json();
  }

  async userId(login: string): Promise<string> {
    const key = login.toLowerCase();
    const cached = this.userIds.get(key);
    if (cached) return cached;
    const data = await this.req("GET", `/users?login=${encodeURIComponent(key)}`);
    const id = data?.data?.[0]?.id;
    if (!id) throw new Error(`No Twitch user called ${login}`);
    this.userIds.set(key, id);
    return id;
  }

  async liveStatus(login: string): Promise<LiveStatus> {
    const data = await this.req("GET", `/streams?user_login=${encodeURIComponent(login.toLowerCase())}`);
    const s = data?.data?.[0];
    return {
      live: !!s && s.type === "live",
      title: s?.title ?? "",
      game: s?.game_name ?? "",
      startedAt: s?.started_at ?? null,
      viewers: typeof s?.viewer_count === "number" ? s.viewer_count : 0,
      checkedAt: new Date().toISOString(),
    };
  }

  /** Only works for the account the token belongs to, with channel:read:stream_key. */
  async streamKey(userId: string): Promise<string> {
    const key = (await this.req("GET", `/streams/key?broadcaster_id=${encodeURIComponent(userId)}`))?.data?.[0]?.stream_key;
    if (typeof key !== "string" || !key) throw new Error("Twitch sent no stream key");
    return key;
  }

  async setTitle(login: string, title: string): Promise<void> {
    const id = await this.userId(login);
    await this.req("PATCH", `/channels?broadcaster_id=${id}`, { title: title.slice(0, 140) });
  }
}

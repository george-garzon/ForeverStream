import http, { type IncomingMessage, type ServerResponse } from "node:http";
import https from "node:https";
import { logger } from "./log.js";

const log = logger("clipper");

/**
 * Talks to the optional auto clips service (apps/clipper). The browser never reaches it directly:
 * this server checks who is signed in, then forwards with the shared CLIPPER_TOKEN.
 */
export class ClipperClient {
  private base: URL | null;

  constructor(url = process.env.CLIPPER_URL ?? "", private token = process.env.CLIPPER_TOKEN ?? "") {
    this.base = url ? new URL(url) : null;
    if (this.base && !token) log.warn("CLIPPER_URL is set but CLIPPER_TOKEN is empty, so auto clips is off");
  }

  get configured(): boolean {
    return !!this.base && !!this.token;
  }

  private target(path: string): URL {
    return new URL(path, this.base!);
  }

  async json(method: string, path: string, body?: unknown): Promise<{ status: number; data: any }> {
    const res = await fetch(this.target(path), {
      method,
      headers: { "X-Clipper-Token": this.token, ...(body !== undefined ? { "Content-Type": "application/json" } : {}) },
      body: body !== undefined ? JSON.stringify(body) : undefined,
      signal: AbortSignal.timeout(60_000),
    });
    const data = await res.json().catch(() => ({ error: `Clipper answered ${res.status}` }));
    return { status: res.status, data };
  }

  /** Stream a clip or image back to the browser, passing Range through so the video player can seek. */
  pipe(req: IncomingMessage, res: ServerResponse, path: string): void {
    const url = this.target(path);
    const lib = url.protocol === "https:" ? https : http;
    const headers: Record<string, string> = { "X-Clipper-Token": this.token };
    if (req.headers.range) headers.Range = String(req.headers.range);
    const upstream = lib.request(url, { method: "GET", headers }, (up) => {
      const pass: Record<string, string> = { "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff" };
      for (const h of ["content-type", "content-length", "content-range", "accept-ranges"]) {
        const v = up.headers[h];
        if (typeof v === "string") pass[h] = v;
      }
      res.writeHead(up.statusCode ?? 502, pass);
      up.pipe(res);
    });
    upstream.on("error", (err) => {
      if (!res.headersSent) res.writeHead(502, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ error: `Couldn't reach the clipper: ${err.message}` }));
    });
    req.on("close", () => upstream.destroy());
    upstream.end();
  }
}

export const clipper = new ClipperClient();

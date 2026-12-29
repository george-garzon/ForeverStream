// Runs the ForeverStream server in a background process and talks to its API.
import { app, utilityProcess } from "electron";
import { randomBytes } from "node:crypto";
import { createWriteStream, mkdirSync, renameSync, statSync } from "node:fs";
import net from "node:net";
import path from "node:path";

/** Kept the same between starts when it's free, so the browser extension can find the status feed. */
const PREFERRED_PORT = 8420;

function portFree(port) {
  return new Promise((resolve) => {
    const probe = net.createServer();
    probe.once("error", () => resolve(false));
    probe.listen(port, "127.0.0.1", () => probe.close(() => resolve(true)));
  });
}

function openLog(dir) {
  mkdirSync(dir, { recursive: true });
  const file = path.join(dir, "server.log");
  try {
    if (statSync(file).size > 5_000_000) renameSync(file, path.join(dir, "server.old.log"));
  } catch { /* first start */ }
  return createWriteStream(file, { flags: "a" });
}

/**
 * Client ID of ForeverStream's application at dev.twitch.tv/console, for "Sign in with Twitch". It isn't a secret.
 * The application's client type must be Public. While this is empty, the app hides the button.
 */
const TWITCH_CLIENT_ID = "";

export class Server {
  /** A new token every start. It stays in the main process and is added to the window's requests there. */
  token = randomBytes(32).toString("base64url");
  base = "";
  child = null;
  stopping = false;

  constructor({ entry, dataDir, mediaDir, ffmpegDir, ytdlp, onExit }) {
    Object.assign(this, { entry, dataDir, mediaDir, ffmpegDir, ytdlp, onExit });
  }

  async start() {
    const env = { ...process.env };
    // Settings meant for a self-hosted server on the same PC don't apply here.
    for (const k of ["OWNER_EMAIL", "SMTP_URL", "MAIL_FROM", "COOKIE_SECURE", "CLIPPER_URL", "CLIPPER_TOKEN", "ALLOW_FILE_DESTINATIONS"]) delete env[k];
    const pathKey = Object.keys(env).find((k) => k.toLowerCase() === "path") ?? "Path";
    const exe = process.platform === "win32" ? ".exe" : "";
    Object.assign(env, {
      FOREVERSTREAM_DESKTOP: "1",
      TWITCH_CLIENT_ID: process.env.TWITCH_CLIENT_ID || TWITCH_CLIENT_ID,
      ADMIN_TOKEN: this.token,
      HOST: "127.0.0.1",
      PORT: String((await portFree(PREFERRED_PORT)) ? PREFERRED_PORT : 0),
      DATA_DIR: this.dataDir,
      MEDIA_DIR: this.mediaDir,
      FFMPEG_PATH: path.join(this.ffmpegDir, `ffmpeg${exe}`),
      FFPROBE_PATH: path.join(this.ffmpegDir, `ffprobe${exe}`),
      YTDLP_PATH: this.ytdlp,
      YTDLP_ELECTRON: app.getPath("exe"),
      // yt-dlp looks for ffmpeg here when it joins video and audio.
      [pathKey]: `${this.ffmpegDir}${path.delimiter}${env[pathKey] ?? ""}`,
    });
    const child = utilityProcess.fork(this.entry, [], { env, cwd: this.dataDir, stdio: "pipe", serviceName: "ForeverStream server" });
    this.child = child;
    const log = openLog(path.join(app.getPath("userData"), "logs"));
    child.stdout.pipe(log, { end: false });
    child.stderr.pipe(log, { end: false });
    await new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error("The server took too long to start")), 30_000);
      child.on("message", (m) => {
        if (m?.type !== "ready") return;
        clearTimeout(timer);
        this.base = `http://127.0.0.1:${m.port}`;
        resolve();
      });
      child.once("exit", (code) => {
        clearTimeout(timer);
        log.end();
        this.child = null;
        const wasReady = this.base !== "";
        this.base = "";
        reject(new Error(`The server stopped (exit ${code})`));
        if (wasReady && !this.stopping) this.onExit();
      });
    });
  }

  async api(method, route) {
    const res = await fetch(this.base + route, { method, headers: { Authorization: `Bearer ${this.token}` } });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || `Request failed (${res.status})`);
    return data;
  }

  /** Saves every channel's place in its video, then stops. */
  async stop() {
    this.stopping = true;
    const child = this.child;
    if (!child) return;
    const exited = new Promise((resolve) => child.once("exit", resolve));
    child.postMessage({ type: "shutdown" });
    const timer = setTimeout(() => child.kill(), 5000);
    await exited;
    clearTimeout(timer);
  }
}

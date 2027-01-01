import { ChannelManager } from "./channels.js";
import { loadEnv } from "./config.js";
import { features } from "./features.js";
import { startHttp } from "./http.js";
import { logger } from "./log.js";
import { Mailer } from "./mailer.js";
import { normalizeEmail, UserStore } from "./users.js";

const log = logger("main");

/** Set when the desktop app runs the server. Windows has no SIGTERM, so the app asks for a clean stop with a message. */
interface ParentPort {
  postMessage(message: unknown): void;
  on(event: "message", listener: (e: { data: unknown }) => void): void;
}
const parentPort = (process as unknown as { parentPort?: ParentPort }).parentPort;
const WATCH_MS = 60_000;

// A bug in one channel must not take every channel off air.
process.on("unhandledRejection", (err) => log.error(`Unhandled error: ${(err as Error)?.stack ?? String(err)}`));

async function main(): Promise<void> {
  const env = loadEnv();
  const off = Object.entries(features()).filter(([, on]) => !on).map(([name]) => name);
  if (off.length) log.info(`Features switched off: ${off.join(", ")} (set FEATURE_<NAME>=true to turn one on)`);
  const channels = new ChannelManager(env);
  await channels.load();

  const users = new UserStore(env.dataDir);
  users.ensureOwner(normalizeEmail(process.env.OWNER_EMAIL ?? ""));
  const mailer = new Mailer(process.env.SMTP_URL ?? "", process.env.MAIL_FROM ?? "ForeverStream <no-reply@localhost>");
  void mailer.verify();

  setInterval(() => channels.channels.forEach((c) => c.tick()), 10_000).unref();

  if (env.desktop) setInterval(() => channels.channels.forEach((c) => void c.watch()), WATCH_MS).unref();

  startHttp({ env, channels, users, mailer }, (port) => parentPort?.postMessage({ type: "ready", port }));
  log.info(`${channels.channels.length} channel(s): ${channels.channels.map((c) => c.meta.slug).join(", ")}`);
  if (users.users.length === 0 && !env.desktop) {
    log.warn("No dashboard accounts yet. Sign in with the admin token, then add people on the Team tab, or set OWNER_EMAIL.");
  }

  const shutdown = () => {
    log.info("Shutting down");
    channels.channels.forEach((c) => c.shutdown());
    setTimeout(() => process.exit(0), 500);
  };
  process.on("SIGINT", shutdown);
  process.on("SIGTERM", shutdown);
  parentPort?.on("message", (e) => {
    if ((e.data as { type?: string } | null)?.type === "shutdown") shutdown();
  });
}

main().catch((err) => {
  log.error((err as Error).stack ?? String(err));
  process.exit(1);
});

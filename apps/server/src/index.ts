import { ChannelManager } from "./channels.js";
import { loadEnv } from "./config.js";
import { startHttp } from "./http.js";
import { logger } from "./log.js";
import { Mailer } from "./mailer.js";
import { normalizeEmail, UserStore } from "./users.js";

const log = logger("main");

// A bug in one channel must not take every channel off air.
process.on("unhandledRejection", (err) => log.error(`Unhandled error: ${(err as Error)?.stack ?? String(err)}`));

async function main(): Promise<void> {
  const env = loadEnv();
  const channels = new ChannelManager(env);
  await channels.load();

  const users = new UserStore(env.dataDir);
  users.ensureOwner(normalizeEmail(process.env.OWNER_EMAIL ?? ""));
  const mailer = new Mailer(process.env.SMTP_URL ?? "", process.env.MAIL_FROM ?? "ForeverStream <no-reply@localhost>");
  void mailer.verify();

  setInterval(() => channels.channels.forEach((c) => c.tick()), 10_000).unref();

  startHttp({ env, channels, users, mailer });
  log.info(`${channels.channels.length} channel(s): ${channels.channels.map((c) => c.meta.slug).join(", ")}`);
  if (users.users.length === 0) {
    log.warn("No dashboard accounts yet. Sign in with the admin token, then add people on the Team tab, or set OWNER_EMAIL.");
  }

  const shutdown = () => {
    log.info("Shutting down");
    channels.channels.forEach((c) => c.shutdown());
    setTimeout(() => process.exit(0), 500);
  };
  process.on("SIGINT", shutdown);
  process.on("SIGTERM", shutdown);
}

main().catch((err) => {
  log.error((err as Error).stack ?? String(err));
  process.exit(1);
});

import { Analytics } from "./analytics.js";
import { loadEnv, SettingsStore } from "./config.js";
import { Community } from "./community.js";
import { startHttp } from "./http.js";
import { Library } from "./library.js";
import { logger } from "./log.js";
import { Playlist } from "./playlist.js";
import { Mailer } from "./mailer.js";
import { Streamer } from "./streamer.js";
import { normalizeEmail, UserStore } from "./users.js";

const log = logger("main");

async function main(): Promise<void> {
  const env = loadEnv();
  const settings = new SettingsStore(env.dataDir);
  const library = new Library(env);
  const playlist = new Playlist(library, env.dataDir, () => settings.settings.playback.order, () => settings.settings.playback.repeatGap);
  const streamer = new Streamer(env, library, playlist, () => settings.settings);
  const analytics = new Analytics(env.dataDir);
  const community = new Community(() => settings.settings, streamer, playlist, analytics);
  const users = new UserStore(env.dataDir);
  users.ensureOwner(normalizeEmail(process.env.OWNER_EMAIL ?? ""));
  const mailer = new Mailer(process.env.SMTP_URL ?? "", process.env.MAIL_FROM ?? "ForeverStream <no-reply@localhost>");
  void mailer.verify();

  streamer.on("item", (now: { isStinger: boolean }) => !now.isStinger && analytics.count("plays"));
  streamer.on("restart", () => analytics.count("restarts"));
  streamer.on("failure", () => analytics.count("errors"));
  setInterval(() => {
    if (streamer.state === "on-air") analytics.onAir(10, streamer.now && !streamer.now.isStinger ? streamer.now.item.id : null);
  }, 10_000).unref();

  settings.onChange((next, prev) => {
    community.configure();
    if (next.playback.order !== prev.playback.order) playlist.rebuild();
    const destsChanged = JSON.stringify(next.destinations) !== JSON.stringify(prev.destinations);
    const outputChanged = JSON.stringify({ ...next.output, restartAfterHours: 0 }) !== JSON.stringify({ ...prev.output, restartAfterHours: 0 });
    if ((destsChanged || outputChanged) && streamer.state !== "stopped") {
      void streamer.restart("output settings changed", 2);
    }
  });

  await library.scan();
  community.configure();
  startHttp({ env, settings, library, playlist, streamer, community, users, mailer, analytics });
  if (users.users.length === 0) {
    log.warn("No dashboard accounts yet. Sign in with the admin token, then add people on the Team tab, or set OWNER_EMAIL.");
  }

  if (settings.settings.autoStart) {
    streamer.start().catch((err) => log.warn(`Auto start skipped: ${(err as Error).message}`));
  }

  const shutdown = () => {
    log.info("Shutting down");
    streamer.stop();
    analytics.flush();
    community.chat?.close();
    setTimeout(() => process.exit(0), 500);
  };
  process.on("SIGINT", shutdown);
  process.on("SIGTERM", shutdown);
}

main().catch((err) => {
  log.error((err as Error).stack ?? String(err));
  process.exit(1);
});

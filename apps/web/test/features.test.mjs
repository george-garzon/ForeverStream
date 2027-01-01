// Feature switches on the website: the same names and defaults as the server, and the same rules for reading them.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { SHARED_FEATURES, SITE_FEATURES, readFeatures, anyOn } from "../app/features.ts";

const here = path.dirname(fileURLToPath(import.meta.url));

test("the website knows every server feature, with the same default", () => {
  const src = readFileSync(path.join(here, "../../server/src/features.ts"), "utf8");
  const server = Object.fromEntries([...src.matchAll(/^\s+([A-Z_]+): \{ on: (true|false),/gm)].map((m) => [m[1], m[2] === "true"]));
  assert.ok(Object.keys(server).length >= 10, "read the server's list");
  assert.deepEqual(SHARED_FEATURES, server);
  for (const key of Object.keys(SITE_FEATURES)) assert.ok(!(key in server), `${key} is only on the website`);
});

test("defaults keep the site as it was: accounts and the sales form closed, the chat bot and auto clips off", () => {
  const f = readFeatures({});
  assert.equal(f.ACCOUNTS, false);
  assert.equal(f.SALES_FORM, false);
  assert.equal(f.HOSTED_DASHBOARD, true);
  assert.equal(f.CHANNEL_PAGES, true);
  assert.equal(f.CHAT_BOT, false);
  assert.equal(f.AUTO_CLIPS, false);
  assert.equal(f.SCHEDULE, true);
});

test("FEATURE_<NAME> wins over FEATURES_OFF and FEATURES_ON, and names are forgiving", () => {
  const f = readFeatures({ FEATURE_ACCOUNTS: "yes", FEATURES_OFF: "accounts, live-alerts", FEATURES_ON: "chat_bot", FEATURE_ANALYTICS: "0", FEATURE_TEAM: "what" });
  assert.equal(f.ACCOUNTS, true);
  assert.equal(f.LIVE_ALERTS, false);
  assert.equal(f.CHAT_BOT, true);
  assert.equal(f.ANALYTICS, false);
  assert.equal(f.TEAM, true, "a value it can't read keeps the default");
  assert.equal(anyOn(["LIVE_ALERTS", "CHAT_BOT"], f), true);
  assert.equal(anyOn(["LIVE_ALERTS", "ANALYTICS"], f), false);
});

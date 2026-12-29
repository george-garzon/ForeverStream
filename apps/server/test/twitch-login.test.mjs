import { test, afterEach } from "node:test";
import assert from "node:assert/strict";
import { existsSync, mkdtempSync, readFileSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

const { SettingsStore } = await import("../dist/config.js");
const { TwitchLogin, withTwitchKey } = await import("../dist/twitch-login.js");
const { startHttp } = await import("../dist/http.js");

const realFetch = globalThis.fetch;
const open = [];
afterEach(() => { globalThis.fetch = realFetch; while (open.length) open.pop().close(); });

/** A stand-in for Twitch. `over` replaces the answer for a route. */
function fakeTwitch(over = {}) {
  const calls = [];
  const answers = {
    "/oauth2/device": () => [200, { device_code: "dev1", expires_in: 1800, interval: 0.001, user_code: "ABCDEFGH", verification_uri: "https://www.twitch.tv/activate?device-code=ABCDEFGH" }],
    "/oauth2/token": () => [200, { access_token: "at1", refresh_token: "rt1", expires_in: 14400 }],
    "/oauth2/validate": () => [200, { login: "myreruns", user_id: "42" }],
    "/oauth2/revoke": () => [200, {}],
    "/helix/streams/key": () => [200, { data: [{ stream_key: "live_42_new" }] }],
    ...over,
  };
  globalThis.fetch = async (input, init = {}) => {
    const url = new URL(input);
    if (!url.hostname.endsWith("twitch.tv")) return realFetch(input, init);
    const form = Object.fromEntries(init.body instanceof URLSearchParams ? init.body : []);
    calls.push({ path: url.pathname, form, headers: init.headers ?? {} });
    const [status, body] = await answers[url.pathname](form);
    return new Response(JSON.stringify(body), { status });
  };
  return calls;
}
function setup(dir = mkdtempSync(path.join(tmpdir(), "fs-twitch-")), clientId = "cid") {
  const store = new SettingsStore(dir);
  const login = new TwitchLogin(dir, store, clientId);
  open.push(login);
  return { dir, store, login, file: path.join(dir, "twitch-login.json") };
}
async function until(fn) {
  for (let i = 0; i < 400; i++) {
    if (fn()) return;
    await new Promise((r) => setTimeout(r, 10));
  }
  assert.fail("timed out");
}
async function signedIn(over) {
  const calls = fakeTwitch(over);
  const s = setup();
  await s.login.begin();
  await until(() => s.login.status().account);
  return { ...s, calls };
}

test("sign-in waits for approval, then fills in the stream key and Twitch settings", async () => {
  let polls = 0;
  const { login, store, calls, file } = await signedIn({
    "/oauth2/token": () => ++polls < 2 ? [400, { message: "authorization_pending" }] : [200, { access_token: "at1", refresh_token: "rt1", expires_in: 14400 }],
  });
  assert.equal(polls, 2);
  assert.deepEqual(login.status(), { available: true, account: "myreruns", pending: null, message: "" });
  const s = store.settings;
  assert.equal(s.twitch.enabled, true);
  assert.equal(s.twitch.rerunChannel, "myreruns");
  assert.equal(s.twitch.oauthToken, "at1");
  assert.equal(s.twitch.clientId, "cid");
  assert.equal(s.destinations.length, 1);
  assert.equal(s.destinations[0].key, "live_42_new");
  assert.equal(calls[0].form.scopes, "chat:read chat:edit channel:manage:broadcast channel:read:stream_key");
  assert.ok(calls.every((c) => !("client_secret" in c.form)));
  assert.ok(!JSON.stringify([store.redacted(), login.status()]).match(/at1|rt1|live_42/), "no secrets reach the dashboard");
  if (process.platform !== "win32") assert.equal(statSync(file).mode & 0o777, 0o600);
});

test("the key replaces the first Twitch destination and leaves the others", () => {
  const list = [{ id: "y", platform: "youtube", key: "yt" }, { id: "t", platform: "twitch", url: "rtmp://x/app", key: "old", enabled: false }];
  const out = withTwitchKey(list, "new");
  assert.deepEqual(out[0], list[0]);
  assert.deepEqual(out[1], { id: "t", platform: "twitch", url: "rtmp://x/app", key: "new", enabled: true });
});

test("without a stream key the sign-in still works and says what is missing", async () => {
  const { login, store } = await signedIn({ "/helix/streams/key": () => [403, { message: "no" }] });
  assert.match(login.status().message, /two-factor/);
  assert.equal(store.settings.destinations.length, 0);
});

test("a refused code, a cancelled sign-in and a strange address don't sign in", async () => {
  fakeTwitch({ "/oauth2/token": () => [400, { message: "invalid device code" }] });
  const a = setup();
  await a.login.begin();
  await until(() => a.login.status().message);
  assert.equal(a.login.status().pending, null);

  let release;
  const calls = fakeTwitch({ "/oauth2/token": () => new Promise((r) => (release = () => r([200, { access_token: "late", refresh_token: "r", expires_in: 9 }]))) });
  const b = setup();
  await b.login.begin();
  await until(() => release);
  b.login.cancel();
  release();
  await until(() => calls.some((c) => c.path === "/oauth2/revoke" && c.form.token === "late"));
  assert.equal(b.login.status().account, null);

  fakeTwitch({ "/oauth2/device": () => [200, { verification_uri: "https://evil.example/" }] });
  await assert.rejects(setup().login.begin(), /unexpected/);
});

test("an old token is renewed at start, and the one-time refresh token is replaced", async () => {
  const first = await signedIn({ "/oauth2/token": () => [200, { access_token: "at1", refresh_token: "rt1", expires_in: 60 }] });
  first.login.close();
  const calls = fakeTwitch({ "/oauth2/token": () => [200, { access_token: "at2", refresh_token: "rt2", expires_in: 14400 }] });
  const again = setup(first.dir);
  await Promise.all([again.login.start(), again.login.check()]);
  assert.equal(calls.length, 1, "refreshed once");
  assert.equal(calls[0].form.refresh_token, "rt1");
  assert.equal(again.store.settings.twitch.oauthToken, "at2");
  assert.equal(JSON.parse(readFileSync(first.file)).refreshToken, "rt2");
});

test("a network problem keeps the login; a rejected refresh token ends it", async () => {
  const over = { "/oauth2/token": () => [200, { access_token: "at1", refresh_token: "rt1", expires_in: 60 }] };
  const { login, store, file } = await signedIn(over);
  fakeTwitch({ "/oauth2/token": () => { throw new Error("offline"); } });
  await login.check();
  assert.equal(login.status().account, "myreruns");
  fakeTwitch({ "/oauth2/token": () => [400, { message: "Invalid refresh token" }] });
  await login.check();
  assert.equal(login.status().account, null);
  assert.match(login.status().message, /Sign in again/);
  assert.equal(store.settings.twitch.oauthToken, "");
  assert.equal(store.settings.destinations[0].key, "live_42_new", "the stream itself keeps going");
  assert.equal(existsSync(file), false);
});

test("an old settings form can't undo the login, and signing out revokes it", async () => {
  const { login, store, calls, file } = await signedIn();
  store.update(login.protect({ twitch: { oauthToken: "", clientId: "", rerunChannel: "", mainChannel: "me" } }));
  assert.equal(store.settings.twitch.oauthToken, "at1");
  assert.equal(store.settings.twitch.mainChannel, "me");
  await login.signOut();
  assert.equal(calls.at(-1).form.token, "at1");
  assert.equal(store.settings.twitch.oauthToken, "");
  assert.equal(existsSync(file), false);
});

test("the routes need a sign-in and hide the button without a Client ID", async () => {
  const { login } = setup(undefined, "");
  const ch = { twitchLogin: login, meta: { id: "c1", slug: "c1" } };
  const server = await new Promise((resolve) => {
    const s = startHttp({ env: { adminToken: "tok", port: 0, host: "127.0.0.1" }, channels: { channels: [ch], find: () => ch }, users: { userForSession: () => null }, mailer: {} }, () => resolve(s));
  });
  open.push(server);
  const url = `http://127.0.0.1:${server.address().port}/api/channels/c1/twitch-login`;
  assert.equal((await realFetch(url)).status, 401);
  const headers = { Authorization: "Bearer tok" };
  assert.equal((await (await realFetch(url, { headers })).json()).available, false);
  assert.equal((await realFetch(url, { method: "POST", headers })).status, 502);
});

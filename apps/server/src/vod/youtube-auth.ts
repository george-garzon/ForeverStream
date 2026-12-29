/**
 * Get a YouTube refresh token for the VOD uploader with your own Google OAuth client.
 *
 *   YT_CLIENT_ID=... YT_CLIENT_SECRET=... node dist/vod/youtube-auth.js
 *
 * It opens a sign-in link, waits on http://127.0.0.1:8085 for Google to send you back, and prints the
 * refresh token to paste into the dashboard's Uploads tab. Nothing is saved or sent anywhere else.
 */
import { createHash, randomBytes } from "node:crypto";
import http from "node:http";
import { SCOPE, TOKEN_URL } from "./youtube.js";

const clientId = process.env.YT_CLIENT_ID ?? "";
const clientSecret = process.env.YT_CLIENT_SECRET ?? "";
const port = Number(process.env.YT_AUTH_PORT ?? 8085);
if (!clientId || !clientSecret) {
  console.error("Set YT_CLIENT_ID and YT_CLIENT_SECRET to your Google OAuth client (type: Desktop app).");
  process.exit(1);
}

const redirect = `http://127.0.0.1:${port}/callback`;
const state = randomBytes(16).toString("hex");
const verifier = randomBytes(32).toString("base64url");
const challenge = createHash("sha256").update(verifier).digest("base64url");
const auth = new URL("https://accounts.google.com/o/oauth2/v2/auth");
auth.search = new URLSearchParams({
  client_id: clientId, redirect_uri: redirect, response_type: "code", scope: SCOPE,
  access_type: "offline", prompt: "consent", state, code_challenge: challenge, code_challenge_method: "S256",
}).toString();

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url ?? "/", redirect);
  if (url.pathname !== "/callback") return void res.writeHead(404).end();
  const finish = (msg: string, code = 0) => {
    res.writeHead(code ? 400 : 200, { "Content-Type": "text/plain; charset=utf-8" }).end(msg);
    server.close();
    if (code) process.exitCode = code;
  };
  if (url.searchParams.get("state") !== state) return finish("The sign-in didn't match. Run the helper again.", 1);
  const code = url.searchParams.get("code");
  if (!code) return finish(`Google said: ${url.searchParams.get("error") ?? "no code"}`, 1);
  const tokenRes = await fetch(TOKEN_URL, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ client_id: clientId, client_secret: clientSecret, code, code_verifier: verifier, redirect_uri: redirect, grant_type: "authorization_code" }),
  });
  const data = (await tokenRes.json().catch(() => ({}))) as { refresh_token?: string; error_description?: string };
  if (!data.refresh_token) {
    console.error(`No refresh token: ${data.error_description ?? tokenRes.status}`);
    return finish("Google didn't return a refresh token. See the terminal.", 1);
  }
  console.log("\nRefresh token (paste it into Uploads > YouTube > Refresh token):\n");
  console.log(data.refresh_token + "\n");
  finish("Done. You can close this tab and go back to the terminal.");
});
server.listen(port, "127.0.0.1", () => {
  console.log("Open this link in a browser on this computer and sign in with the YouTube account to upload to:\n");
  console.log(auth.toString() + "\n");
});

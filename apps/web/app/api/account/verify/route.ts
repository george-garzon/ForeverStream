import { cookies } from "next/headers";
import { normalizeEmail, readJson, redeemCode, reply, SESSION_COOKIE, SESSION_SECONDS, SIGNED_IN_COOKIE } from "../../../accounts";

/** Trades a code for a session. */
export async function POST(request: Request) {
  const body = await readJson(request);
  if (!body) return reply(400, "The form could not be read.");
  const email = normalizeEmail(body.email);
  const code = typeof body.code === "string" ? body.code.replace(/\s+/g, "") : "";
  const token = email && /^\d{6}$/.test(code) ? redeemCode(email, code) : null;
  if (!token) return reply(401, "That code didn't work. Check it, or ask for a new one.");

  const secure = process.env.COOKIE_SECURE === "true" || request.headers.get("x-forwarded-proto") === "https";
  const options = { path: "/", sameSite: "lax", secure, maxAge: SESSION_SECONDS } as const;
  const jar = await cookies();
  jar.set(SESSION_COOKIE, token, { ...options, httpOnly: true });
  jar.set(SIGNED_IN_COOKIE, "1", options);
  return reply(200);
}

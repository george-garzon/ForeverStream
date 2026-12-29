import nodemailer from "nodemailer";
import { allowSend, createCode, normalizeEmail, readJson, reply } from "../../../accounts";

/**
 * Emails a one-time code. Logging in with an unknown address gets an email saying so instead, and the
 * answer here is the same either way, so this can't be used to find out who has an account.
 */
export async function POST(request: Request) {
  const body = await readJson(request);
  if (!body) return reply(400, "The form could not be read.");
  const email = normalizeEmail(body.email);
  if (!email) return reply(400, "Check your email address.");

  const { SMTP_URL, SALES_EMAIL } = process.env;
  const from = process.env.MAIL_FROM || SALES_EMAIL;
  const canMail = Boolean(SMTP_URL && from);
  if (!canMail && process.env.NODE_ENV === "production") {
    console.error("[accounts] A code was not sent: set SMTP_URL and MAIL_FROM.");
    return reply(503, "Accounts aren't connected yet, so nothing was sent.");
  }
  if (!allowSend(email, request.headers.get("x-forwarded-for")?.split(",")[0].trim() ?? ""))
    return reply(429, "Too many codes requested. Wait a minute and try again.");

  const code = createCode(email, body.mode === "register");
  if (!canMail) {
    console.warn(`[accounts] SMTP_URL is not set. ${code ? `Code for ${email}: ${code}` : `${email} has no account.`}`);
    return reply(200);
  }
  try {
    await nodemailer.createTransport(SMTP_URL).sendMail({
      from,
      to: email,
      subject: code ? `${code} is your ForeverStream code` : "Logging in to ForeverStream",
      text: code
        ? `Your ForeverStream code is ${code}.\n\nIt works once and expires in 10 minutes. If you didn't ask for it, you can ignore this email.`
        : `Someone tried to log in to ForeverStream with this address, but it has no account yet.\n\nIf that was you, choose Register on the website to create one. If not, you can ignore this email.`,
    });
  } catch (err) {
    console.error(`[accounts] Could not send a code: ${(err as Error).message}`);
    return reply(502, "The email couldn't be sent. Try again in a minute.");
  }
  return reply(200);
}

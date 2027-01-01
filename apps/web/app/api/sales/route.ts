import nodemailer from "nodemailer";
import { isOn } from "../../features";
import { CHANNELS, LIMITS, PLATFORMS, QUALITY, STORAGE, TIMING } from "../../sales";

const WINDOW_MS = 10 * 60_000;
const PER_ADDRESS = 5;
const OVERALL = 60; // the address header can be forged, so there is a total limit too
let recent: { address: string; at: number }[] = [];

function limited(address: string): boolean {
  const now = Date.now();
  recent = recent.filter((r) => now - r.at < WINDOW_MS);
  if (recent.length >= OVERALL || recent.filter((r) => r.address === address).length >= PER_ADDRESS) return true;
  recent.push({ address, at: now });
  return false;
}

const reply = (status: number, error?: string) => Response.json(error ? { error } : { ok: true }, { status });

/** Emails a hosted plan enquiry to SALES_EMAIL. Needs SMTP_URL and SALES_EMAIL; MAIL_FROM is optional. */
export async function POST(request: Request) {
  if (!isOn("SALES_FORM")) return Response.json({ error: "The hosted plan form is closed. Email us instead." }, { status: 404 });
  // Asking for JSON keeps other sites from posting here with a plain form.
  if (!request.headers.get("content-type")?.startsWith("application/json")) return reply(415, "Send the form as JSON.");
  const raw = await request.text();
  if (raw.length > 10_000) return reply(413, "That message is too long.");

  let body: Record<string, unknown>;
  try {
    body = JSON.parse(raw);
    if (!body || typeof body !== "object") throw new Error();
  } catch {
    return reply(400, "The form could not be read.");
  }

  const line = (key: "name" | "email" | "channel") => String(body[key] ?? "").replace(/\s+/g, " ").trim();
  const name = line("name");
  const email = line("email");
  const channel = line("channel");
  const notes = String(body.notes ?? "").trim();
  const platforms = Array.isArray(body.platforms) ? PLATFORMS.filter((p) => (body.platforms as unknown[]).includes(p)) : [];
  const pick = (key: string, allowed: string[]) => allowed.find((a) => a === body[key]);
  const storage = pick("storage", STORAGE.map((s) => s.value));
  const channels = pick("channels", CHANNELS);
  const quality = pick("quality", QUALITY);
  const timing = pick("timing", TIMING);

  // A field people never see: anything in it came from a bot.
  if (body.website) return reply(200);
  if (!name || !channel) return reply(400, "Add your name and a link to your channel.");
  if (!/^[^\s@,;<>]+@[^\s@,;<>]+\.[^\s@,;<>]+$/.test(email)) return reply(400, "Check your email address.");
  if (!storage) return reply(400, "Pick how much storage you need.");
  if (!platforms.length) return reply(400, "Pick at least one platform.");
  if (!channels || !quality || !timing) return reply(400, "Fill in every choice.");
  if (name.length > LIMITS.name || email.length > LIMITS.email || channel.length > LIMITS.channel || notes.length > LIMITS.notes)
    return reply(400, "One of your answers is too long.");

  const { SMTP_URL, SALES_EMAIL, MAIL_FROM } = process.env;
  if (!SMTP_URL || !SALES_EMAIL) {
    console.error("[sales] An enquiry was not sent: set SMTP_URL and SALES_EMAIL.");
    return reply(503, "This form isn't connected yet, so nothing was sent.");
  }
  if (limited(request.headers.get("x-forwarded-for")?.split(",")[0].trim() ?? "")) return reply(429, "Too many tries. Wait ten minutes and send it again.");

  try {
    await nodemailer.createTransport(SMTP_URL).sendMail({
      from: MAIL_FROM || SALES_EMAIL,
      to: SALES_EMAIL,
      replyTo: { name, address: email },
      subject: `Hosted enquiry: ${name}, ${storage}`,
      text: [
        `Name: ${name}`,
        `Email: ${email}`,
        `Channel: ${channel}`,
        `Storage: ${storage}`,
        `Streams to: ${platforms.join(", ")}`,
        `24/7 channels: ${channels}`,
        `Quality: ${quality}`,
        `Start: ${timing}`,
        "",
        notes || "(no notes)",
      ].join("\n"),
    });
  } catch (err) {
    console.error(`[sales] Could not send an enquiry: ${(err as Error).message}`);
    return reply(502, "Your message couldn't be sent. Try again in a minute.");
  }
  return reply(200);
}

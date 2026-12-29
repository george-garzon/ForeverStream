import nodemailer, { type Transporter } from "nodemailer";
import { logger } from "./log.js";

const log = logger("mail");

/**
 * Sends sign-in codes. Configure with SMTP_URL (for example smtps://user:pass@smtp.example.com:465)
 * and MAIL_FROM. Without SMTP_URL, codes are written to the server log so a single-person setup
 * still works; the log is only readable by whoever runs the server.
 */
export class Mailer {
  private transport: Transporter | null = null;

  constructor(private smtpUrl: string, private from: string) {
    if (smtpUrl) this.transport = nodemailer.createTransport(smtpUrl);
  }

  get configured(): boolean {
    return this.transport !== null;
  }

  async verify(): Promise<void> {
    if (!this.transport) return;
    try {
      await this.transport.verify();
      log.info("Mail server connection works");
    } catch (err) {
      log.error(`Mail server check failed: ${(err as Error).message}`);
    }
  }

  async sendCode(to: string, code: string, channelName: string): Promise<void> {
    if (!this.transport) {
      // Printed to the process output only, never to the in-dashboard log, so other users can't read it.
      console.warn(`[mail] SMTP_URL is not set. Sign-in code for ${to}: ${code}`);
      log.warn(`SMTP_URL is not set, so the sign-in code for ${to} was printed to the server's console output`);
      return;
    }
    await this.transport.sendMail({
      from: this.from,
      to,
      subject: `${code} is your ForeverStream sign-in code`,
      text: `Your sign-in code for ${channelName} is ${code}.\n\nIt works once and expires in 10 minutes. If you didn't ask for it, you can ignore this email.`,
      html: `<div style="font-family:system-ui,sans-serif;font-size:15px;color:#141414">
<p>Your sign-in code for <strong>${escapeHtml(channelName)}</strong> is</p>
<p style="font-size:32px;letter-spacing:6px;font-weight:600;margin:16px 0">${code}</p>
<p style="color:#5e5c57">It works once and expires in 10 minutes. If you didn't ask for it, you can ignore this email.</p>
</div>`,
    });
  }
}

function escapeHtml(s: string): string {
  return s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);
}

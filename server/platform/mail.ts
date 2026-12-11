// Email from the platform modules, through the same SendGrid key and sender as MyWildflower's own mail
// (SENDGRID_API_KEY, MW_MAIL_FROM). Without a key, mail is logged (subject only) and not sent.

import { MailService } from "@sendgrid/mail";

export interface Attachment { content: string; filename: string; type: string; disposition?: "attachment" | "inline" }
export interface Mail { to: string; subject: string; text: string; html: string; attachments?: Attachment[] }

let service: MailService | null = null;
/** Tests replace this to read what would have been sent. */
export let sendMail = async (m: Mail): Promise<void> => {
  const key = process.env.SENDGRID_API_KEY;
  if (!key) { console.warn("[platform] SENDGRID_API_KEY is not set; email not sent:", m.subject); return; }
  if (!service) { service = new MailService(); service.setApiKey(key); }
  const from = process.env.MW_MAIL_FROM || "My Wildflower <admin@wildflowerschools.org>";
  await service.send({ to: m.to, from, subject: m.subject, text: m.text, html: m.html, ...(m.attachments?.length ? { attachments: m.attachments } : {}) });
};
export function setMailer(fn: (m: Mail) => Promise<void>): void { sendMail = fn; }

/** The bare address mail is sent from, for calendar invites' organizer. */
export function senderAddress(): string {
  const from = process.env.MW_MAIL_FROM || "My Wildflower <admin@wildflowerschools.org>";
  return (/<([^>]+)>/.exec(from)?.[1] ?? from).trim();
}

export const escapeHtml = (s: string) => s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);

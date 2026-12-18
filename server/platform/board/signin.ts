// Board members' sign-in. A teacher leader invites a board member by email from /board; the member
// gets a link, and following it signs them in with a board-only MyWildflower account (a MyWildflower
// user with no person record, so they are not in the network directory). People who already have a
// MyWildflower account are signed in to that account. A member can also ask for a fresh link at
// /board/sign-in. Links are single use; only a hash of each is stored.
//
// Adding someone to a board also emails them a link to confirm the address works (Matt, Dec 11 2026). Following that
// link, or an invitation or sign-in link, confirms it, and the confirmation goes on to Field Guide.

import { createHash, randomBytes, randomUUID } from "node:crypto";
import type { Request } from "express";
import { signIn } from "../auth";
import { asSystem, type Q } from "../db";
import { escapeHtml, sendMail } from "../mail";
import { enqueue, sendSoon, servesOnBoard } from "./fieldguide";
import { BoardError, cleanEmail, inviteeOf, memberForInvite, type Actor } from "./service";

const hash = (t: string) => createHash("sha256").update(t).digest("hex");
const INVITE_DAYS = 7;
const CONFIRM_DAYS = 14;
const SIGN_IN_MINUTES = 60;
const MAX_LINKS_PER_HOUR = 5;

/** The address links point at: APP_BASE_URL when set, otherwise the address the request came to. */
export function siteBase(req: Request): string {
  const set = process.env.APP_BASE_URL?.replace(/\/+$/, "");
  return set || `https://${req.hostname}`;
}

async function newToken(q: Q, email: string, boardId: string | null, purpose: "invite" | "sign_in" | "confirm"): Promise<string> {
  const token = randomBytes(24).toString("base64url");
  const ttl = purpose === "invite" ? `${INVITE_DAYS} days` : purpose === "confirm" ? `${CONFIRM_DAYS} days` : `${SIGN_IN_MINUTES} minutes`;
  await q(`INSERT INTO board_sign_in_tokens (hash, email, board_id, purpose, expires_at) VALUES ($1, $2, $3, $4, now() + $5::interval)`, [hash(token), email, boardId, purpose, ttl]);
  return token;
}

function letter(lines: { text: string; html: string }[], link: string, button: string) {
  return {
    text: [...lines.map((l) => l.text), "", `${button}: ${link}`, "", "If you weren't expecting this, you can ignore it."].join("\n"),
    html: `${lines.map((l) => `<p>${l.html}</p>`).join("")}<p><a href="${escapeHtml(link)}" style="display:inline-block;background:#137070;color:#fffdf8;padding:10px 18px;border-radius:6px;text-decoration:none;font-weight:600">${escapeHtml(button)}</a></p><p style="color:#566c66;font-size:13px">If you weren't expecting this, you can ignore it.</p>`,
  };
}

/** The invitation a board member gets: the same words for the preview (with the link masked) and the email. */
export function inviteLetter(a: Actor, m: { email: string; name: string | null; boardName: string }, base: string, link: string) {
  const inviter = a.name || a.email;
  const body = letter([
    { text: `Hello${m.name ? ` ${m.name}` : ""},`, html: `Hello${m.name ? ` ${escapeHtml(m.name)}` : ""},` },
    { text: `${inviter} has added you to the board of ${m.boardName} in MyWildflower, where the board keeps its calendar, meetings, packets, minutes and resolutions.`, html: `${escapeHtml(inviter)} has added you to the board of <strong>${escapeHtml(m.boardName)}</strong> in MyWildflower, where the board keeps its calendar, meetings, packets, minutes and resolutions.` },
    { text: `The link below signs you in. It works once and lasts ${INVITE_DAYS} days; after that, ask for a new one at ${base}/board/sign-in.`, html: `The button below signs you in. It works once and lasts ${INVITE_DAYS} days; after that, ask for a new one at <a href="${escapeHtml(base)}/board/sign-in">${escapeHtml(base)}/board/sign-in</a>.` },
  ], link, "Open the board");
  return { to: m.email, subject: `You're invited to the ${m.boardName} board`, ...body, kind: "board_invite" };
}

/** What an invitation would send, without sending it or changing anything: for the connector's preview. */
export async function invitePreview(a: Actor, boardId: string, memberId: string, base: string) {
  const m = await inviteeOf(a, boardId, memberId);
  const mail = inviteLetter(a, m, base, `${base}/board/sign-in?token=[one-time sign-in link]`);
  return { member: m, email: { to: mail.to, subject: mail.subject, text: mail.text } };
}

/** Email a board member an invitation with a sign-in link (board managers only; the web app's Invite, and the connector after its preview). */
export async function sendInvite(a: Actor, boardId: string, memberId: string, base: string) {
  const m = await memberForInvite(a, boardId, memberId);
  const token = await asSystem((q) => newToken(q, m.email, boardId, "invite"));
  const link = `${base}/board/sign-in?token=${encodeURIComponent(token)}`;
  await sendMail(inviteLetter(a, m, base, link));
  return { sent: true, email: m.email };
}

/**
 * Email a sign-in link to a board member who asks for one. The answer is the same whether or not the
 * address belongs to a board member, so the form can't be used to find out who is on a board.
 */
export async function requestLink(rawEmail: unknown, base: string): Promise<{ ok: true }> {
  let email: string;
  try { email = cleanEmail(rawEmail); } catch { throw new BoardError(400, "Enter a valid email address."); }
  const token = await asSystem(async (q) => {
    const [member] = await q(`SELECT 1 FROM board_members m JOIN board_boards b ON b.id = m.board_id
      WHERE m.email = $1 AND m.status IN ('invited', 'active') AND b.archived_at IS NULL LIMIT 1`, [email]);
    if (!member) return null;
    const [{ n }] = await q<{ n: number }>("SELECT count(*)::int AS n FROM board_sign_in_tokens WHERE email = $1 AND created_at > now() - interval '1 hour'", [email]);
    if (n >= MAX_LINKS_PER_HOUR) return null;
    return newToken(q, email, null, "sign_in");
  });
  if (token) {
    const link = `${base}/board/sign-in?token=${encodeURIComponent(token)}`;
    const body = letter([
      { text: "Here is your link to sign in to your school's board in MyWildflower.", html: "Here is your link to sign in to your school's board in MyWildflower." },
      { text: `It works once and lasts ${SIGN_IN_MINUTES} minutes.`, html: `It works once and lasts ${SIGN_IN_MINUTES} minutes.` },
    ], link, "Sign in");
    await sendMail({ to: email, subject: "Your board sign-in link", ...body, kind: "board_sign_in_link" });
  }
  return { ok: true };
}

/** The MyWildflower account for this address: the existing one, or a new board-only account. */
async function myWildflowerUser(q: Q, email: string): Promise<number> {
  const [has] = await q<{ ok: boolean }>("SELECT to_regclass('mywildflower.users') IS NOT NULL AS ok");
  if (!has?.ok) throw new BoardError(503, "Board sign-in needs MyWildflower's accounts, which aren't set up on this copy.");
  const [u] = await q<{ id: number; deleted_at: Date | null }>("SELECT id, deleted_at FROM mywildflower.users WHERE lower(email) = $1 ORDER BY deleted_at NULLS FIRST, id LIMIT 1", [email]);
  if (u && !u.deleted_at) return u.id;
  if (u) throw new BoardError(403, "The MyWildflower account for this address was closed. Ask Wildflower to reopen it.");
  const now = new Date().toISOString().replace("T", " ").replace("Z", "");
  for (let i = 0; i < 5; i++) {
    const ext = `${randomBytes(2).toString("hex")}-${randomBytes(2).toString("hex")}`;
    const [taken] = await q("SELECT 1 FROM mywildflower.users WHERE external_identifier = $1", [ext]);
    if (taken) continue;
    const [r] = await q<{ id: number }>(`INSERT INTO mywildflower.users (email, encrypted_password, person_id, external_identifier, jti, created_at, updated_at)
      VALUES ($1, '', NULL, $2, $3, $4, $4) RETURNING id`, [email, ext, randomUUID(), now]);
    return r.id;
  }
  throw new Error("could not choose an account id");
}

/** Use a link: sign the person in (creating their board-only account if needed) and return where to go. */
export async function useLink(req: Request, rawToken: unknown, startSession: typeof signIn = signIn): Promise<{ boardId: string | null }> {
  if (typeof rawToken !== "string" || rawToken.length < 20 || rawToken.length > 100) throw new BoardError(400, "That link isn't complete. Copy the whole link from the email, or ask for a new one.");
  const found = await asSystem(async (q) => {
    const [t] = await q<{ email: string; board_id: string | null }>(`UPDATE board_sign_in_tokens SET used_at = now()
      WHERE hash = $1 AND purpose IN ('invite', 'sign_in') AND used_at IS NULL AND expires_at > now() RETURNING email, board_id`, [hash(rawToken)]);
    if (!t) return null;
    const boards = await q<{ board_id: string }>(`SELECT m.board_id FROM board_members m JOIN board_boards b ON b.id = m.board_id
      WHERE m.email = $1 AND m.status IN ('invited', 'active') AND b.archived_at IS NULL ORDER BY (m.board_id = $2) DESC, m.created_at`, [t.email, t.board_id]);
    if (!boards.length) return { email: t.email, boardId: null, userId: null as number | null, none: true };
    const userId = await myWildflowerUser(q, t.email);
    await q(`UPDATE board_members SET status = 'active', joined_at = coalesce(joined_at, now()) WHERE email = $1 AND status = 'invited'`, [t.email]);
    await markConfirmed(q, t.email);
    return { email: t.email, boardId: boards[0].board_id, userId, none: false };
  });
  if (!found) throw new BoardError(410, "That link has been used or has expired. Ask for a new one below.");
  if (found.none || found.userId == null) throw new BoardError(403, "This address isn't on a board any more.");
  sendSoon();
  await startSession(req, { provider: "email", subject: String(found.userId), email: found.email, emailVerified: true });
  return { boardId: found.boardId };
}

/**
 * The address works: mark it confirmed on every board it is on, and tell Field Guide for the people it keeps (board
 * members who serve, or anyone already linked to a Field Guide person).
 */
export async function markConfirmed(q: Q, email: string): Promise<number> {
  const rows = await q(`UPDATE board_members SET email_confirmed_at = now() WHERE email = $1 AND email_confirmed_at IS NULL
    RETURNING id, board_id, name, email, kind, voting, status, fg_person_id, email_confirmed_at`, [email]);
  for (const r of rows) {
    if (!servesOnBoard(r) && !r.fg_person_id) continue;
    await enqueue(q, { email } as Actor, r.board_id, "email", r.id, `${r.name || r.email} confirmed their email address`,
      { confirmedAt: new Date(r.email_confirmed_at).toISOString() });
  }
  return rows.length;
}

/**
 * Email a newly added person a link to confirm their address. Not for prospects, nor for an address already confirmed
 * (on this board or another one), nor for the person adding themselves.
 */
export async function sendConfirmation(a: Actor, memberId: string, base: string): Promise<boolean> {
  const m = await asSystem(async (q) => {
    const [r] = await q(`SELECT m.id, m.email, m.name, m.status, m.board_id, m.email_confirmed_at, b.name AS board_name FROM board_members m
      JOIN board_boards b ON b.id = m.board_id WHERE m.id = $1`, [memberId]);
    if (!r || r.email_confirmed_at || !(r.status === "invited" || r.status === "active")) return null;
    const [done] = await q("SELECT 1 FROM board_members WHERE email = $1 AND email_confirmed_at IS NOT NULL LIMIT 1", [r.email]);
    if (done || r.email === a.email.toLowerCase()) { await markConfirmed(q, r.email); return null; }
    const token = await newToken(q, r.email, r.board_id, "confirm");
    await q("UPDATE board_members SET confirm_sent_at = now() WHERE id = $1", [memberId]);
    return { ...r, token };
  });
  sendSoon();
  if (!m) return false;
  const link = `${base}/board/confirm-email?token=${encodeURIComponent(m.token)}`;
  const adder = a.name || a.email;
  const body = letter([
    { text: `Hello${m.name ? ` ${m.name}` : ""},`, html: `Hello${m.name ? ` ${escapeHtml(m.name)}` : ""},` },
    { text: `${adder} has added you to the board of ${m.board_name} in MyWildflower, with this email address.`, html: `${escapeHtml(adder)} has added you to the board of <strong>${escapeHtml(m.board_name)}</strong> in MyWildflower, with this email address.` },
    { text: `Please confirm it's yours, so board notices and Wildflower reach you here. The link lasts ${CONFIRM_DAYS} days.`, html: `Please confirm it's yours, so board notices and Wildflower reach you here. The link lasts ${CONFIRM_DAYS} days.` },
  ], link, "Confirm my email address");
  await sendMail({ to: m.email, subject: `Please confirm your email for the ${m.board_name} board`, ...body, kind: "board_email_confirm" });
  return true;
}

/** Use a confirmation link. It confirms the address; it does not sign anyone in. */
export async function confirmLink(rawToken: unknown): Promise<{ confirmed: true }> {
  if (typeof rawToken !== "string" || rawToken.length < 20 || rawToken.length > 100) throw new BoardError(400, "That link isn't complete. Copy the whole link from the email.");
  const ok = await asSystem(async (q) => {
    const [t] = await q<{ email: string }>(`UPDATE board_sign_in_tokens SET used_at = now()
      WHERE hash = $1 AND purpose = 'confirm' AND used_at IS NULL AND expires_at > now() RETURNING email`, [hash(rawToken)]);
    if (!t) return false;
    await markConfirmed(q, t.email);
    return true;
  });
  if (!ok) throw new BoardError(410, "That link has been used or has expired. If your address is already confirmed, there is nothing more to do.");
  sendSoon();
  return { confirmed: true };
}

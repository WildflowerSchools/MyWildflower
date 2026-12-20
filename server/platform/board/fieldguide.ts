// The board and Field Guide (sql/006_board_field_guide.sql). Field Guide is Wildflower's record of schools, people and
// board service; the board tool uses what it holds and sends back what changes.
//
//   Starting a board from a Field Guide school fills in the school's details, its teacher leaders and its current
//   board members; "Update from Field Guide" adds anyone new there and links people already here.
//   When a board is linked, these go back to Field Guide: someone joining or leaving the board, a change of officer
//   or term, a name correction (Field Guide staff accept it on their Review queue), approved minutes, adopted
//   resolutions, and bylaws and policies added under Documents.
//
// Each change waits in board_fg_outbox, written in the same transaction as the change, so nothing is lost when Field
// Guide can't be reached: the server sends it at once and tries again later (sendPending, every few minutes).

import { backgroundJobsAllowed } from "../../staging";
import { asSystem, asUser, type Q } from "../db";
import { FieldGuideError, fieldGuide, fieldGuideConfigured, fieldGuideJobReady } from "../fieldguide";
import { BoardError, type Actor } from "./service";

const isId = (id: unknown): id is string => typeof id === "string" && /^[0-9a-f-]{36}$/i.test(id);
const todayIso = () => new Date().toLocaleDateString("en-CA", { timeZone: "America/Chicago" });
const pad = (n: number) => String(n).padStart(2, "0");
const day = (v: unknown): string | null => (v instanceof Date ? `${v.getFullYear()}-${pad(v.getMonth() + 1)}-${pad(v.getDate())}` : v == null ? null : String(v).slice(0, 10));

// ---------- what Field Guide sends ----------
export interface FgSchool { id: string; name: string; shortName: string | null; status: string | null; stage: string | null; state: string | null; openedOn: string | null; governanceModel: string | null }
export interface FgPerson { personId: string; name: string; firstName: string | null; lastName: string | null; email: string | null }
export interface FgService extends FgPerson { id: string; role: string | null; termStart: string | null; termEnd: string | null; serviceEnd: string | null; current: boolean }
export interface FgSchoolDetail {
  school: FgSchool & { legalEntity: { id: string; name: string; fiscalYearEndMonth: number | null } | null };
  teacherLeaders: Array<FgPerson & { startedOn: string | null; founder: boolean | null }>;
  board: FgService[];
  documents: Array<{ id: string; type: string | null; date: string | null; link: string | null }>;
}

/** Field Guide's officer words, as the board tool's officers. */
const OFFICER_FROM_ROLE: Record<string, "chair" | "vice_chair" | "secretary" | "treasurer"> = {
  chair: "chair", "board chair": "chair", president: "chair", "vice chair": "vice_chair", "vice-chair": "vice_chair", "vice president": "vice_chair",
  secretary: "secretary", treasurer: "treasurer",
};
export const officerFromRole = (role: string | null): "chair" | "vice_chair" | "secretary" | "treasurer" | null => OFFICER_FROM_ROLE[(role ?? "").trim().toLowerCase()] ?? null;
const ROLE_FROM_OFFICER: Record<string, string> = { chair: "Chair", vice_chair: "Vice chair", secretary: "Secretary", treasurer: "Treasurer" };
export const roleFromOfficer = (officer: string | null): string => (officer ? ROLE_FROM_OFFICER[officer] : undefined) ?? "Member";

/** "Ana María López" → first "Ana María", last "López". One word is a first name with no last name. */
export function splitName(name: string): { firstName: string; lastName: string } {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length <= 1) return { firstName: parts[0] ?? "", lastName: "" };
  return { firstName: parts.slice(0, -1).join(" "), lastName: parts[parts.length - 1]! };
}

/** The board settings Field Guide's school record suggests. */
export function boardFromSchool(d: FgSchoolDetail) {
  const s = d.school;
  const end = d.school.legalEntity?.fiscalYearEndMonth ?? null;
  const opened = s.openedOn ? Number(s.openedOn.slice(0, 4)) - (Number(s.openedOn.slice(5, 7)) < 7 ? 1 : 0) : null;
  return {
    name: s.name, schoolName: s.name, state: s.state && /^[A-Za-z]{2}$/.test(s.state) ? s.state.toUpperCase() : null,
    stage: s.status === "open" ? "open" as const : "new" as const,
    firstSchoolYear: opened && opened >= 2000 && opened <= 2100 ? opened : null,
    fiscalYearStartMonth: end && end >= 1 && end <= 12 ? (end % 12) + 1 : null,
  };
}

async function hasBoardSwitch(userId: string): Promise<boolean> {
  return asUser(userId, async (q) => !!(await q<{ ok: boolean }>("SELECT wf_has_feature('board') AS ok"))[0]?.ok);
}
function explainFg(e: unknown): never {
  if (e instanceof FieldGuideError) throw new BoardError(e.status === 404 ? 404 : 502, e.status === 404 ? "Field Guide has no such school." : e.message);
  throw e;
}

/** Find a school in Field Guide, to start a board for it. */
export async function searchSchools(userId: string, text: unknown) {
  if (!fieldGuideConfigured()) return { configured: false, schools: [] as FgSchool[] };
  if (!(await hasBoardSwitch(userId))) throw new BoardError(403, "The board tool is in testing. Ask Wildflower to turn it on for you.");
  const t = typeof text === "string" ? text.trim().slice(0, 100) : "";
  if (t.length < 2) return { configured: true, schools: [] as FgSchool[] };
  try { return { configured: true, schools: (await fieldGuide<{ schools: FgSchool[] }>("GET", `/schools?q=${encodeURIComponent(t)}`)).schools }; } catch (e) { explainFg(e); }
}

/** What Field Guide holds for a school, shaped for the start-a-board form. */
export async function schoolPreview(userId: string, fgSchoolId: string) {
  if (!isId(fgSchoolId)) throw new BoardError(404, "Field Guide has no such school.");
  if (!fieldGuideConfigured()) throw new BoardError(503, "MyWildflower isn't connected to Field Guide yet.");
  if (!(await hasBoardSwitch(userId))) throw new BoardError(403, "The board tool is in testing. Ask Wildflower to turn it on for you.");
  try {
    const d = await fieldGuide<FgSchoolDetail>("GET", `/schools/${fgSchoolId}`);
    return { settings: boardFromSchool(d), teacherLeaders: d.teacherLeaders, board: d.board.filter((b) => b.current) };
  } catch (e) { explainFg(e); }
}

/**
 * Bring a linked board up to date from Field Guide: link people already on the board (by Field Guide person, then by
 * email) and add current teacher leaders and board members who aren't here yet. Added people get access when they
 * sign in; nobody is emailed. People Field Guide has no email for are listed, not added. Settings the board left blank
 * are filled in; nothing the board set is overwritten.
 */
export async function importFromFieldGuide(a: Actor, boardId: string) {
  if (!isId(boardId)) throw new BoardError(404, "No such board, or it hasn't been shared with you.");
  const board = await asUser(a.userId, async (q) => {
    const [r] = await q<{ role: string | null }>("SELECT wf_board_role($1) AS role", [boardId]);
    if (r?.role !== "manage") throw new BoardError(r?.role ? 403 : 404, r?.role ? "Only a board manager can do that." : "No such board, or it hasn't been shared with you.");
    return (await q("SELECT * FROM board_boards WHERE id = $1", [boardId]))[0];
  });
  if (!board.fg_school_id) throw new BoardError(400, "Link this board to its school in Field Guide first (Settings).");
  let d: FgSchoolDetail;
  try { d = await fieldGuide<FgSchoolDetail>("GET", `/schools/${board.fg_school_id}`); } catch (e) { explainFg(e); }
  return asUser(a.userId, async (q) => {
    const members = await q("SELECT * FROM board_members WHERE board_id = $1", [boardId]);
    const byPerson = new Map(members.filter((m) => m.fg_person_id).map((m) => [m.fg_person_id as string, m]));
    const byEmail = new Map(members.map((m) => [m.email as string, m]));
    const tlIds = new Set(d.teacherLeaders.map((t) => t.personId));
    const out = { added: [] as string[], linked: [] as string[], noEmail: [] as string[] };
    const people: Array<{ p: FgPerson; service: FgService | null }> = [
      ...d.board.filter((s) => s.current).map((s) => ({ p: s as FgPerson, service: s })),
      ...d.teacherLeaders.filter((t) => !d.board.some((s) => s.current && s.personId === t.personId)).map((t) => ({ p: t as FgPerson, service: null })),
    ];
    for (const { p, service } of people) {
      const email = p.email?.trim().toLowerCase() || null;
      const here = byPerson.get(p.personId) ?? (email ? byEmail.get(email) : undefined);
      if (here) {
        const setService = service && !here.fg_board_service_id;
        if (here.fg_person_id !== p.personId || setService) {
          await q("UPDATE board_members SET fg_person_id = $2, fg_board_service_id = coalesce(fg_board_service_id, $3) WHERE id = $1", [here.id, p.personId, service?.id ?? null]);
          out.linked.push(here.name || p.name);
        }
        continue;
      }
      if (!email || !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) { out.noEmail.push(p.name); continue; }
      const isTl = tlIds.has(p.personId);
      const officer = service ? officerFromRole(service.role) : null;
      const kind = isTl ? "teacher_leader" : "director";
      const [row] = await q(`INSERT INTO board_members (board_id, email, name, kind, voting, officer, access, status, term_start, term_end, fg_person_id, fg_board_service_id)
        VALUES ($1, $2, $3, $4, $5, $6, $7, 'invited', $8, $9, $10, $11) ON CONFLICT (board_id, email) DO NOTHING RETURNING id`,
        [boardId, email, p.name || null, kind, !isTl || !!service, officer, isTl ? "manage" : officer === "chair" || officer === "secretary" ? "edit" : "view",
          service?.termStart ?? (isTl ? null : todayIso()), service?.termEnd ?? null, p.personId, service?.id ?? null]);
      if (row) { out.added.push(p.name || email); byEmail.set(email, { id: row.id, email }); }
    }
    // Fill in settings the board left blank.
    const s = boardFromSchool(d);
    await q(`UPDATE board_boards SET state = coalesce(state, $2), first_school_year = coalesce(first_school_year, $3) WHERE id = $1`, [boardId, s.state, s.firstSchoolYear]);
    await q("INSERT INTO board_events(board_id, user_id, who, source, action, detail) VALUES ($1, $2, $3, $4, $5, $6)",
      [boardId, a.userId, a.name || a.email, a.source, "updated the board from Field Guide", JSON.stringify(out)]);
    return out;
  });
}

// ---------- sending changes ----------
type OutboxKind = "member" | "person" | "document" | "email";
/**
 * Note a change for Field Guide, inside the transaction that makes it. Does nothing when the board isn't linked to a
 * Field Guide school.
 */
export async function enqueue(q: Q, a: Actor, boardId: string, kind: OutboxKind, refId: string, label: string, payload: Record<string, unknown> = {}): Promise<boolean> {
  const [b] = await q<{ fg_school_id: string | null }>("SELECT fg_school_id FROM board_boards WHERE id = $1", [boardId]);
  if (!b?.fg_school_id) return false;
  await q("INSERT INTO board_fg_outbox (board_id, kind, ref_id, label, payload, acting_for) VALUES ($1, $2, $3, $4, $5, $6)",
    [boardId, kind, refId, label.slice(0, 300), JSON.stringify(payload), a.email.toLowerCase()]);
  return true;
}
/** Send what was just noted, without holding up the person's request. */
export function sendSoon(): void { setTimeout(() => { void sendPending().catch((e) => console.error("field guide sync failed:", e?.message ?? e)); }, 50); }

/** Whether a member's service belongs in Field Guide's board record: directors, and teacher leaders with a vote. */
export const servesOnBoard = (m: { kind: string; voting: boolean; status: string }) =>
  m.status !== "prospect" && (m.kind === "director" || (m.kind === "teacher_leader" && m.voting));

export const APP_BASE = () => (process.env.APP_BASE_URL?.replace(/\/+$/, "") || "https://mywildflower.replit.app");

/** The governance document type in Field Guide for a board document, or null when Field Guide doesn't keep that kind. */
export function documentType(kind: string, policyKey: string | null): string | null {
  if (kind === "bylaws") return "Bylaws";
  if (kind === "minutes") return "Board minutes";
  if (kind !== "policy") return null;
  return ({ coi: "Conflict of Interest policy", whistleblower: "Whistleblower policy", retention: "Document Retention policy", nepotism: "Nepotism policy",
    self_management: "Self Management policy", fiscal: "Board policies" } as Record<string, string>)[policyKey ?? ""] ?? "Board policies";
}

const MAX_ATTEMPTS = 8;
let running: Promise<number> | null = null;
let scanAgain = false;

/** Send every change that is due. One run at a time; returns how many were sent. */
export function sendPending(): Promise<number> {
  if (!fieldGuideConfigured()) return Promise.resolve(0);
  // A second caller may have committed a new change after the in-flight
  // SELECT took its snapshot. Its promise must cover that change as well.
  if (running) { scanAgain = true; return running; }
  running = (async () => {
    let sent = 0;
    try {
      if (!(await fieldGuideJobReady())) return 0;
      do {
        scanAgain = false;
        const rows = await asSystem((q) => q(`SELECT o.*, b.fg_school_id FROM board_fg_outbox o JOIN board_boards b ON b.id = o.board_id
          WHERE o.status = 'pending' AND o.next_attempt_at <= now() ORDER BY o.id LIMIT 50`));
        for (const row of rows) {
          try {
            await sendOne(row);
            await asSystem((q) => q("UPDATE board_fg_outbox SET status = 'sent', sent_at = now(), attempts = attempts + 1, last_error = NULL WHERE id = $1", [row.id]));
            sent++;
          } catch (e: any) {
            const retry = !(e instanceof FieldGuideError) || e.retryable || e.code === "wait";
            const attempts = row.attempts + 1;
            const failed = !retry || attempts >= MAX_ATTEMPTS;
            const message = String(e?.message ?? e).slice(0, 1000);
            if (!(e instanceof FieldGuideError)) console.error("field guide sync error:", message);
            await asSystem((q) => q(`UPDATE board_fg_outbox SET attempts = $2::int, last_error = $3, status = $4,
              next_attempt_at = now() + make_interval(mins => least(power(2, $2::int)::int, 720)) WHERE id = $1`, [row.id, attempts, message, failed ? "failed" : "pending"]));
          }
        }
      } while (scanAgain);
    } finally { running = null; }
    return sent;
  })();
  return running;
}

async function memberRow(id: string) {
  return (await asSystem((q) => q("SELECT * FROM board_members WHERE id = $1", [id])))[0] ?? null;
}

async function sendOne(row: any): Promise<void> {
  const actingFor: string = row.acting_for;
  const key = `board-outbox-${row.id}`;
  if (row.kind === "member") {
    const m = await memberRow(row.ref_id);
    if (!m) return; // a prospect taken off before anything was sent
    if (!servesOnBoard(m) && !m.fg_board_service_id) return;
    const role = roleFromOfficer(m.officer);
    const termStart = day(m.term_start), termEnd = day(m.term_end);
    const leaving = m.status === "former" || !servesOnBoard(m);
    let serviceId: string | null = m.fg_board_service_id;
    if (!serviceId) {
      if (!m.name?.trim()) throw new FieldGuideError(400, "name_required", "Add this person's name, so Field Guide can record them.");
      const body = m.fg_person_id
        ? { personId: m.fg_person_id, role, termStart, termEnd }
        : { person: { ...splitName(m.name), email: m.email }, role, termStart, termEnd };
      const r = await fieldGuide<{ id: string; personId: string }>("POST", `/schools/${row.fg_school_id}/board-service`, { body, actingFor, idempotencyKey: key });
      serviceId = r.id;
      await asSystem((q) => q("UPDATE board_members SET fg_board_service_id = $2, fg_person_id = $3 WHERE id = $1", [m.id, r.id, r.personId]));
      if (!leaving) return;
    }
    await fieldGuide("PATCH", `/board-service/${serviceId}`, {
      body: { role, termStart, termEnd, ...(leaving ? { serviceEnd: termEnd && termEnd <= todayIso() ? termEnd : todayIso() } : {}) }, actingFor,
    });
    return;
  }
  if (row.kind === "person") {
    const m = await memberRow(row.ref_id);
    if (!m?.fg_person_id) {
      // Not in Field Guide yet: their board service, when it is sent, carries the name.
      if (m && servesOnBoard(m) && !m.fg_board_service_id) throw new FieldGuideError(0, "wait", "Waiting for this person to be added in Field Guide.");
      return;
    }
    const name = String(row.payload?.name ?? m.name ?? "").trim();
    if (!name) return;
    await fieldGuide("PATCH", `/people/${m.fg_person_id}`, { body: splitName(name), actingFor, idempotencyKey: key });
    return;
  }
  if (row.kind === "email") {
    // The person confirmed their address by following a link the board tool emailed them.
    const m = await memberRow(row.ref_id);
    if (!m) return;
    if (!m.fg_person_id) {
      if (servesOnBoard(m) && !m.fg_board_service_id) throw new FieldGuideError(0, "wait", "Waiting for this person to be added in Field Guide.");
      return;
    }
    try {
      await fieldGuide("POST", `/people/${m.fg_person_id}/email-confirmed`, { body: { email: m.email, confirmedAt: row.payload?.confirmedAt }, actingFor, idempotencyKey: key });
    } catch (e) {
      // Field Guide keeps a different address for them, or they are no longer on a board there: nothing to record.
      if (e instanceof FieldGuideError && (e.code === "email_not_on_record" || e.code === "not_a_board_person")) return;
      throw e;
    }
    return;
  }
  if (row.kind === "document") {
    const p = row.payload ?? {};
    await fieldGuide("POST", `/schools/${row.fg_school_id}/governance-docs`, {
      body: { type: p.type, date: p.date ?? null, link: p.link, ...(p.notes ? { notes: String(p.notes).slice(0, 5000) } : {}) }, actingFor,
    });
  }
}

/** What a board's people see about the link: the school, what is waiting and what failed. */
export async function syncStatus(q: Q, boardId: string) {
  const [b] = await q<{ fg_school_id: string | null }>("SELECT fg_school_id FROM board_boards WHERE id = $1", [boardId]);
  const rows = await q(`SELECT id, kind, label, status, attempts, last_error, created_at, sent_at FROM board_fg_outbox
    WHERE board_id = $1 AND (status <> 'sent' OR sent_at > now() - interval '30 days') ORDER BY id DESC LIMIT 50`, [boardId]);
  return {
    configured: fieldGuideConfigured(), schoolId: b?.fg_school_id ?? null,
    waiting: rows.filter((r) => r.status === "pending").length,
    failed: rows.filter((r) => r.status === "failed").map((r) => ({ id: Number(r.id), label: r.label, error: r.last_error as string | null })),
    lastSentAt: rows.find((r) => r.status === "sent")?.sent_at ?? null,
  };
}

/** Try the board's failed changes again (after the cause is fixed, such as a missing name). */
export async function retryFailed(a: Actor, boardId: string) {
  if (!isId(boardId)) throw new BoardError(404, "No such board, or it hasn't been shared with you.");
  await asUser(a.userId, async (q) => {
    const [r] = await q<{ ok: boolean }>("SELECT wf_board_can_edit($1) AS ok", [boardId]);
    if (!r?.ok) throw new BoardError(403, "You can read this board, not change it.");
  });
  const rows = await asSystem((q) => q("UPDATE board_fg_outbox SET status = 'pending', attempts = 0, next_attempt_at = now() WHERE board_id = $1 AND status = 'failed' RETURNING id", [boardId]));
  sendSoon();
  return { retrying: rows.length };
}

let timer: NodeJS.Timeout | null = null;
/** Every five minutes, send what is due (changes that waited because Field Guide could not be reached). */
export function startFieldGuideSync(): void {
  if (timer || !fieldGuideConfigured() || !backgroundJobsAllowed()) return;
  timer = setInterval(() => { void sendPending().catch((e) => console.error("field guide sync failed:", e?.message ?? e)); }, 5 * 60_000);
  timer.unref?.();
}

// ---------- the school's settings, read from Field Guide (Dec 14 2026) ----------
// A linked board doesn't keep its own copy of the school's name, state, stage, first year or fiscal year: Field Guide
// does. The board's row is brought in line whenever the board is opened, and the settings form shows them read-only.

/** Board columns Field Guide decides for a linked board, with the board tool's field names. */
export const FROM_FIELD_GUIDE = {
  school_name: "schoolName", state: "state", stage: "stage", first_school_year: "firstSchoolYear", fiscal_year_start_month: "fiscalYearStartMonth",
} as const;
export type FgColumn = keyof typeof FROM_FIELD_GUIDE;

const cache = new Map<string, { at: number; cols: Partial<Record<FgColumn, string | number>> }>();
/** Clear the cache (tests; after a change in Field Guide). */
export function forgetSchoolSettings() { cache.clear(); }

/** What Field Guide says for those columns; only what it actually holds. Null when it can't be reached. */
export async function schoolSettings(fgSchoolId: string): Promise<Partial<Record<FgColumn, string | number>> | null> {
  const hit = cache.get(fgSchoolId);
  if (hit && Date.now() - hit.at < 5 * 60_000) return hit.cols;
  let d: FgSchoolDetail;
  try { d = await fieldGuide<FgSchoolDetail>("GET", `/schools/${fgSchoolId}`); } catch { return null; }
  const s = boardFromSchool(d);
  const cols: Partial<Record<FgColumn, string | number>> = {};
  if (s.schoolName) cols.school_name = s.schoolName;
  if (s.state) cols.state = s.state;
  if (d.school.status) cols.stage = s.stage;
  if (s.firstSchoolYear) cols.first_school_year = s.firstSchoolYear;
  if (s.fiscalYearStartMonth) cols.fiscal_year_start_month = s.fiscalYearStartMonth;
  cache.set(fgSchoolId, { at: Date.now(), cols });
  return cols;
}

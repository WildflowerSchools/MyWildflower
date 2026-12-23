// Board: a school's board of directors, run the Wildflower way. The web routes (./routes.ts) and Claude's
// tools (./tools.ts) both call these functions as the signed-in person. Who may see or change what is
// decided in Postgres (sql/005_board.sql); nothing here filters by user.

import { boardChecks, meetingChecks, quorumOf, type Check, type MemberFacts } from "@shared/board/checks";
import { addDays, daysBetween, planYear, schoolYearLabel, type BoardFacts } from "@shared/board/calendar";
import {
  AGENDA_SECTIONS, DEFAULT_AGENDA, DOCUMENT_KINDS, OFFICERS, ONBOARDING, POLICIES, RESOLUTION_GROUPS, RESOLUTION_TEMPLATES, RESOLUTION_TIPS, ROLE_DESCRIPTIONS, SECRETARY_CERTIFICATION, resolutionByKey, resolutionForPost, SKILLS, SOURCES,
} from "@shared/board/content";
import { asSystem, asUser, type Q } from "../db";
import { fieldGuideConfigured } from "../fieldguide";
import { mailInvites, type InviteMeeting, type Invitee } from "./invites";
import { APP_BASE, FROM_FIELD_GUIDE, documentType, enqueue, importFromFieldGuide, schoolSettings, sendSoon, servesOnBoard, syncStatus, type FgColumn } from "./fieldguide";
import { sendConfirmation } from "./signin";

export class BoardError extends Error {
  constructor(public status: number, message: string) { super(message); }
}

/** Who is acting, and through what. Every change is recorded with this. */
export interface Actor { userId: string; email: string; name?: string | null; source: "web" | "claude" }

const isId = (id: unknown): id is string => typeof id === "string" && /^[0-9a-f-]{36}$/i.test(id);
const pad = (n: number) => String(n).padStart(2, "0");
/** Postgres dates arrive as local-midnight Dates; turn them back into YYYY-MM-DD. */
const day = (v: unknown): string | null => (v instanceof Date ? `${v.getFullYear()}-${pad(v.getMonth() + 1)}-${pad(v.getDate())}` : v == null ? null : String(v).slice(0, 10));
export const today = () => new Date().toLocaleDateString("en-CA", { timeZone: "America/Chicago" });
/** The school year (by the calendar year it starts) that a date falls in, for a fiscal year starting in startMonth. */
export function schoolYearOf(date: string, startMonth: number): number {
  const [y, m] = date.split("-").map(Number);
  return m >= startMonth ? y : y - 1;
}

// ---------- input checks ----------
const DATE = /^\d{4}-\d{2}-\d{2}$/;
function str(v: unknown, field: string, max: number, opts: { required?: boolean } = {}): string | undefined {
  if (v === undefined) { if (opts.required) throw new BoardError(400, `${field} is required.`); return undefined; }
  if (v === null) return "";
  if (typeof v !== "string") throw new BoardError(400, `${field} must be text.`);
  const t = v.trim();
  if (opts.required && !t) throw new BoardError(400, `${field} is required.`);
  if (t.length > max) throw new BoardError(400, `${field} is too long (at most ${max} characters).`);
  return t;
}
function date(v: unknown, field: string): string | null | undefined {
  if (v === undefined) return undefined;
  if (v === null || v === "") return null;
  if (typeof v !== "string" || !DATE.test(v) || Number.isNaN(Date.parse(`${v}T00:00:00Z`))) throw new BoardError(400, `${field} must be a date like 2027-01-21.`);
  return v;
}
function int(v: unknown, field: string, min: number, max: number): number | null | undefined {
  if (v === undefined) return undefined;
  if (v === null || v === "") return null;
  const n = Number(v);
  if (!Number.isInteger(n) || n < min || n > max) throw new BoardError(400, `${field} must be a whole number from ${min} to ${max}.`);
  return n;
}
function oneOf<T extends string>(v: unknown, field: string, options: readonly T[]): T | undefined {
  if (v === undefined) return undefined;
  if (!options.includes(v as T)) throw new BoardError(400, `${field} must be one of: ${options.join(", ")}.`);
  return v as T;
}
function bool(v: unknown, field: string): boolean | undefined {
  if (v === undefined) return undefined;
  if (typeof v !== "boolean") throw new BoardError(400, `${field} must be true or false.`);
  return v;
}
const EMAIL = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;
export function cleanEmail(v: unknown): string {
  const e = typeof v === "string" ? v.trim().toLowerCase() : "";
  if (!EMAIL.test(e) || e.length > 254) throw new BoardError(400, "Enter a valid email address.");
  return e;
}

/** Postgres refusals become messages a person can act on. */
function explain(e: any): never {
  if (e instanceof BoardError) throw e;
  const code = e?.code as string | undefined;
  if (code === "23514" && e?.message && !/violates check constraint/.test(e.message)) throw new BoardError(400, e.message);
  if (code === "23514") throw new BoardError(400, "That value isn't allowed here.");
  if (code === "42501" || /row-level security/.test(e?.message ?? "")) throw new BoardError(403, /reopen/.test(e?.message ?? "") ? e.message : "You don't have permission to change that on this board.");
  if (code === "23505") throw new BoardError(409, "That already exists on this board.");
  throw e;
}
async function run<T>(userId: string, fn: (q: Q) => Promise<T>): Promise<T> {
  try { return await asUser(userId, fn); } catch (e) { explain(e); }
}

async function roleOf(q: Q, boardId: string): Promise<string | null> {
  const [r] = await q<{ role: string | null }>("SELECT wf_board_role($1) AS role", [boardId]);
  return r?.role ?? null;
}
const notFound = () => new BoardError(404, "No such board, or it hasn't been shared with you.");
async function need(q: Q, boardId: string, level: "view" | "edit" | "manage"): Promise<string> {
  if (!isId(boardId)) throw notFound();
  const role = await roleOf(q, boardId);
  if (!role) throw notFound();
  const ok = level === "view" || (level === "edit" ? role === "manage" || role === "edit" : role === "manage");
  if (!ok) throw new BoardError(403, level === "manage" ? "Only a board manager can do that." : role === "staff" ? "Wildflower staff can read a shared board, not change it." : "You can read this board, not change it.");
  return role;
}
/**
 * Approving minutes, adopting (or failing or rescinding) a resolution, casting votes and recording a motion's outcome
 * happen only in a board meeting, in the web app (Matt, Dec 15 2026). Claude never does them, whatever it is asked.
 */
export const BOARD_DECIDES = "Approving minutes, adopting a resolution, voting and recording a motion's outcome happen only in a board meeting, in the board pages at /board, never through Claude. Nothing was changed.";
function notThroughClaude(a: Actor) {
  if (a.source !== "web") throw new BoardError(403, BOARD_DECIDES);
}
async function log(q: Q, a: Actor, boardId: string, action: string, detail?: unknown) {
  await q("INSERT INTO board_events(board_id, user_id, who, source, action, detail) VALUES ($1, $2, $3, $4, $5, $6)",
    [boardId, a.userId, a.name || a.email, a.source, action, detail === undefined ? null : JSON.stringify(detail)]);
}
/** Build an UPDATE from the fields that were given. */
async function patch(q: Q, table: string, id: string, boardId: string, fields: Record<string, unknown>) {
  const cols = Object.entries(fields).filter(([, v]) => v !== undefined);
  if (!cols.length) return;
  const sets = cols.map(([c], i) => `${c} = $${i + 3}`).join(", ");
  const scope = table === "board_boards" ? "id = $2" : "board_id = $2";
  const rows = await q(`UPDATE ${table} SET ${sets} WHERE id = $1 AND ${scope} RETURNING id`, [id, boardId, ...cols.map(([, v]) => v)]);
  if (!rows.length) throw new BoardError(404, "Not found on this board.");
}

// ---------- shapes ----------
function shapeBoard(r: any, role: string | null) {
  return {
    id: r.id, name: r.name, schoolName: r.school_name, state: r.state, kind: r.kind, stage: r.stage,
    firstSchoolYear: r.first_school_year, fiscalYearStartMonth: r.fiscal_year_start_month,
    quorumNumber: r.quorum_number, noticeDays: r.notice_days, termYears: r.term_years,
    minDirectors: r.min_directors, maxDirectors: r.max_directors, writtenConsent: r.written_consent,
    openMeetings: r.open_meetings, roleDescription: r.role_description, roleText: r.role_text, hasAudit: r.has_audit, hasLoans: r.has_loans,
    insuranceRenewalMonth: r.insurance_renewal_month, shareWithWildflower: r.share_with_wildflower,
    actingTreasurerId: r.acting_treasurer_id as string | null, planMonths: r.plan_months as number,
    agendaTemplate: (r.agenda_template ?? null) as AgendaTemplateItem[] | null,
    timeZone: r.time_zone as string, videoLink: r.video_link as string | null, autoInvites: r.auto_invites as boolean,
    publicSlug: r.public_slug as string | null, publicPage: r.public_page, publicCalendar: r.public_calendar, publicMinutes: r.public_minutes,
    fgSchoolId: (r.fg_school_id ?? null) as string | null,
    archived: !!r.archived_at, createdAt: r.created_at, updatedAt: r.updated_at, role,
  };
}
export type Board = ReturnType<typeof shapeBoard>;
function shapeMember(r: any) {
  return {
    id: r.id, email: r.email, name: r.name, kind: r.kind, voting: r.voting, officer: r.officer, access: r.access, status: r.status,
    termStart: day(r.term_start), termEnd: day(r.term_end), skills: r.skills ?? [], paidStaff: r.paid_staff, relativeOfTl: r.relative_of_tl,
    coiDisclosedOn: day(r.coi_disclosed_on), commitmentsSignedOn: day(r.commitments_signed_on), onboarding: r.onboarding ?? [],
    notes: r.notes, roleNote: r.role_note, invitedAt: r.invited_at, joinedAt: r.joined_at,
    inFieldGuide: !!r.fg_person_id, emailConfirmed: !!r.email_confirmed_at, confirmSentAt: r.confirm_sent_at ?? null,
  };
}
export type Member = ReturnType<typeof shapeMember>;
function shapeMeeting(r: any) {
  return {
    id: r.id, title: r.title, planKey: r.plan_key, meetsOn: day(r.meets_on)!, startTime: r.start_time, location: r.location, kind: r.kind,
    videoLink: r.video_link as string | null, durationMinutes: r.duration_minutes as number | null, confirmed: r.confirmed as boolean,
    inviteSequence: r.invite_sequence as number, invitesSentAt: r.invites_sent_at,
    rsvp: (r.rsvp ?? {}) as Record<string, { answer: "yes" | "no" | "maybe"; note: string; at: string }>,
    status: r.status, topic: r.topic, noticeSentOn: day(r.notice_sent_on), packetSentOn: day(r.packet_sent_on),
    booksReconciledThrough: day(r.books_reconciled_through), packetLinks: r.packet_links ?? [], attendance: r.attendance ?? {},
    guests: r.guests, rawNotes: r.raw_notes, minutes: r.minutes, minutesStatus: r.minutes_status, minutesApprovedOn: day(r.minutes_approved_on),
    archivedAt: (r.archived_at ?? null) as string | null,
  };
}
export type Meeting = ReturnType<typeof shapeMeeting>;
function shapeAgenda(r: any) {
  return {
    id: r.id, position: r.position, section: r.section, title: r.title, minutes: r.minutes, presenter: r.presenter, notes: r.notes,
    motion: r.motion, closest: r.closest, source: r.source, outcome: r.outcome, movedBy: r.moved_by, secondedBy: r.seconded_by, resolutionId: r.resolution_id ?? null,
    votesYes: r.votes_yes, votesNo: r.votes_no, votesAbstain: r.votes_abstain, recused: r.recused, calendarItemId: r.calendar_item_id,
  };
}
export type AgendaItem = ReturnType<typeof shapeAgenda>;
const shapeCalendar = (r: any) => ({
  id: r.id, schoolYear: r.school_year, title: r.title, kind: r.kind, detail: r.detail, source: r.source, dueOn: day(r.due_on)!,
  meetingId: r.meeting_id, status: r.status, doneOn: day(r.done_on), note: r.note,
});
const shapeResolution = (r: any) => ({
  effect: r.policy_url ? "policy" : r.plan_vote ? "plan"
    : r.template_key?.startsWith("school-access-") ? "leadership" : null,
  policyUrl: r.policy_url ?? null,
  id: r.id, number: r.number, title: r.title, body: r.body, templateKey: r.template_key, method: r.method, meetingId: r.meeting_id,
  status: r.status, adoptedOn: day(r.adopted_on), votesYes: r.votes_yes, votesNo: r.votes_no, votesAbstain: r.votes_abstain, createdAt: r.created_at,
});
const shapeAction = (r: any) => ({ id: r.id, meetingId: r.meeting_id, title: r.title, owner: r.owner, dueOn: day(r.due_on), doneOn: day(r.done_on) });
const shapeDocument = (r: any) => ({ id: r.id, kind: r.kind, title: r.title, url: r.url, policyKey: r.policy_key, adoptedOn: day(r.adopted_on), reviewOn: day(r.review_on), libraryItemId: (r.library_item_id ?? null) as string | null, sharedAt: r.shared_at ? new Date(r.shared_at).toISOString() : null });

export const boardFacts = (b: Board): BoardFacts => ({
  stage: b.stage, kind: b.kind, state: b.state, firstSchoolYear: b.firstSchoolYear, fiscalYearStartMonth: b.fiscalYearStartMonth,
  noticeDays: b.noticeDays, hasAudit: b.hasAudit, hasLoans: b.hasLoans, insuranceRenewalMonth: b.insuranceRenewalMonth, openMeetings: b.openMeetings,
});
const rules = (b: Board) => ({ minDirectors: b.minDirectors, quorumNumber: b.quorumNumber, noticeDays: b.noticeDays, actingTreasurerId: b.actingTreasurerId });
const memberFacts = (m: Member): MemberFacts => ({
  id: m.id, name: m.name, email: m.email, kind: m.kind, voting: m.voting, officer: m.officer, status: m.status, termEnd: m.termEnd,
  skills: m.skills, paidStaff: m.paidStaff, relativeOfTl: m.relativeOfTl, coiDisclosedOn: m.coiDisclosedOn,
});
const isCurrent = (m: Member) => m.status === "active" || m.status === "invited";
const votingIds = (members: Member[]) => members.filter((m) => isCurrent(m) && m.voting).map((m) => m.id);

/** The sample resolutions, as Wisdom lists them. With post, only the card that replaced that old Library post. */
export function resolutionCatalog(post?: unknown) {
  const all = RESOLUTION_TEMPLATES.map(({ body: _b, ...t }) => t);
  if (post !== undefined) {
    const t = /^\d+$/.test(String(post)) ? resolutionForPost(Number(post)) : undefined;
    return { templates: t ? all.filter((x) => x.key === t.key) : [] };
  }
  return { groups: RESOLUTION_GROUPS, templates: all, tips: RESOLUTION_TIPS, guide: SOURCES.resolutionsGuide };
}

/** One sample resolution's card: the text, how to use it, and the others in its group. */
export function resolutionCard(key: string) {
  const t = resolutionByKey(key);
  if (!t) throw new BoardError(404, "No such sample resolution.");
  return {
    ...t,
    groupTitle: RESOLUTION_GROUPS.find((g) => g.key === t.group)?.title ?? null,
    guidance: t.source ? SOURCES[t.source] : null,
    certification: t.key === "secretary_certificate" ? null : SECRETARY_CERTIFICATION,
    related: RESOLUTION_TEMPLATES.filter((x) => x.group === t.group && x.key !== t.key).map((x) => ({ key: x.key, title: x.title, cardPath: x.cardPath })),
  };
}

/** Wildflower's guidance this tool is built on, with links into the Library. */
export function guidance() {
  return {
    sources: Object.fromEntries(Object.entries(SOURCES).filter(([, s]) => s.path).map(([k, s]) => [k, s])),
    roleDescriptions: ROLE_DESCRIPTIONS, skills: SKILLS, officers: OFFICERS, onboarding: ONBOARDING, defaultAgenda: DEFAULT_AGENDA,
    resolutionTemplates: RESOLUTION_TEMPLATES, resolutionGroups: RESOLUTION_GROUPS, policies: POLICIES, documentKinds: DOCUMENT_KINDS,
  };
}

// ---------- boards ----------

/** The boards this person is on (and, for Foundation staff, boards shared with Wildflower). */
export async function listBoards(userId: string, opts: { archived?: boolean } = {}) {
  return run(userId, async (q) => {
    // my_kind: how the signed-in person sits on each board (a teacher leader's own school, or a board they serve on).
    const rows = await q(`SELECT b.*, wf_board_role(b.id) AS role,
        (SELECT m.kind FROM board_members m WHERE m.board_id = b.id AND m.status IN ('invited', 'active')
           AND m.email IN (SELECT wf_my_emails()) ORDER BY (m.kind = 'teacher_leader') DESC LIMIT 1) AS my_kind
      FROM board_boards b WHERE (b.archived_at IS NOT NULL) = $1 ORDER BY b.name`, [!!opts.archived]);
    const [f] = await q<{ ok: boolean }>("SELECT wf_has_feature('board') AS ok");
    return { boards: rows.map((r) => ({ ...shapeBoard(r, r.role), myKind: (r.my_kind as string | null) ?? null })), canCreate: !!f?.ok };
  });
}

export interface BoardInput {
  name?: unknown; schoolName?: unknown; state?: unknown; kind?: unknown; stage?: unknown; firstSchoolYear?: unknown;
  fiscalYearStartMonth?: unknown; quorumNumber?: unknown; noticeDays?: unknown; termYears?: unknown; minDirectors?: unknown;
  maxDirectors?: unknown; writtenConsent?: unknown; openMeetings?: unknown; roleDescription?: unknown; hasAudit?: unknown;
  hasLoans?: unknown; insuranceRenewalMonth?: unknown; shareWithWildflower?: unknown; archived?: unknown;
  roleText?: unknown; actingTreasurerId?: unknown; agendaTemplate?: unknown; planMonths?: unknown;
  publicSlug?: unknown; publicPage?: unknown; publicCalendar?: unknown; publicMinutes?: unknown;
  timeZone?: unknown; videoLink?: unknown; autoInvites?: unknown; fgSchoolId?: unknown;
}
function timeZone(v: unknown): string | undefined {
  if (v === undefined) return undefined;
  const t = typeof v === "string" ? v.trim() : "";
  try { new Intl.DateTimeFormat("en-US", { timeZone: t }); } catch { throw new BoardError(400, "Time zone must be like America/Chicago."); }
  if (!/^[A-Za-z_]+(\/[A-Za-z_+-]+){0,2}$/.test(t)) throw new BoardError(400, "Time zone must be like America/Chicago.");
  return t;
}
function link(v: unknown, field: string): string | null | undefined {
  if (v === undefined) return undefined;
  if (v === null || v === "") return null;
  const t = typeof v === "string" ? v.trim() : "";
  if (!/^https:\/\/\S+$/.test(t) || t.length > 1000) throw new BoardError(400, `${field} must be a link starting with https://`);
  return t;
}
export interface AgendaTemplateItem { section: (typeof AGENDA_SECTIONS)[number]; title: string; minutes: number | null }
function agendaTemplate(v: unknown): string | null | undefined {
  if (v === undefined) return undefined;
  if (v === null) return null;
  if (!Array.isArray(v) || !v.length || v.length > 40) throw new BoardError(400, "The agenda template must be a list of 1 to 40 items.");
  return JSON.stringify(v.map((x: any) => ({
    section: oneOf(x?.section, "Section", AGENDA_SECTIONS)!, title: str(x?.title, "Title", 300, { required: true })!,
    minutes: int(x?.minutes, "Minutes", 0, 600) ?? null,
  })));
}
function slug(v: unknown): string | null | undefined {
  if (v === undefined) return undefined;
  if (v === null || v === "") return null;
  const t = String(v).trim().toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 60);
  if (t.length < 3) throw new BoardError(400, "The public page address needs at least 3 letters or numbers.");
  return t;
}
function boardColumns(i: BoardInput) {
  const state = str(i.state, "State", 2);
  if (state && !/^[A-Za-z]{2}$/.test(state)) throw new BoardError(400, "State must be a two-letter code like MN.");
  return {
    name: str(i.name, "Name", 200), school_name: str(i.schoolName, "School name", 200),
    state: state === undefined ? undefined : state ? state.toUpperCase() : null,
    kind: oneOf(i.kind, "Kind", ["independent", "charter"] as const), stage: oneOf(i.stage, "Stage", ["new", "open"] as const),
    first_school_year: int(i.firstSchoolYear, "First school year", 2000, 2100),
    fiscal_year_start_month: int(i.fiscalYearStartMonth, "Fiscal year start month", 1, 12) ?? undefined,
    quorum_number: int(i.quorumNumber, "Quorum", 1, 50), notice_days: int(i.noticeDays, "Notice days", 0, 60) ?? undefined,
    term_years: int(i.termYears, "Term length", 1, 6) ?? undefined, min_directors: int(i.minDirectors, "Minimum directors", 1, 50) ?? undefined,
    max_directors: int(i.maxDirectors, "Maximum directors", 1, 50),
    written_consent: oneOf(i.writtenConsent, "Written consent", ["unanimous", "majority", "not_allowed"] as const),
    open_meetings: bool(i.openMeetings, "Open meetings"), role_description: oneOf(i.roleDescription, "Role description", ["traditional", "teal", "custom"] as const),
    role_text: str(i.roleText, "Role description text", 20000),
    acting_treasurer_id: i.actingTreasurerId === undefined ? undefined : i.actingTreasurerId === null || i.actingTreasurerId === "" ? null : isId(i.actingTreasurerId) ? i.actingTreasurerId : (() => { throw new BoardError(400, "Acting treasurer must be a member of the board."); })(),
    agenda_template: agendaTemplate(i.agendaTemplate), plan_months: int(i.planMonths, "Months to plan ahead", 6, 36) ?? undefined,
    time_zone: timeZone(i.timeZone), video_link: link(i.videoLink, "Video link"), auto_invites: bool(i.autoInvites, "Automatic invitations"),
    public_slug: slug(i.publicSlug), public_page: bool(i.publicPage, "Public page"), public_calendar: bool(i.publicCalendar, "Public calendar"), public_minutes: bool(i.publicMinutes, "Public minutes"),
    has_audit: bool(i.hasAudit, "Has an audit"), has_loans: bool(i.hasLoans, "Has loans"),
    insurance_renewal_month: int(i.insuranceRenewalMonth, "Insurance renewal month", 1, 12),
    share_with_wildflower: bool(i.shareWithWildflower, "Share with Wildflower"),
    fg_school_id: i.fgSchoolId === undefined ? undefined : i.fgSchoolId === null || i.fgSchoolId === "" ? null : isId(i.fgSchoolId) ? i.fgSchoolId : (() => { throw new BoardError(400, "Choose the school from Field Guide."); })(),
  };
}

/** Start a board. The person starting it joins as its first manager, and this school year is planned. */
export async function createBoard(a: Actor, input: BoardInput) {
  const cols = boardColumns(input);
  // A board is part of its school (Dec 16 2026): it is started by choosing the school from Field Guide, and its id
  // is the school's Field Guide id, so a school has one board and there is nothing to link later.
  if (!cols.fg_school_id) throw new BoardError(400, "Choose your school from Field Guide. If it isn't there, ask Wildflower to add it.");
  const id = cols.fg_school_id;
  if (!cols.name) cols.name = cols.school_name || "Board";
  await run(a.userId, async (q) => {
    const [f] = await q<{ ok: boolean }>("SELECT wf_has_feature('board') AS ok");
    if (!f?.ok) throw new BoardError(403, "The board tool is in testing. Ask Wildflower to turn it on for you.");
    const [taken] = await asSystem((s) => s<{ archived: boolean }>("SELECT archived_at IS NOT NULL AS archived FROM board_boards WHERE id = $1", [id]));
    if (taken) throw new BoardError(409, taken.archived ? "This school's board is archived. Ask Wildflower (Support@) to bring it back." : "This school already has its board. Ask one of its managers to add you.");
    const set = Object.entries({ ...cols, school_name: cols.school_name || cols.name }).filter(([, v]) => v !== undefined);
    const names = ["creator_email", "creator_name", "created_by", ...set.map(([c]) => c)];
    const values = [a.email.toLowerCase(), a.name ?? null, a.userId, ...set.map(([, v]) => v)];
    await q(`INSERT INTO board_boards (${names.join(", ")}) VALUES (${names.map((_, i) => `$${i + 1}`).join(", ")})`, values);
  });
  await run(a.userId, async (q) => { await log(q, a, id, "started the board"); });
  if (fieldGuideConfigured()) await fromFieldGuide(a, id);
  // No meetings are made up: the board adds its own, or asks the tool to propose a schedule (Matt, Dec 11 2026).
  return getBoard(a.userId, id);
}

/** A link from before boards took their school's id: the board's id now, if this person can see it. */
export async function boardMovedTo(userId: string, oldId: string) {
  if (!isId(oldId)) throw notFound();
  return run(userId, async (q) => {
    const [r] = await q<{ id: string }>("SELECT id FROM board_boards WHERE legacy_id = $1", [oldId]);
    if (!r) throw notFound();
    return { id: r.id };
  });
}

/** Add the people Field Guide lists for the board's school. A Field Guide outage doesn't stop the board being set up. */
async function fromFieldGuide(a: Actor, boardId: string) {
  try { await importFromFieldGuide(a, boardId); } catch (e: any) { console.error("board field guide import failed:", e?.message ?? e); }
}

/**
 * For a board linked to its school in Field Guide: what Field Guide decides (school name, state, stage, first year,
 * fiscal year), with the board's row brought in line. Null when the board isn't linked or Field Guide can't be reached.
 */
async function fieldGuideSettings(userId: string, boardId: string): Promise<Partial<Record<FgColumn, string | number>> | null> {
  if (!fieldGuideConfigured() || !isId(boardId)) return null;
  const [row] = await asUser(userId, (q) => q("SELECT * FROM board_boards WHERE id = $1", [boardId]));
  if (!row?.fg_school_id) return null;
  const cols = await schoolSettings(row.fg_school_id);
  if (!cols) return null;
  const stale = (Object.keys(cols) as FgColumn[]).filter((c) => row[c] !== cols[c]);
  if (stale.length) {
    await asSystem((q) => q(`UPDATE board_boards SET ${stale.map((c, i) => `${c} = $${i + 2}`).join(", ")} WHERE id = $1`, [boardId, ...stale.map((c) => cols[c])]));
  }
  return cols;
}

/** A board's home: settings, people, checks, the next meetings, open follow-ups and what is due soon. */
export async function getBoard(userId: string, boardId: string) {
  const fg = await fieldGuideSettings(userId, boardId);
  const fromFieldGuide = fg ? (Object.keys(fg) as FgColumn[]).map((c) => FROM_FIELD_GUIDE[c]) : [];
  return run(userId, async (q) => {
    const role = await need(q, boardId, "view");
    const [row] = await q("SELECT * FROM board_boards WHERE id = $1", [boardId]);
    const board = { ...shapeBoard(row, role), fromFieldGuide };
    const members = (await q("SELECT * FROM board_members WHERE board_id = $1 ORDER BY status = 'former', kind = 'advisor', coalesce(name, email)", [boardId])).map(shapeMember);
    const t = today();
    const meetings = (await q("SELECT * FROM board_meetings WHERE board_id = $1 AND archived_at IS NULL ORDER BY meets_on", [boardId])).map(shapeMeeting);
    const upcoming = meetings.filter((m) => m.meetsOn >= t && m.status === "planned").slice(0, 3);
    const recent = meetings.filter((m) => m.meetsOn < t).slice(-3).reverse();
    const due = (await q(`SELECT * FROM board_calendar_items WHERE board_id = $1 AND status = 'open' AND due_on <= $2::date + 45 ORDER BY due_on LIMIT 25`, [boardId, t])).map(shapeCalendar);
    const actions = (await q("SELECT * FROM board_action_items WHERE board_id = $1 AND done_on IS NULL ORDER BY due_on NULLS LAST, created_at", [boardId])).map(shapeAction);
    const [me] = await q<{ id: string }>("SELECT id FROM board_members WHERE board_id = $1 AND status IN ('invited', 'active') AND email IN (SELECT wf_my_emails()) LIMIT 1", [boardId]);
    const v = votingIds(members);
    const checks: Check[] = boardChecks(members.map(memberFacts), rules(board), t);
    for (const m of [...recent, ...upcoming]) {
      const items = (await q("SELECT * FROM board_agenda_items WHERE meeting_id = $1 AND section = 'decision'", [m.id])).map(shapeAgenda);
      for (const c of meetingChecks(meetingFactsOf(m, items), rules(board), v, t)) checks.push({ ...c, key: `${m.id}:${c.key}`, text: `${m.title} (${m.meetsOn}): ${c.text}` });
    }
    // Meetings are the board's to set; say when none are scheduled, or not far enough ahead.
    const lastPlanned = meetings.filter((m) => m.status === "planned" && m.meetsOn >= t).at(-1)?.meetsOn ?? null;
    const horizon = addDays(t, Math.round(board.planMonths * 30.4));
    if (!lastPlanned) checks.unshift({ key: "no_meetings", tone: "bad", text: `No board meetings are scheduled. Add them, or have the tool propose a schedule for the next ${board.planMonths} months.` });
    else if (lastPlanned < addDays(horizon, -45)) checks.unshift({ key: "meetings_horizon", tone: "warn", text: `Meetings are scheduled only through ${lastPlanned}. Wildflower boards keep them scheduled ${board.planMonths} months ahead.` });
    const fieldGuide = await syncStatus(q, boardId);
    return {
      board, members, myMemberId: me?.id ?? null, checks, upcoming, recent, due, actions, fieldGuide,
      quorum: quorumOf(rules(board), v.length), votingCount: v.length,
      schoolYear: schoolYearOf(t, board.fiscalYearStartMonth),
    };
  });
}

const LABEL: Record<FgColumn, string> = { school_name: "The school's name", state: "The state", stage: "The school's stage", first_school_year: "The first school year", fiscal_year_start_month: "The fiscal year" };
export async function updateBoard(a: Actor, boardId: string, input: BoardInput) {
  const cols = boardColumns(input) as Record<string, unknown>;
  const archived = bool(input.archived, "Archived");
  if (archived !== undefined) cols.archived_at = archived ? new Date() : null;
  if (cols.name === "") throw new BoardError(400, "The board needs a name.");
  // A board stays with its school.
  if (cols.fg_school_id !== undefined && cols.fg_school_id !== boardId) throw new BoardError(400, "A board belongs to its school and can't move to another one.");
  cols.fg_school_id = undefined;
  // A linked board's school settings are Field Guide's: the same value again is fine, a different one is refused.
  const fg = await fieldGuideSettings(a.userId, boardId);
  for (const c of Object.keys(fg ?? {}) as FgColumn[]) {
    if (cols[c] === undefined) continue;
    if (cols[c] !== fg![c]) throw new BoardError(400, `${LABEL[c]} comes from Field Guide. Ask Wildflower (Support@) to change it there.`);
    cols[c] = undefined;
  }
  await run(a.userId, async (q) => {
    await need(q, boardId, "manage");
    if (cols.acting_treasurer_id) {
      const [m] = await q("SELECT 1 FROM board_members WHERE id = $1 AND board_id = $2 AND status IN ('invited', 'active')", [cols.acting_treasurer_id, boardId]);
      if (!m) throw new BoardError(400, "The acting treasurer must be a current member of the board.");
    }
    if (archived === false) {
      const [b] = await q<{ fg_school_id: string | null }>("SELECT fg_school_id FROM board_boards WHERE id = $1", [boardId]);
      if (b?.fg_school_id !== boardId) throw new BoardError(400, "This board isn't its school's board (it has no school, or the school has another board), so it stays archived.");
    }
    await patch(q, "board_boards", boardId, boardId, cols);
    const [pub] = await q("SELECT public_page, public_slug FROM board_boards WHERE id = $1", [boardId]);
    if (pub.public_page && !pub.public_slug) throw new BoardError(400, "Choose an address for the public page first.");
    await log(q, a, boardId, "changed the board's settings", Object.keys(cols).filter((k) => cols[k] !== undefined));
  });
  if (cols.video_link !== undefined || cols.time_zone !== undefined) {
    // Meetings that use the board's standing link get an updated invitation.
    const ids = await run(a.userId, (q) => q<{ id: string }>(`SELECT id FROM board_meetings WHERE board_id = $1 AND confirmed AND status = 'planned'
      AND invites_sent_at IS NOT NULL AND meets_on >= $2 AND (video_link IS NULL OR $3)`, [boardId, today(), cols.time_zone !== undefined]));
    for (const m of ids) await sendInvites(a, boardId, m.id, "REQUEST");
  }
  return getBoard(a.userId, boardId);
}

export async function history(userId: string, boardId: string) {
  return run(userId, async (q) => {
    await need(q, boardId, "view");
    return q("SELECT at, who, source, action, detail FROM board_events WHERE board_id = $1 ORDER BY at DESC LIMIT 200", [boardId]);
  });
}

// ---------- people ----------
export interface MemberInput {
  email?: unknown; name?: unknown; kind?: unknown; voting?: unknown; officer?: unknown; access?: unknown; status?: unknown;
  termStart?: unknown; termEnd?: unknown; skills?: unknown; paidStaff?: unknown; relativeOfTl?: unknown;
  coiDisclosedOn?: unknown; commitmentsSignedOn?: unknown; onboarding?: unknown; notes?: unknown; roleNote?: unknown;
}
function memberColumns(i: MemberInput) {
  const skills = i.skills === undefined ? undefined : Array.isArray(i.skills) ? i.skills.filter((s): s is string => typeof s === "string" && (SKILLS as readonly string[]).includes(s)) : (() => { throw new BoardError(400, "Skills must be a list."); })();
  const onboarding = i.onboarding === undefined ? undefined : Array.isArray(i.onboarding) ? i.onboarding.filter((s): s is string => ONBOARDING.some((o) => o.key === s)) : (() => { throw new BoardError(400, "Onboarding must be a list."); })();
  const officer = i.officer === undefined ? undefined : i.officer === null || i.officer === "" ? null : oneOf(i.officer, "Officer", OFFICERS);
  return {
    name: str(i.name, "Name", 200), kind: oneOf(i.kind, "Kind", ["director", "teacher_leader", "advisor"] as const), voting: bool(i.voting, "Voting"),
    officer, access: oneOf(i.access, "Access", ["manage", "edit", "view"] as const), status: oneOf(i.status, "Status", ["prospect", "invited", "active", "former"] as const),
    term_start: date(i.termStart, "Term start"), term_end: date(i.termEnd, "Term end"), skills, paid_staff: bool(i.paidStaff, "Paid staff"),
    relative_of_tl: bool(i.relativeOfTl, "Relative of a teacher leader"), coi_disclosed_on: date(i.coiDisclosedOn, "Conflict of interest disclosure date"),
    commitments_signed_on: date(i.commitmentsSignedOn, "Commitments signed date"), onboarding, notes: str(i.notes, "Notes", 5000),
    role_note: str(i.roleNote, "Role note", 5000),
  };
}

/**
 * Add a person: a director, a teacher leader, an advisor (not voting) or a prospect. Adding gives them
 * access once they sign in with that address. They get a short email asking them to confirm the address; the
 * invitation to sign in waits until someone presses Invite.
 */
export async function addMember(a: Actor, boardId: string, input: MemberInput) {
  const email = cleanEmail(input.email);
  const cols = memberColumns(input);
  return run(a.userId, async (q) => {
    const role = await need(q, boardId, "manage");
    void role;
    const [b] = await q("SELECT term_years FROM board_boards WHERE id = $1", [boardId]);
    const kind = cols.kind ?? "director";
    const officerEdit = cols.officer === "chair" || cols.officer === "secretary";
    const row = {
      ...cols, email, kind, voting: cols.voting ?? kind === "director", status: cols.status ?? "invited",
      access: cols.access ?? (kind === "teacher_leader" ? "manage" : officerEdit ? "edit" : "view"),
      term_start: cols.term_start ?? (kind === "director" ? today() : null),
      term_end: cols.term_end ?? (kind === "director" ? addDays(today(), 365 * (b?.term_years ?? 2)) : null),
    };
    const set = Object.entries(row).filter(([, v]) => v !== undefined);
    const [r] = await q(`INSERT INTO board_members (board_id, ${set.map(([c]) => c).join(", ")}) VALUES ($1, ${set.map((_, i) => `$${i + 2}`).join(", ")}) RETURNING *`, [boardId, ...set.map(([, v]) => v)]);
    await log(q, a, boardId, `added ${row.name || email}`, { kind, status: row.status });
    if (servesOnBoard(r)) await enqueue(q, a, boardId, "member", r.id, `${row.name || email} joined the board`);
    return shapeMember(r);
  }).then(async (m) => {
    sendSoon();
    if (m.status === "invited" || m.status === "active") {
      await inviteNewMember(a, boardId, m.id);
      // Ask them to confirm the address works (it goes on to Field Guide). A failed email doesn't undo adding them.
      await sendConfirmation(a, m.id, APP_BASE()).catch((e) => console.error("board confirmation email failed:", e?.message ?? e));
    }
    return m;
  });
}

export async function updateMember(a: Actor, boardId: string, memberId: string, input: MemberInput) {
  if (!isId(memberId)) throw new BoardError(404, "No such person on this board.");
  if (input.email !== undefined) throw new BoardError(400, "To change someone's email, add them again with the new address and mark the old entry as former.");
  const cols = memberColumns(input);
  return run(a.userId, async (q) => {
    await need(q, boardId, "manage");
    const [before] = await q("SELECT * FROM board_members WHERE id = $1 AND board_id = $2", [memberId, boardId]);
    await patch(q, "board_members", memberId, boardId, cols);
    const [r] = await q("SELECT * FROM board_members WHERE id = $1", [memberId]);
    await log(q, a, boardId, `updated ${r.name || r.email}`, Object.keys(cols).filter((k) => (cols as any)[k] !== undefined));
    // Field Guide keeps board service (officer, term, joining and leaving) and the person's name.
    const serviceChanged = ["officer", "term_start", "term_end", "status", "kind", "voting"].some((k) => String(before?.[k] ?? "") !== String(r[k] ?? ""));
    if (serviceChanged && (servesOnBoard(r) || r.fg_board_service_id || (before && servesOnBoard(before)))) await enqueue(q, a, boardId, "member", r.id, `${r.name || r.email}: board service changed`);
    if (cols.name && cols.name !== (before?.name ?? "")) await enqueue(q, a, boardId, "person", r.id, `${before?.name || r.email} renamed ${cols.name}`, { name: cols.name });
    return shapeMember(r);
  }).then((m) => { sendSoon(); return m; });
}

/** Take a person off the board. People who served stay in the record as former; prospects are deleted. */
export async function removeMember(a: Actor, boardId: string, memberId: string) {
  if (!isId(memberId)) throw new BoardError(404, "No such person on this board.");
  return run(a.userId, async (q) => {
    await need(q, boardId, "manage");
    const [r] = await q("SELECT * FROM board_members WHERE id = $1 AND board_id = $2", [memberId, boardId]);
    if (!r) throw new BoardError(404, "No such person on this board.");
    if (r.status === "prospect") await q("DELETE FROM board_members WHERE id = $1", [memberId]);
    else await q("UPDATE board_members SET status = 'former', officer = NULL, term_end = LEAST(coalesce(term_end, current_date), current_date) WHERE id = $1", [memberId]);
    await log(q, a, boardId, `removed ${r.name || r.email}`);
    if (r.status !== "prospect" && (servesOnBoard(r) || r.fg_board_service_id)) await enqueue(q, a, boardId, "member", r.id, `${r.name || r.email} left the board`);
    return { removed: true, kept: r.status !== "prospect" };
  }).then((x) => { sendSoon(); return x; });
}

/** A board member's own onboarding checklist, conflict of interest disclosure and signed commitments. */
export async function updateMe(a: Actor, boardId: string, input: { onboarding?: unknown; coiDisclosedOn?: unknown; commitmentsSignedOn?: unknown }) {
  const cols = memberColumns({ onboarding: input.onboarding, coiDisclosedOn: input.coiDisclosedOn, commitmentsSignedOn: input.commitmentsSignedOn });
  return run(a.userId, async (q) => {
    await need(q, boardId, "view");
    const [r] = await q<{ ok: boolean }>("SELECT wf_board_update_me($1, $2, $3, $4) AS ok", [boardId, cols.onboarding ?? null, cols.coi_disclosed_on ?? null, cols.commitments_signed_on ?? null]);
    if (!r?.ok) throw new BoardError(403, "You aren't a member of this board.");
    await log(q, a, boardId, "updated their own onboarding", Object.keys(input).filter((k) => (input as any)[k] !== undefined));
    return { ok: true };
  });
}

// ---------- the year ----------

/**
 * Lay out a school year from Wildflower's calendar: the meetings, with the decisions due at each, and
 * the dated tasks between them. Safe to run again: it only adds what is missing.
 */
export async function planSchoolYear(a: Actor, boardId: string, schoolYear: number) {
  if (!Number.isInteger(schoolYear) || schoolYear < 2000 || schoolYear > 2100) throw new BoardError(400, "School year must be the year it starts, like 2026.");
  return run(a.userId, async (q) => {
    await need(q, boardId, "edit");
    const [row] = await q("SELECT * FROM board_boards WHERE id = $1", [boardId]);
    const board = shapeBoard(row, null);
    const plan = planYear(boardFacts(board), schoolYear);
    // Quarter keys repeat each fiscal year. Including the previous June in a
    // July-start year silently removed the next Q4 meeting from packet choices.
    const start = (y: number) => `${y}-${pad(board.fiscalYearStartMonth)}-01`;
    const yearStart = start(schoolYear), yearEnd = addDays(start(schoolYear + 1), -1);
    const existing = await q("SELECT id, plan_key, meets_on FROM board_meetings WHERE board_id = $1 AND plan_key IS NOT NULL AND meets_on BETWEEN $2 AND $3", [boardId, yearStart, yearEnd]);
    const byKey = new Map<string, string>(existing.map((m: any) => [m.plan_key, m.id]));
    let addedMeetings = 0, addedItems = 0;
    for (const m of plan.meetings) {
      if (byKey.has(m.key)) continue;
      const [r] = await q("INSERT INTO board_meetings (board_id, title, plan_key, meets_on, topic) VALUES ($1, $2, $3, $4, $5) RETURNING id", [boardId, m.title, m.key, m.meetsOn, m.topic]);
      byKey.set(m.key, r.id); addedMeetings++;
    }
    const have = new Set((await q("SELECT title, due_on FROM board_calendar_items WHERE board_id = $1 AND school_year = $2", [boardId, schoolYear])).map((r: any) => `${r.title}|${day(r.due_on)}`));
    for (const it of plan.items) {
      if (have.has(`${it.title}|${it.dueOn}`) ) continue;
      await q(`INSERT INTO board_calendar_items (board_id, school_year, title, kind, detail, source, due_on, meeting_id) VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
        [boardId, schoolYear, it.title, it.kind, it.detail ?? "", it.source, it.dueOn, it.meetingKey ? byKey.get(it.meetingKey) ?? null : null]);
      addedItems++;
    }
    // New meetings get Wildflower's default agenda, with the year's decisions for that meeting.
    for (const m of plan.meetings) {
      const id = byKey.get(m.key);
      if (!id) continue;
      const [{ n }] = await q<{ n: number }>("SELECT count(*)::int AS n FROM board_agenda_items WHERE meeting_id = $1", [id]);
      if (!n) await seedAgenda(q, boardId, id);
    }
    if (addedMeetings || addedItems) await log(q, a, boardId, `planned the ${schoolYearLabel(schoolYear)} school year`, { addedMeetings, addedItems });
    return { schoolYear, label: plan.label, addedMeetings, addedItems, notes: plan.notes };
  });
}

/** A meeting takes a place in Wildflower's calendar when it is within this many days of the usual date. */
const NEAR_DAYS = 45;

/**
 * Add the meetings a board agreed to (schedule.ts proposes them). Each of the year's usual meetings that has none yet
 * goes to the nearest new meeting, so the decisions Wildflower's calendar asks for come up at it. Meetings stay
 * unconfirmed, and one already on the calendar (same date and title) is not added twice.
 */
export async function acceptMeetings(a: Actor, boardId: string, input: { meetings?: unknown }): Promise<{ added: number; skipped: number }> {
  const list = input.meetings, t = today();
  if (!Array.isArray(list) || !list.length || list.length > 40) throw new BoardError(400, "Give between 1 and 40 meetings.");
  const wanted = list.map((m: any) => {
    const c = meetingColumns({ title: m?.title, meetsOn: m?.meetsOn, startTime: m?.startTime });
    if (!c.meets_on) throw new BoardError(400, "Give every meeting a date.");
    if (c.meets_on < t) throw new BoardError(400, `${c.meets_on} has already passed.`);
    return { title: c.title || "Board meeting", meetsOn: c.meets_on as string, startTime: c.start_time ?? null };
  }).sort((x, y) => x.meetsOn.localeCompare(y.meetsOn));
  return run(a.userId, async (q) => {
    await need(q, boardId, "edit");
    await q("SELECT pg_advisory_xact_lock(hashtextextended('board_schedule:' || $1, 0))", [boardId]); // two clicks add one schedule
    const [row] = await q("SELECT * FROM board_boards WHERE id = $1", [boardId]);
    const board = shapeBoard(row, null), start = board.fiscalYearStartMonth;
    const live = (await q("SELECT id, title, plan_key, meets_on FROM board_meetings WHERE board_id = $1 AND archived_at IS NULL AND status <> 'cancelled'", [boardId]))
      .map((m: any) => ({ id: m.id as string, title: m.title as string, key: m.plan_key as string | null, on: day(m.meets_on)! }));
    const added: { id: string; key: string | null; on: string; title: string }[] = [];
    for (const m of wanted) {
      if ([...live, ...added].some((x) => x.on === m.meetsOn && x.title === m.title)) continue;
      const [r] = await q("INSERT INTO board_meetings (board_id, title, meets_on, start_time) VALUES ($1, $2, $3, $4) RETURNING id", [boardId, m.title, m.meetsOn, m.startTime]);
      added.push({ id: r.id, key: null, on: m.meetsOn, title: m.title });
    }
    for (const y of Array.from(new Set(added.map((m) => schoolYearOf(m.on, start))))) {
      const usual = planYear(boardFacts(board), y).meetings;
      const byKey = new Map(live.filter((m) => m.key && schoolYearOf(m.on, start) === y).map((m) => [m.key!, m]));
      const gap = (m: { on: string }, p: { meetsOn: string }) => Math.abs(daysBetween(m.on, p.meetsOn));
      const pairs = usual.filter((p) => !byKey.has(p.key))
        .flatMap((p) => added.filter((m) => schoolYearOf(m.on, start) === y && gap(m, p) <= NEAR_DAYS).map((m) => ({ p, m })))
        .sort((x, z) => gap(x.m, x.p) - gap(z.m, z.p));
      for (const { p, m } of pairs) {
        if (m.key || byKey.has(p.key)) continue;
        m.key = p.key; byKey.set(p.key, m);
        await q("UPDATE board_meetings SET plan_key = $2, topic = $3 WHERE id = $1", [m.id, p.key, p.topic]);
      }
      // The year's decisions, laid out over the meetings this board really has.
      const { items } = planYear(boardFacts(board), y, Object.fromEntries(usual.map((p) => [p.key, byKey.get(p.key)?.on ?? null])));
      const planned = (await q("SELECT 1 FROM board_calendar_items WHERE board_id = $1 AND school_year = $2 LIMIT 1", [boardId, y])).length > 0;
      for (const it of items) {
        const at = it.meetingKey ? byKey.get(it.meetingKey) : undefined;
        if (!planned) {
          if (it.dueOn < t) continue;
          await q("INSERT INTO board_calendar_items (board_id, school_year, title, kind, detail, source, due_on, meeting_id) VALUES ($1, $2, $3, $4, $5, $6, $7, $8)",
            [boardId, y, it.title, it.kind, it.detail ?? "", it.source, it.dueOn, at?.id ?? null]);
        } else if (at && added.some((m) => m.id === at.id)) {
          // The year is laid out already: what was waiting on no meeting, or on one since archived or cancelled, moves to the new one.
          await q(`UPDATE board_calendar_items SET meeting_id = $4, due_on = $5 WHERE id = (
              SELECT c.id FROM board_calendar_items c LEFT JOIN board_meetings m ON m.id = c.meeting_id
              WHERE c.board_id = $1 AND c.school_year = $2 AND c.title = $3 AND c.status = 'open' AND c.kind <> 'task'
                AND (m.id IS NULL OR m.archived_at IS NOT NULL OR m.status = 'cancelled')
              ORDER BY abs(c.due_on - $5::date) LIMIT 1)`, [boardId, y, it.title, at.id, at.on]);
        }
      }
    }
    for (const m of added) await seedAgenda(q, boardId, m.id);
    if (added.length) await log(q, a, boardId, `added ${added.length} ${added.length === 1 ? "meeting" : "meetings"} from a proposed schedule`, { meetings: added.map((m) => m.on) });
    return { added: added.length, skipped: wanted.length - added.length };
  });
}

/** The board's agenda template (its own, or Wildflower's default), with the year's items for this meeting. */
async function seedAgenda(q: Q, boardId: string, meetingId: string) {
  const [b] = await q("SELECT agenda_template FROM board_boards WHERE id = $1", [boardId]);
  const template: { section: string; title: string; minutes: number | null; source?: string }[] = b?.agenda_template ?? DEFAULT_AGENDA;
  const due = (await q("SELECT id, title, kind, detail, source FROM board_calendar_items WHERE meeting_id = $1 AND board_id = $2 ORDER BY due_on, title", [meetingId, boardId]));
  const items: { section: string; title: string; minutes: number | null; source: string | null; notes: string; calendarItemId: string | null }[] = [];
  for (const d of template) {
    if (d.section === "closing" && due.length && !items.some((i) => i.calendarItemId)) {
      for (const c of due) items.push({ section: c.kind === "decision" || c.kind === "approval" ? "decision" : c.kind === "report" ? "report" : "discussion", title: c.title, minutes: 10, source: c.source, notes: c.detail ?? "", calendarItemId: c.id });
    }
    items.push({ section: d.section, title: d.title, minutes: d.minutes, source: d.source ?? null, notes: "", calendarItemId: null });
  }
  let pos = 0;
  for (const it of items) {
    await q("INSERT INTO board_agenda_items (meeting_id, board_id, position, section, title, minutes, source, notes, calendar_item_id) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)",
      [meetingId, boardId, pos += 10, it.section, it.title, it.minutes, it.source, it.notes, it.calendarItemId]);
  }
}

export async function getYear(userId: string, boardId: string, schoolYear: number) {
  return run(userId, async (q) => {
    await need(q, boardId, "view");
    const [row] = await q("SELECT * FROM board_boards WHERE id = $1", [boardId]);
    const items = (await q("SELECT * FROM board_calendar_items WHERE board_id = $1 AND school_year = $2 ORDER BY due_on, title", [boardId, schoolYear])).map(shapeCalendar);
    const plan = planYear(boardFacts(shapeBoard(row, null)), schoolYear);
    const ids = Array.from(new Set(items.map((i) => i.meetingId).filter(Boolean)));
    const meetings = ids.length ? (await q("SELECT * FROM board_meetings WHERE id = ANY($1::uuid[]) ORDER BY meets_on", [ids])).map(shapeMeeting) : [];
    return { schoolYear, label: schoolYearLabel(schoolYear), planned: items.length > 0, items, meetings, notes: plan.notes };
  });
}

export async function updateCalendarItem(a: Actor, boardId: string, itemId: string, input: { status?: unknown; note?: unknown; dueOn?: unknown; meetingId?: unknown; title?: unknown; kind?: unknown; detail?: unknown }) {
  if (!isId(itemId)) throw new BoardError(404, "No such item on this board's year.");
  const status = oneOf(input.status, "Status", ["open", "done", "skipped"] as const);
  const meetingId = input.meetingId === undefined ? undefined : input.meetingId === null ? null : isId(input.meetingId) ? input.meetingId : (() => { throw new BoardError(400, "meetingId must be a meeting id."); })();
  return run(a.userId, async (q) => {
    await need(q, boardId, "edit");
    await patch(q, "board_calendar_items", itemId, boardId, {
      status, done_on: status === undefined ? undefined : status === "done" ? today() : null,
      note: str(input.note, "Note", 2000), due_on: date(input.dueOn, "Due date") ?? undefined, meeting_id: meetingId,
      title: str(input.title, "Title", 300) || undefined, detail: str(input.detail, "Detail", 5000),
      kind: oneOf(input.kind, "Kind", ["decision", "approval", "review", "report", "task"] as const),
    });
    const [r] = await q("SELECT * FROM board_calendar_items WHERE id = $1", [itemId]);
    if (status) await log(q, a, boardId, `marked "${r.title}" ${status}`);
    return shapeCalendar(r);
  });
}

/** Add the board's own item to its year (a custom decision, review or task). */
export async function addCalendarItem(a: Actor, boardId: string, input: { title?: unknown; kind?: unknown; detail?: unknown; dueOn?: unknown; meetingId?: unknown }) {
  const title = str(input.title, "Title", 300, { required: true })!;
  const dueOn = date(input.dueOn, "Due date");
  if (!dueOn) throw new BoardError(400, "Give the item a due date.");
  const meetingId = input.meetingId === undefined || input.meetingId === null ? null : isId(input.meetingId) ? input.meetingId : (() => { throw new BoardError(400, "meetingId must be a meeting id."); })();
  return run(a.userId, async (q) => {
    await need(q, boardId, "edit");
    const [b] = await q("SELECT fiscal_year_start_month FROM board_boards WHERE id = $1", [boardId]);
    const [r] = await q(`INSERT INTO board_calendar_items (board_id, school_year, title, kind, detail, due_on, meeting_id) VALUES ($1, $2, $3, $4, $5, $6, $7) RETURNING *`,
      [boardId, schoolYearOf(dueOn, b.fiscal_year_start_month), title, oneOf(input.kind, "Kind", ["decision", "approval", "review", "report", "task"] as const) ?? "task", str(input.detail, "Detail", 5000) ?? "", dueOn, meetingId]);
    await log(q, a, boardId, `added "${title}" to the board's year`);
    return shapeCalendar(r);
  });
}

export async function deleteCalendarItem(a: Actor, boardId: string, itemId: string) {
  if (!isId(itemId)) throw new BoardError(404, "No such item on this board's year.");
  return run(a.userId, async (q) => {
    await need(q, boardId, "edit");
    const rows = await q("DELETE FROM board_calendar_items WHERE id = $1 AND board_id = $2 RETURNING title", [itemId, boardId]);
    if (!rows.length) throw new BoardError(404, "No such item on this board's year.");
    await log(q, a, boardId, `took "${rows[0].title}" off the board's year`);
    return { deleted: true };
  });
}

// ---------- meetings ----------
function meetingFactsOf(m: Meeting, decisions: AgendaItem[]) {
  return {
    meetsOn: m.meetsOn, status: m.status, noticeSentOn: m.noticeSentOn, packetSentOn: m.packetSentOn,
    booksReconciledThrough: m.booksReconciledThrough, minutesStatus: m.minutesStatus, attendance: m.attendance,
    confirmed: m.confirmed, rsvp: Object.fromEntries(Object.entries(m.rsvp).map(([k, v]) => [k, v.answer])),
    decisions: decisions.filter((d) => d.section === "decision").map((d) => ({ title: d.title, motion: d.motion, outcome: d.outcome, yes: d.votesYes, no: d.votesNo, abstain: d.votesAbstain })),
  };
}

export async function listMeetings(userId: string, boardId: string) {
  return run(userId, async (q) => {
    await need(q, boardId, "view");
    return (await q("SELECT * FROM board_meetings WHERE board_id = $1 ORDER BY meets_on DESC", [boardId])).map(shapeMeeting);
  });
}

export interface MeetingInput {
  title?: unknown; meetsOn?: unknown; startTime?: unknown; location?: unknown; kind?: unknown; status?: unknown; topic?: unknown;
  noticeSentOn?: unknown; packetSentOn?: unknown; booksReconciledThrough?: unknown; packetLinks?: unknown; attendance?: unknown;
  guests?: unknown; minutes?: unknown; minutesStatus?: unknown; rawNotes?: unknown;
  videoLink?: unknown; durationMinutes?: unknown; confirmed?: unknown;
}
function meetingColumns(i: MeetingInput) {
  const start = str(i.startTime, "Start time", 5);
  if (start && !/^[0-2]\d:[0-5]\d$/.test(start)) throw new BoardError(400, "Start time must look like 18:30.");
  let links: string | undefined;
  if (i.packetLinks !== undefined) {
    if (!Array.isArray(i.packetLinks) || i.packetLinks.length > 30) throw new BoardError(400, "Packet links must be a list of up to 30 { title, url }.");
    links = JSON.stringify(i.packetLinks.map((l: any) => {
      const url = str(l?.url, "Link", 2000, { required: true })!;
      if (!/^https:\/\/\S+$/.test(url)) throw new BoardError(400, "Packet links must start with https://");
      return { title: str(l?.title, "Link title", 200) || url, url };
    }));
  }
  let attendance: string | undefined;
  if (i.attendance !== undefined) {
    if (!i.attendance || typeof i.attendance !== "object" || Array.isArray(i.attendance)) throw new BoardError(400, "Attendance must map each member id to present, remote or absent.");
    const clean: Record<string, string> = {};
    for (const [k, v] of Object.entries(i.attendance as Record<string, unknown>)) {
      if (!isId(k) || !["present", "remote", "absent"].includes(String(v))) throw new BoardError(400, "Attendance must map each member id to present, remote or absent.");
      clean[k] = String(v);
    }
    attendance = JSON.stringify(clean);
  }
  return {
    title: str(i.title, "Title", 200), meets_on: date(i.meetsOn, "Meeting date") ?? undefined, start_time: start === undefined ? undefined : start || null,
    location: str(i.location, "Location", 500), video_link: link(i.videoLink, "Video link"),
    duration_minutes: int(i.durationMinutes, "Length in minutes", 15, 600), confirmed: bool(i.confirmed, "Confirmed"),
    kind: oneOf(i.kind, "Kind", ["regular", "special", "annual"] as const),
    status: oneOf(i.status, "Status", ["planned", "held", "cancelled"] as const), topic: str(i.topic, "Topic", 500),
    notice_sent_on: date(i.noticeSentOn, "Notice sent"), packet_sent_on: date(i.packetSentOn, "Packet sent"),
    books_reconciled_through: date(i.booksReconciledThrough, "Books reconciled through"), packet_links: links, attendance,
    guests: str(i.guests, "Guests", 2000),
    raw_notes: i.rawNotes === undefined ? undefined : typeof i.rawNotes === "string" && i.rawNotes.length <= 300000 ? i.rawNotes : (() => { throw new BoardError(400, "Notes or transcript must be text (at most 300,000 characters)."); })(),
    minutes: i.minutes === undefined ? undefined : typeof i.minutes === "string" && i.minutes.length <= 100000 ? i.minutes : (() => { throw new BoardError(400, "Minutes must be text (at most 100,000 characters)."); })(),
    minutes_status: oneOf(i.minutesStatus, "Minutes status", ["none", "draft", "approved"] as const),
  };
}

/** Add a meeting (with Wildflower's default agenda unless told otherwise). */
export async function createMeeting(a: Actor, boardId: string, input: MeetingInput & { defaultAgenda?: boolean }) {
  const cols = meetingColumns(input);
  if (!cols.meets_on) throw new BoardError(400, "Give the meeting a date.");
  const id = await run(a.userId, async (q) => {
    await need(q, boardId, "edit");
    const set = Object.entries({ ...cols, title: cols.title || (cols.kind === "special" ? "Special board meeting" : "Board meeting") }).filter(([, v]) => v !== undefined);
    const [r] = await q(`INSERT INTO board_meetings (board_id, ${set.map(([c]) => c).join(", ")}) VALUES ($1, ${set.map((_, i) => `$${i + 2}`).join(", ")}) RETURNING id, title`, [boardId, ...set.map(([, v]) => v)]);
    if (input.defaultAgenda !== false) await seedAgenda(q, boardId, r.id);
    if (cols.confirmed && !cols.start_time) throw new BoardError(400, "Set a start time before confirming the meeting.");
    await log(q, a, boardId, `added the meeting "${r.title}" on ${cols.meets_on}`);
    return r.id as string;
  });
  if (cols.confirmed) await sendInvites(a, boardId, id, "REQUEST");
  return getMeeting(a.userId, boardId, id);
}

/** One meeting: agenda, who is expected, decisions and votes, minutes, its resolutions and follow-ups, and checks. */
export async function getMeeting(userId: string, boardId: string, meetingId: string) {
  if (!isId(meetingId)) throw new BoardError(404, "No such meeting on this board.");
  return run(userId, async (q) => {
    const role = await need(q, boardId, "view");
    const [r] = await q("SELECT * FROM board_meetings WHERE id = $1 AND board_id = $2", [meetingId, boardId]);
    if (!r) throw new BoardError(404, "No such meeting on this board.");
    const meeting = shapeMeeting(r);
    const [b] = await q("SELECT * FROM board_boards WHERE id = $1", [boardId]);
    const board = shapeBoard(b, role);
    const agenda = (await q("SELECT * FROM board_agenda_items WHERE meeting_id = $1 ORDER BY position, created_at", [meetingId])).map(shapeAgenda);
    const members = (await q("SELECT * FROM board_members WHERE board_id = $1 AND status IN ('invited', 'active') ORDER BY coalesce(name, email)", [boardId])).map(shapeMember);
    const calendar = (await q("SELECT * FROM board_calendar_items WHERE meeting_id = $1 ORDER BY due_on", [meetingId])).map(shapeCalendar);
    const resolutions = (await q("SELECT *, wf_board_plan_vote(board_id, id) AS plan_vote FROM board_resolutions WHERE meeting_id = $1 ORDER BY created_at", [meetingId])).map(shapeResolution);
    const actions = (await q("SELECT * FROM board_action_items WHERE meeting_id = $1 ORDER BY created_at", [meetingId])).map(shapeAction);
    const [prev] = await q("SELECT id, title, meets_on, minutes_status FROM board_meetings WHERE board_id = $1 AND meets_on < $2 AND status = 'held' ORDER BY meets_on DESC LIMIT 1", [boardId, meeting.meetsOn]);
    const v = votingIds(members);
    const [me] = await q<{ id: string }>("SELECT id FROM board_members WHERE board_id = $1 AND status IN ('invited', 'active') AND email IN (SELECT wf_my_emails()) ORDER BY voting DESC LIMIT 1", [boardId]);
    const coming = members.filter((x) => x.voting && meeting.rsvp[x.id]?.answer === "yes").length;
    const votes = await votesFor(q, [...agenda.map((x) => x.id), ...resolutions.map((x) => x.id)]);
    return {
      board: { id: board.id, name: board.name, role, quorumNumber: board.quorumNumber, noticeDays: board.noticeDays, openMeetings: board.openMeetings, videoLink: board.videoLink, timeZone: board.timeZone, autoInvites: board.autoInvites },
      videoLink: meeting.videoLink ?? board.videoLink, myMemberId: me?.id ?? null, votes,
      myVotingMemberId: members.find((x) => x.id === me?.id && x.voting)?.id ?? null,
      expected: { votingYes: coming, quorumExpected: coming >= quorumOf(rules(board), v.length) },
      meeting, agenda, calendar, resolutions, actions,
      members: members.map((m) => ({ id: m.id, name: m.name, email: m.email, kind: m.kind, voting: m.voting, officer: m.officer })),
      quorum: quorumOf(rules(board), v.length),
      previous: prev ? { id: prev.id, title: prev.title, meetsOn: day(prev.meets_on), minutesStatus: prev.minutes_status } : null,
      checks: meetingChecks(meetingFactsOf(meeting, agenda), rules(board), v, today()),
      totalMinutes: agenda.reduce((s, x) => s + (x.minutes ?? 0), 0),
    };
  });
}

/**
 * Change a meeting. Setting minutesStatus to "approved" is the board's approval of the minutes and
 * locks them; only the web app does that (allowApprove), never Claude.
 */
export async function updateMeeting(a: Actor, boardId: string, meetingId: string, input: MeetingInput, opts: { allowApprove?: boolean } = {}) {
  if (!isId(meetingId)) throw new BoardError(404, "No such meeting on this board.");
  const cols = meetingColumns(input);
  if (cols.minutes_status === "approved" && !opts.allowApprove) throw new BoardError(403, "Minutes are approved by the board, in the web app, once it has voted on them.");
  if (cols.minutes_status === "approved") notThroughClaude(a);
  const action = await run(a.userId, async (q) => {
    await need(q, boardId, "edit");
    const [before] = await q("SELECT * FROM board_meetings WHERE id = $1 AND board_id = $2", [meetingId, boardId]);
    if (!before) throw new BoardError(404, "No such meeting on this board.");
    await patch(q, "board_meetings", meetingId, boardId, cols);
    const [r] = await q("SELECT * FROM board_meetings WHERE id = $1", [meetingId]);
    if (r.confirmed && r.status === "planned" && !r.start_time) throw new BoardError(400, "Set a start time before confirming the meeting.");
    // Minutes record a meeting that happened. Approving them for one still planned (or cancelled) put a "Board
    // minutes" document in Field Guide for a meeting that had not taken place.
    if (cols.minutes_status === "approved" && before.minutes_status !== "approved") {
      if (r.status !== "held") throw new BoardError(400, "Mark the meeting as held before approving its minutes.");
      if (day(r.meets_on)! > today()) throw new BoardError(400, "This meeting's date is still ahead. Minutes can be approved once it has been held.");
    }
    const changed = Object.keys(cols).filter((k) => (cols as any)[k] !== undefined);
    await log(q, a, boardId, cols.minutes_status === "approved" ? `approved the minutes of "${r.title}"` : `updated the meeting "${r.title}"`, changed);
    if (cols.minutes_status === "approved" && before.minutes_status !== "approved") {
      await enqueue(q, a, boardId, "document", meetingId, `Minutes of ${r.title} (${day(r.meets_on)})`, {
        type: "Board minutes", date: day(r.meets_on), link: `${APP_BASE()}/board/${boardId}/meetings/${meetingId}`,
        notes: `${r.title}. Approved ${day(r.minutes_approved_on) ?? today()} in MyWildflower.`,
      });
      sendSoon();
    }
    // Calendar invitations: on confirming, when the time or place changes, and when it is cancelled.
    if (before.invites_sent_at && before.status === "planned" && (r.status === "cancelled" || (before.confirmed && !r.confirmed))) return "CANCEL" as const;
    const moved = ["meets_on", "start_time", "location", "video_link", "duration_minutes", "title"].some((k) => String(before[k] ?? "") !== String(r[k] ?? ""));
    if (r.confirmed && r.status === "planned" && (!before.confirmed || (moved && before.invites_sent_at))) return "REQUEST" as const;
    return null;
  });
  if (action) await sendInvites(a, boardId, meetingId, action);
  return getMeeting(a.userId, boardId, meetingId);
}

/**
 * Archive a meeting, or bring it back. Archived meetings leave the lists, checks, attendance and the public page but
 * stay in the record. Archiving a planned meeting that invitations went out for cancels it first, so calendars update.
 */
export async function archiveMeeting(a: Actor, boardId: string, meetingId: string, archived: unknown) {
  if (!isId(meetingId)) throw new BoardError(404, "No such meeting on this board.");
  const on = bool(archived, "Archived") ?? true;
  const r = await run(a.userId, async (q) => {
    await need(q, boardId, "edit");
    const [m] = await q("SELECT title, status, invites_sent_at, archived_at FROM board_meetings WHERE id = $1 AND board_id = $2", [meetingId, boardId]);
    if (!m) throw new BoardError(404, "No such meeting on this board.");
    return m;
  });
  if (on && r.status === "planned" && r.invites_sent_at) await updateMeeting(a, boardId, meetingId, { status: "cancelled" });
  await run(a.userId, async (q) => {
    await q("UPDATE board_meetings SET archived_at = CASE WHEN $2 THEN coalesce(archived_at, now()) ELSE NULL END WHERE id = $1", [meetingId, on]);
    await log(q, a, boardId, `${on ? "archived" : "brought back"} the meeting "${r.title}"`);
  });
  return { archived: on };
}

export async function deleteMeeting(a: Actor, boardId: string, meetingId: string) {
  if (!isId(meetingId)) throw new BoardError(404, "No such meeting on this board.");
  return run(a.userId, async (q) => {
    await need(q, boardId, "edit");
    const [r] = await q("SELECT title, status, minutes_status, invites_sent_at FROM board_meetings WHERE id = $1 AND board_id = $2", [meetingId, boardId]);
    if (!r) throw new BoardError(404, "No such meeting on this board.");
    if (r.status === "held" || r.minutes_status !== "none") throw new BoardError(400, "A meeting that was held, or has minutes, stays in the record. Mark it cancelled instead.");
    if (r.invites_sent_at) throw new BoardError(400, "Invitations went out for this meeting. Mark it cancelled instead, so calendars are updated.");
    await q("DELETE FROM board_meetings WHERE id = $1", [meetingId]);
    await log(q, a, boardId, `deleted the meeting "${r.title}"`);
    return { deleted: true };
  });
}

export interface AgendaInput {
  id?: unknown; position?: unknown; section?: unknown; title?: unknown; minutes?: unknown; presenter?: unknown; notes?: unknown; motion?: unknown;
  closest?: unknown; outcome?: unknown; movedBy?: unknown; secondedBy?: unknown; votesYes?: unknown; votesNo?: unknown; votesAbstain?: unknown; recused?: unknown;
}
/** Add an agenda item (no id) or change one. Outcomes and votes are recorded on the same item. */
export async function saveAgendaItem(a: Actor, boardId: string, meetingId: string, input: AgendaInput) {
  if (!isId(meetingId)) throw new BoardError(404, "No such meeting on this board.");
  // What the board decided and how it voted is recorded in the meeting, in the web app.
  if ((["outcome", "movedBy", "secondedBy", "votesYes", "votesNo", "votesAbstain", "recused"] as const).some((k) => input[k] !== undefined)) notThroughClaude(a);
  const cols = {
    position: int(input.position, "Position", 0, 100000) ?? undefined,
    section: oneOf(input.section, "Section", ["opening", "consent", "report", "discussion", "decision", "closing"] as const),
    title: str(input.title, "Title", 300), minutes: int(input.minutes, "Minutes", 0, 600), presenter: str(input.presenter, "Presenter", 200),
    notes: str(input.notes, "Notes", 20000), motion: str(input.motion, "Motion", 5000), closest: str(input.closest, "Who is closest", 500),
    outcome: input.outcome === null || input.outcome === "" ? null : oneOf(input.outcome, "Outcome", ["approved", "not_approved", "tabled", "discussed"] as const),
    moved_by: str(input.movedBy, "Moved by", 200), seconded_by: str(input.secondedBy, "Seconded by", 200),
    votes_yes: int(input.votesYes, "Yes votes", 0, 50), votes_no: int(input.votesNo, "No votes", 0, 50), votes_abstain: int(input.votesAbstain, "Abstentions", 0, 50),
    recused: str(input.recused, "Recused", 500),
  };
  return run(a.userId, async (q) => {
    await need(q, boardId, "edit");
    const [m] = await q("SELECT id FROM board_meetings WHERE id = $1 AND board_id = $2", [meetingId, boardId]);
    if (!m) throw new BoardError(404, "No such meeting on this board.");
    let id = input.id as string | undefined;
    if (id !== undefined) {
      if (!isId(id)) throw new BoardError(404, "No such agenda item.");
      const set = Object.entries(cols).filter(([, v]) => v !== undefined);
      if (cols.title === "") throw new BoardError(400, "An agenda item needs a title.");
      if (set.length) {
        const rows = await q(`UPDATE board_agenda_items SET ${set.map(([c], i) => `${c} = $${i + 3}`).join(", ")} WHERE id = $1 AND meeting_id = $2 RETURNING id`, [id, meetingId, ...set.map(([, v]) => v)]);
        if (!rows.length) throw new BoardError(404, "No such agenda item.");
      }
    } else {
      if (!cols.title) throw new BoardError(400, "An agenda item needs a title.");
      if (cols.position === undefined) {
        // New items go before the closing items.
        const [p] = await q<{ p: number | null }>("SELECT min(position) AS p FROM board_agenda_items WHERE meeting_id = $1 AND section = 'closing'", [meetingId]);
        const [last] = await q<{ p: number | null }>("SELECT max(position) AS p FROM board_agenda_items WHERE meeting_id = $1 AND section <> 'closing'", [meetingId]);
        cols.position = p?.p != null ? (Math.max(last?.p ?? 0, p.p - 10) + p.p) / 2 | 0 : (last?.p ?? 0) + 10;
        if (cols.position === (last?.p ?? -1)) cols.position += 1;
      }
      const set = Object.entries(cols).filter(([, v]) => v !== undefined);
      const [r] = await q(`INSERT INTO board_agenda_items (meeting_id, board_id, ${set.map(([c]) => c).join(", ")}) VALUES ($1, $2, ${set.map((_, i) => `$${i + 3}`).join(", ")}) RETURNING id`, [meetingId, boardId, ...set.map(([, v]) => v)]);
      id = r.id;
    }
    const [row] = await q("SELECT * FROM board_agenda_items WHERE id = $1", [id]);
    if (cols.outcome) await log(q, a, boardId, `recorded "${row.title}": ${cols.outcome.replace("_", " ")}`);
    return shapeAgenda(row);
  });
}

export async function deleteAgendaItem(a: Actor, boardId: string, meetingId: string, itemId: string) {
  if (!isId(meetingId) || !isId(itemId)) throw new BoardError(404, "No such agenda item.");
  return run(a.userId, async (q) => {
    await need(q, boardId, "edit");
    const rows = await q("DELETE FROM board_agenda_items WHERE id = $1 AND meeting_id = $2 AND board_id = $3 RETURNING id, resolution_id", [itemId, meetingId, boardId]);
    if (!rows.length) throw new BoardError(404, "No such agenda item.");
    // Taking a draft resolution's item off the agenda takes the resolution off this meeting too.
    if (rows[0].resolution_id) await q("UPDATE board_resolutions SET meeting_id = NULL WHERE id = $1 AND meeting_id = $2 AND status = 'draft'", [rows[0].resolution_id, meetingId]);
    return { deleted: true };
  });
}

/**
 * A first draft of the minutes from the agenda, attendance and recorded outcomes, in the shape the
 * Secretary role and the minutes guidance ask for. The secretary edits it; the board approves it.
 */
export async function minutesDraft(userId: string, boardId: string, meetingId: string): Promise<{ text: string }> {
  const m = await getMeeting(userId, boardId, meetingId);
  const name = (id: string) => { const x = m.members.find((p) => p.id === id); return x ? x.name || x.email : null; };
  const by = (s: string) => Object.entries(m.meeting.attendance).filter(([, v]) => v === s).map(([k]) => name(k)).filter(Boolean);
  const present = [...by("present"), ...by("remote").map((n) => `${n} (remote)`)];
  const absent = by("absent");
  const votersPresent = m.members.filter((p) => p.voting && (m.meeting.attendance[p.id] === "present" || m.meeting.attendance[p.id] === "remote")).length;
  const lines = [
    `Minutes of the ${m.meeting.title}`,
    `${m.board.name}`,
    `Date: ${m.meeting.meetsOn}${m.meeting.startTime ? `, called to order at ${m.meeting.startTime}` : ""}${m.meeting.location ? `, ${m.meeting.location}` : ""}`,
    "",
    `Present: ${present.join(", ") || "[record attendance]"}`,
    `Absent: ${absent.join(", ") || "none"}`,
    m.meeting.guests ? `Also present: ${m.meeting.guests}` : "",
    `Quorum: ${votersPresent >= m.quorum ? `present (${votersPresent} of the ${m.quorum} needed)` : `NOT present (${votersPresent} of the ${m.quorum} needed)`}`,
    "",
  ].filter((l, i, all) => l !== "" || all[i - 1] !== "");
  for (const it of m.agenda) {
    lines.push(it.title);
    if (it.section === "consent") lines.push(it.outcome === "approved" ? "The consent agenda was approved." : "[Record whether the consent agenda was approved, and anything pulled from it.]");
    if (it.notes && it.section !== "decision") lines.push(`[Summary of the discussion. Notes: ${it.notes.slice(0, 300)}]`);
    if (it.section === "decision") {
      if (it.motion) lines.push(`Motion: ${it.motion}`);
      if (it.movedBy || it.secondedBy) lines.push(`Moved by ${it.movedBy || "[name]"}; seconded by ${it.secondedBy || "[name]"}.`);
      if (it.recused) lines.push(`${it.recused} disclosed a conflict and did not vote.`);
      if (it.votesYes != null || it.votesNo != null) lines.push(`Vote: ${it.votesYes ?? 0} in favor, ${it.votesNo ?? 0} against, ${it.votesAbstain ?? 0} abstaining.`);
      lines.push(it.outcome ? `Outcome: ${it.outcome.replace("_", " ")}.` : "[Outcome]");
    }
    lines.push("");
  }
  if (m.actions.length) {
    lines.push("Follow-ups");
    for (const x of m.actions) lines.push(`- ${x.title}${x.owner ? ` (${x.owner}` : ""}${x.dueOn ? `${x.owner ? ", " : " ("}by ${x.dueOn}` : ""}${x.owner || x.dueOn ? ")" : ""}`);
    lines.push("");
  }
  lines.push("The meeting was adjourned at [time].", "", "Submitted by [Secretary], Secretary. Approved by the board on [date].");
  return { text: lines.join("\n") };
}

// ---------- resolutions ----------
// Only the combined database can verify both sides of a leadership vote.
export async function leadershipOptions(userId: string, boardId: string) {
  return run(userId, async (q) => {
    await need(q, boardId, "edit");
    const [db] = await q("SELECT to_regprocedure('platform.wf_appoint_leader(uuid,text,date)') IS NOT NULL AS ready");
    if (!db.ready) return { enabled: false, roles: [] };
    const roles = await q("SELECT action, appointment, person, label FROM platform.wf_leadership_options($1) ORDER BY label", [boardId]);
    return { enabled: true, roles };
  });
}

export async function proposeLeadership(a: Actor, boardId: string, input: { action?: unknown; appointment?: unknown; person?: unknown; email?: unknown; through?: unknown }) {
  notThroughClaude(a);
  const removal = input?.action === "remove";
  if (removal) {
    if (!isId(input.appointment) || !isId(input.person)) throw new BoardError(400, "Choose a current Teacher Leader.");
  } else {
    if ((input?.action !== "appoint" && input?.action !== "interim") || typeof input.email !== "string" || !input.email.includes("@")) {
      throw new BoardError(400, "Enter a verified MyWildflower email.");
    }
    if (input.action === "interim" ? typeof input.through !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(input.through) : input.through != null) {
      throw new BoardError(400, "Choose a last day for interim appointments only.");
    }
  }
  return run(a.userId, async (q) => {
    await need(q, boardId, "edit");
    const [db] = await q("SELECT to_regprocedure('platform.wf_appoint_leader(uuid,text,date)') IS NOT NULL AS ready");
    if (!db.ready) throw new BoardError(409, "This school is waiting for the shared directory.");
    const [draft] = removal
      ? await q("SELECT platform.wf_propose_leadership($1,$2,$3,$4) AS id", [boardId, input.appointment, input.person, input.action])
      : await q("SELECT platform.wf_appoint_leader($1,$2,$3) AS id", [boardId, input.email, input.through ?? null]);
    const [r] = await q("SELECT * FROM board_resolutions WHERE id=$1", [draft.id]);
    await log(q, a, boardId, `drafted the resolution "${r.title}"`);
    return shapeResolution(r);
  });
}

export async function listResolutions(userId: string, boardId: string) {
  return run(userId, async (q) => {
    await need(q, boardId, "view");
    const rows = (await q("SELECT *, wf_board_plan_vote(board_id, id) AS plan_vote FROM board_resolutions WHERE board_id = $1 ORDER BY coalesce(adopted_on, created_at::date) DESC, created_at DESC", [boardId])).map(shapeResolution);
    const votes = await votesFor(q, rows.map((r) => r.id));
    return rows.map((r) => ({ ...r, votes: votes[r.id] ?? [] }));
  });
}

/** The votes members cast in the app, by item: who voted how. */
async function votesFor(q: Q, itemIds: string[]): Promise<Record<string, { memberId: string; vote: "yes" | "no" | "abstain" }[]>> {
  if (!itemIds.length) return {};
  const rows = await q<{ item_id: string; member_id: string; vote: "yes" | "no" | "abstain" }>("SELECT item_id, member_id, vote FROM board_votes WHERE item_id = ANY($1::uuid[]) ORDER BY at", [itemIds]);
  const out: Record<string, { memberId: string; vote: "yes" | "no" | "abstain" }[]> = {};
  for (const r of rows) (out[r.item_id] ??= []).push({ memberId: r.member_id, vote: r.vote });
  return out;
}

/**
 * A voting member's own vote on a decision or consent item, or on a draft resolution (written consent). null takes
 * the vote back. The item's yes, no and abstain counts follow the votes cast. Web app only: a member votes, not Claude.
 */
export async function castVote(a: Actor, boardId: string, kind: string, itemId: string, vote: unknown) {
  notThroughClaude(a);
  if (kind !== "agenda" && kind !== "resolution") throw new BoardError(404, "Votes are on agenda items and resolutions.");
  if (!isId(itemId)) throw new BoardError(404, "No such item on this board.");
  const v = vote === null || vote === "" ? null : oneOf(vote, "Vote", ["yes", "no", "abstain"] as const);
  return run(a.userId, async (q) => {
    await need(q, boardId, "view");
    const table = kind === "agenda" ? "board_agenda_items" : "board_resolutions";
    const [item] = await q(`SELECT title FROM ${table} WHERE id = $1 AND board_id = $2`, [itemId, boardId]);
    if (!item) throw new BoardError(404, "No such item on this board.");
    const [r] = await q<{ id: string | null }>("SELECT wf_board_vote($1, $2, $3) AS id", [kind, itemId, v ?? null]);
    if (!r?.id) throw new BoardError(400, kind === "agenda" ? "Only voting members vote, on a decision or consent item whose minutes aren't approved yet." : "Only voting members vote, on a resolution that is still a draft.");
    await log(q, a, boardId, v ? `voted ${v} on "${item.title}"` : `took back their vote on "${item.title}"`);
    return { memberId: r.id, vote: v, votes: (await votesFor(q, [itemId]))[itemId] ?? [] };
  });
}

/** Put a meeting's agenda in this order (every item's id, first to last). */
export async function reorderAgenda(a: Actor, boardId: string, meetingId: string, ids: unknown) {
  if (!isId(meetingId)) throw new BoardError(404, "No such meeting on this board.");
  if (!Array.isArray(ids) || !ids.length || ids.length > 200 || !ids.every(isId)) throw new BoardError(400, "Give the agenda items' ids in their new order.");
  return run(a.userId, async (q) => {
    await need(q, boardId, "edit");
    const have = (await q<{ id: string }>("SELECT id FROM board_agenda_items WHERE meeting_id = $1 AND board_id = $2", [meetingId, boardId])).map((r) => r.id);
    if (have.length !== ids.length || !have.every((x) => ids.includes(x))) throw new BoardError(409, "The agenda changed; reload and try again.");
    const order = ids as string[];
    for (let i = 0; i < order.length; i++) await q("UPDATE board_agenda_items SET position = $2 WHERE id = $1 AND position IS DISTINCT FROM $2", [order[i], (i + 1) * 10]);
    await log(q, a, boardId, "reordered the agenda", { meetingId });
    return { ok: true };
  });
}

/**
 * Put a draft resolution on a meeting's agenda as a decision (or take it off, with null). Its agenda item follows it:
 * the item on the old meeting goes, unless that meeting's minutes are approved (then it stays as the record), and a
 * new decision item goes on the new meeting before the closing items. Only planned meetings that aren't archived.
 */
async function placeResolution(q: Q, boardId: string, r: { id: string; title: string }, meetingId: string | null) {
  if (meetingId) {
    const [m] = await q("SELECT status, archived_at, minutes_status FROM board_meetings WHERE id = $1 AND board_id = $2", [meetingId, boardId]);
    if (!m || m.archived_at) throw new BoardError(404, "No such meeting on this board.");
    if (m.status !== "planned" || m.minutes_status === "approved") throw new BoardError(400, "A resolution can go only on a meeting that hasn't happened yet.");
  }
  await q(`DELETE FROM board_agenda_items a USING board_meetings m
            WHERE a.resolution_id = $1 AND m.id = a.meeting_id AND m.minutes_status <> 'approved' AND a.meeting_id IS DISTINCT FROM $2`, [r.id, meetingId]);
  await q("UPDATE board_resolutions SET meeting_id = $2 WHERE id = $1", [r.id, meetingId]);
  if (!meetingId) return;
  const [has] = await q("SELECT 1 FROM board_agenda_items WHERE resolution_id = $1 AND meeting_id = $2", [r.id, meetingId]);
  if (has) return;
  const pos = await q<{ p: number | null }>("SELECT min(position) AS p FROM board_agenda_items WHERE meeting_id = $1 AND section = 'closing'", [meetingId]);
  const last = await q<{ p: number | null }>("SELECT max(position) AS p FROM board_agenda_items WHERE meeting_id = $1", [meetingId]);
  const at = pos[0]?.p !== null && pos[0]?.p !== undefined ? pos[0].p - 5 : (last[0]?.p ?? 0) + 10;
  await q("INSERT INTO board_agenda_items (meeting_id, board_id, position, section, title, motion, minutes, resolution_id) VALUES ($1, $2, $3, 'decision', $4, $5, 10, $6)",
    [meetingId, boardId, at, r.title, `To adopt the resolution "${r.title}" as presented.`, r.id]);
}

/** Draft a resolution (from a Library template or your own words), or change a draft, or move it to another meeting. */
export async function saveResolution(a: Actor, boardId: string, input: { id?: unknown; title?: unknown; body?: unknown; templateKey?: unknown; method?: unknown; meetingId?: unknown; number?: unknown; policyUrl?: unknown; policyKey?: unknown; policyTitle?: unknown }, onCreate?: (q: Q, resolutionId: string) => Promise<void>) {
  const template = input.templateKey === undefined || input.templateKey === null ? null : RESOLUTION_TEMPLATES.find((t) => t.key === input.templateKey);
  if (input.templateKey && !template) throw new BoardError(400, `No such template. Templates: ${RESOLUTION_TEMPLATES.map((t) => t.key).join(", ")}.`);
  const meetingId: string | null | undefined = input.meetingId === undefined ? undefined : input.meetingId === null || input.meetingId === "" ? null
    : isId(input.meetingId) ? input.meetingId : (() => { throw new BoardError(400, "meetingId must be a meeting id."); })();
  const cols = {
    title: str(input.title, "Title", 300), body: str(input.body, "Text", 50000), number: str(input.number, "Number", 40),
    method: oneOf(input.method, "Method", ["meeting", "written_consent"] as const),
    template_key: template?.key,
  };
  return run(a.userId, async (q) => {
    await need(q, boardId, "edit");
    if (input.id !== undefined) {
      if (!isId(input.id)) throw new BoardError(404, "No such resolution.");
      const [r0] = await q("SELECT * FROM board_resolutions WHERE id = $1 AND board_id = $2", [input.id, boardId]);
      if (!r0) throw new BoardError(404, "No such resolution.");
      await patch(q, "board_resolutions", input.id, boardId, cols);
      const [r1] = await q("SELECT * FROM board_resolutions WHERE id = $1", [input.id]);
      if (meetingId !== undefined && meetingId !== r0.meeting_id) {
        if (r1.status !== "draft") throw new BoardError(400, "Only a draft resolution can move to another meeting.");
        await placeResolution(q, boardId, r1, meetingId);
        const [m] = meetingId ? await q("SELECT title, meets_on FROM board_meetings WHERE id = $1", [meetingId]) : [];
        await log(q, a, boardId, m ? `put the resolution "${r1.title}" on the agenda for ${m.title} (${day(m.meets_on)})` : `took the resolution "${r1.title}" off its meeting`);
      }
      // A new title carries to its agenda item, where that meeting's agenda isn't locked.
      if (cols.title && cols.title !== r0.title) {
        await q(`UPDATE board_agenda_items a SET title = $2, motion = $3 FROM board_meetings m
                  WHERE a.resolution_id = $1 AND m.id = a.meeting_id AND m.minutes_status <> 'approved' AND a.outcome IS NULL`,
          [input.id, cols.title, `To adopt the resolution "${cols.title}" as presented.`]);
      }
      const [r] = await q("SELECT * FROM board_resolutions WHERE id = $1", [input.id]);
      return shapeResolution(r);
    }
    const policy = template?.key === "adopt_policy";
    const category = POLICIES.find(p => p.key === input.policyKey);
    let policyTitle: string | null = null;
    let policyUrl: string | null = null;
    if (policy) {
      if (onCreate || (!category && input.policyKey !== "other")) throw new BoardError(400, "Choose the policy being adopted.");
      policyTitle = category?.title ?? str(input.policyTitle, "Policy title", 240, { required: true })!;
      policyUrl = str(input.policyUrl, "Policy link", 2000, { required: true })!;
      if (!/^https:\/\/[^\s]+$/.test(policyUrl) || !URL.canParse(policyUrl) || new URL(policyUrl).username || new URL(policyUrl).password) {
        throw new BoardError(400, "Provide an HTTPS link to the final policy.");
      }
    }
    const title = policy ? `Adopt the ${policyTitle}` : cols.title || template?.title;
    const body = policy ? `Resolved, the board adopts the following policy as presented.\n\n${policyTitle}\n${policyUrl}` : cols.body || template?.body;
    if (!title || !body) throw new BoardError(400, "A resolution needs a title and its text (or a template).");
    const [r0] = await q(`INSERT INTO board_resolutions
      (board_id, title, body, template_key, method, number, policy_url, policy_key, policy_title)
      VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9) RETURNING *`,
      [boardId, title, body, cols.template_key ?? null, cols.method ?? "meeting", cols.number ?? "", policyUrl, policy ? category?.key ?? null : null, policyTitle]);
    if (meetingId) await placeResolution(q, boardId, r0, meetingId);
    // A proposal and its resolution must commit together, even under a concurrent edit.
    if (onCreate) await onCreate(q, r0.id);
    await log(q, a, boardId, `drafted the resolution "${title}"`);
    const [r] = await q("SELECT *, wf_board_plan_vote(board_id, id) AS plan_vote FROM board_resolutions WHERE id = $1", [r0.id]);
    return shapeResolution(r);
  });
}

/** Record what the board did with a resolution. Web app only: the board's vote, not Claude's. */
/**
 * A board can't rescind (or otherwise take back) the resolution that approved the school's budget or tuition: a school
 * always has the last budget its board adopted, until the board adopts a new one in its place.
 */
async function budgetStands(resolutionId: string) {
  const rows = await asSystem(async (q) => {
    const [t] = await q<{ ok: boolean }>("SELECT to_regclass('plan_versions') IS NOT NULL AS ok");
    if (!t.ok) return [];
    return q<{ budget: boolean }>(`SELECT (resolution_id = $1 AND status = 'approved') AS budget FROM plan_versions
        WHERE (resolution_id = $1 AND status = 'approved') OR (tuition_resolution_id = $1 AND tuition_status = 'approved') LIMIT 1`, [resolutionId]);
  });
  if (!rows.length) return;
  const what = rows[0].budget ? "budget" : "tuition schedule";
  throw new BoardError(409, `This resolution approved the school's ${what}, and that can't be rescinded. To change it, send a new ${what} to the board from Planning: adopting the new one replaces this one.`);
}

export async function decideResolution(a: Actor, boardId: string, id: string, input: { status?: unknown; adoptedOn?: unknown; votesYes?: unknown; votesNo?: unknown; votesAbstain?: unknown }) {
  notThroughClaude(a);
  if (!isId(id)) throw new BoardError(404, "No such resolution.");
  const status = oneOf(input.status, "Status", ["adopted", "failed", "rescinded", "draft"] as const);
  if (!status) throw new BoardError(400, "Say whether it was adopted, failed or rescinded.");
  const adoptedOn = date(input.adoptedOn, "Date adopted");
  return run(a.userId, async (q) => {
    await need(q, boardId, "edit");
    if (status !== "adopted") await budgetStands(id);
    const [r0] = await q("SELECT * FROM board_resolutions WHERE id = $1 AND board_id = $2 FOR UPDATE", [id, boardId]);
    if (!r0) throw new BoardError(404, "No such resolution.");
    const yesIn = int(input.votesYes, "Yes votes", 0, 50), noIn = int(input.votesNo, "No votes", 0, 50);
    if (status === "adopted" && r0.status !== "adopted") {
      // An adopted resolution is a legal record that also goes to Field Guide: it needs real text and a vote that carried.
      if (!String(r0.title ?? "").trim() || !String(r0.body ?? "").trim()) throw new BoardError(400, "Give the resolution a title and its text before recording it as adopted.");
      const blanks = String(r0.body).match(/\[[^\]\n]{1,80}\]/g);
      if (blanks) throw new BoardError(400, `Fill in the blanks in the text before recording it as adopted: ${Array.from(new Set(blanks)).slice(0, 4).join(", ")}${new Set(blanks).size > 4 ? " and more" : ""}.`);
      if (adoptedOn && adoptedOn > today()) throw new BoardError(400, "The date adopted can't be in the future.");
      // the counts on the resolution already follow the votes members cast on its page (wf_board_vote)
      const yes = yesIn ?? r0.votes_yes ?? 0;
      const no = noIn ?? r0.votes_no ?? 0;
      if (yes < 1) throw new BoardError(400, "Record the vote before recording it as adopted: how many voted yes, no and abstained.");
      if (yes <= no) throw new BoardError(400, `With ${yes} in favor and ${no} against, the resolution did not carry. Record it as failed, or correct the vote.`);
    }
    let number: string | undefined;
    if (status === "adopted" && !r0.number) {
      // The next number after the highest one used this year (not a count: a count repeats a number once a resolution is deleted).
      const y = (adoptedOn ?? today()).slice(0, 4);
      const used = await q<{ number: string }>("SELECT number FROM board_resolutions WHERE board_id = $1 AND number LIKE $2", [boardId, `${y}-%`]);
      const top = used.reduce((m, u) => Math.max(m, parseInt(u.number.slice(5), 10) || 0), 0);
      number = `${y}-${String(top + 1).padStart(2, "0")}`;
    }
    await patch(q, "board_resolutions", id, boardId, {
      status, number, adopted_on: status === "adopted" ? adoptedOn ?? today() : undefined,
      votes_yes: yesIn, votes_no: noIn, votes_abstain: int(input.votesAbstain, "Abstentions", 0, 50),
    });
    const [r] = await q("SELECT *, wf_board_plan_vote(board_id, id) AS plan_vote FROM board_resolutions WHERE id = $1", [id]);
    await log(q, a, boardId, `recorded the resolution "${r.title}" as ${status}`);
    if (status === "adopted" && r0.status !== "adopted" && !r.template_key?.startsWith("school-access-")) {
      if (r.policy_url) {
        const [doc] = await q(`INSERT INTO board_documents (board_id, kind, title, url, policy_key, adopted_on)
          VALUES ($1, 'policy', $2, $3, $4, $5) RETURNING *`,
          [boardId, r.policy_title, r.policy_url, r.policy_key, r.adopted_on]);
        await documentToFieldGuide(q, a, boardId, doc);
      }
      await enqueue(q, a, boardId, "document", id, `Resolution ${r.number} ${r.title}`, {
        type: "Board resolution", date: day(r.adopted_on), link: `${APP_BASE()}/board/${boardId}?tab=resolutions&resolution=${id}`,
        notes: `Resolution ${r.number}: ${r.title}. Adopted in MyWildflower.`,
      });
      sendSoon();
    }
    return shapeResolution(r);
  });
}

export async function deleteResolution(a: Actor, boardId: string, id: string) {
  if (!isId(id)) throw new BoardError(404, "No such resolution.");
  return run(a.userId, async (q) => {
    await need(q, boardId, "edit");
    // Its agenda item goes with it, unless that meeting's minutes are approved (the record stays as it was).
    await q(`DELETE FROM board_agenda_items a USING board_meetings m, board_resolutions r
              WHERE a.resolution_id = $1 AND r.id = $1 AND r.board_id = $2 AND r.status = 'draft' AND m.id = a.meeting_id AND m.minutes_status <> 'approved'`, [id, boardId]);
    const rows = await q("DELETE FROM board_resolutions WHERE id = $1 AND board_id = $2 RETURNING title", [id, boardId]);
    if (!rows.length) throw new BoardError(404, "No such resolution.");
    await log(q, a, boardId, `deleted the draft resolution "${rows[0].title}"`);
    return { deleted: true };
  });
}

// ---------- follow-ups and documents ----------
export async function listActions(userId: string, boardId: string, opts: { includeDone?: boolean } = {}) {
  return run(userId, async (q) => {
    await need(q, boardId, "view");
    return (await q(`SELECT * FROM board_action_items WHERE board_id = $1 ${opts.includeDone ? "" : "AND done_on IS NULL"} ORDER BY done_on NULLS FIRST, due_on NULLS LAST, created_at`, [boardId])).map(shapeAction);
  });
}

export async function saveAction(a: Actor, boardId: string, input: { id?: unknown; title?: unknown; owner?: unknown; dueOn?: unknown; done?: unknown; meetingId?: unknown }) {
  const done = bool(input.done, "Done");
  const cols = {
    title: str(input.title, "Title", 500), owner: str(input.owner, "Owner", 200), due_on: date(input.dueOn, "Due date"),
    done_on: done === undefined ? undefined : done ? today() : null,
    meeting_id: input.meetingId === undefined ? undefined : input.meetingId === null ? null : isId(input.meetingId) ? input.meetingId : (() => { throw new BoardError(400, "meetingId must be a meeting id."); })(),
  };
  return run(a.userId, async (q) => {
    await need(q, boardId, "edit");
    if (input.id !== undefined) {
      if (!isId(input.id)) throw new BoardError(404, "No such follow-up.");
      if (cols.title === "") throw new BoardError(400, "A follow-up needs a title.");
      await patch(q, "board_action_items", input.id, boardId, cols);
      const [r] = await q("SELECT * FROM board_action_items WHERE id = $1", [input.id]);
      return shapeAction(r);
    }
    if (!cols.title) throw new BoardError(400, "A follow-up needs a title.");
    const [r] = await q("INSERT INTO board_action_items (board_id, title, owner, due_on, meeting_id, done_on) VALUES ($1, $2, $3, $4, $5, $6) RETURNING *",
      [boardId, cols.title, cols.owner ?? "", cols.due_on ?? null, cols.meeting_id ?? null, cols.done_on ?? null]);
    return shapeAction(r);
  });
}

export async function listDocuments(userId: string, boardId: string) {
  return run(userId, async (q) => {
    await need(q, boardId, "view");
    const docs = (await q("SELECT * FROM board_documents WHERE board_id = $1 ORDER BY kind, adopted_on DESC NULLS LAST, created_at DESC, title", [boardId])).map(shapeDocument);
    const t = today();
    const policies = POLICIES.map((p) => {
      const d = docs.find((x) => x.policyKey === p.key);
      const reviewOn = d?.reviewOn ?? (d?.adoptedOn ? addDays(d.adoptedOn, 365 * p.reviewYears) : null);
      return { ...p, library: SOURCES[p.source], document: d ?? null, reviewOn, overdue: !!reviewOn && reviewOn < t };
    });
    const missing = (["articles", "bylaws", "irs_letter", "membership_agreement"] as const).filter((k) => !docs.some((d) => d.kind === k)).map((k) => DOCUMENT_KINDS[k]);
    return { documents: docs, policies, missing };
  });
}

export async function saveDocument(a: Actor, boardId: string, input: { id?: unknown; kind?: unknown; title?: unknown; url?: unknown; policyKey?: unknown; adoptedOn?: unknown; reviewOn?: unknown }) {
  const url = str(input.url, "Link", 2000);
  if (url !== undefined && !/^https:\/\/\S+$/.test(url)) throw new BoardError(400, "Documents are links that start with https:// (for example a Google Drive link).");
  const policyKey = input.policyKey === undefined ? undefined : input.policyKey === null || input.policyKey === "" ? null : POLICIES.some((p) => p.key === input.policyKey) ? String(input.policyKey) : (() => { throw new BoardError(400, "Unknown policy."); })();
  const cols = {
    kind: oneOf(input.kind, "Kind", Object.keys(DOCUMENT_KINDS) as (keyof typeof DOCUMENT_KINDS)[]), title: str(input.title, "Title", 300), url,
    policy_key: policyKey, adopted_on: date(input.adoptedOn, "Adopted on"), review_on: date(input.reviewOn, "Review by"),
  };
  return run(a.userId, async (q) => {
    await need(q, boardId, "edit");
    if (input.id !== undefined) {
      if (!isId(input.id)) throw new BoardError(404, "No such document.");
      const [before] = await q("SELECT url, kind, policy_key, adopted_on, library_item_id FROM board_documents WHERE id = $1 AND board_id = $2", [input.id, boardId]);
      if (before?.library_item_id && url !== undefined && url !== before.url) throw new BoardError(400, "This document is shared with the network. Stop sharing it before changing its link.");
      await patch(q, "board_documents", input.id, boardId, cols);
      const [r] = await q("SELECT * FROM board_documents WHERE id = $1", [input.id]);
      if (before && ["url", "kind", "policy_key", "adopted_on"].some((k) => String(before[k] ?? "") !== String(r[k] ?? ""))) await documentToFieldGuide(q, a, boardId, r);
      return shapeDocument(r);
    }
    if (!cols.title || !cols.url) throw new BoardError(400, "A document needs a title and a link.");
    const [r] = await q("INSERT INTO board_documents (board_id, kind, title, url, policy_key, adopted_on, review_on) VALUES ($1, $2, $3, $4, $5, $6, $7) RETURNING *",
      [boardId, cols.kind ?? (policyKey ? "policy" : "other"), cols.title, cols.url, policyKey ?? null, cols.adopted_on ?? null, cols.review_on ?? null]);
    await log(q, a, boardId, `added the document "${cols.title}"`);
    await documentToFieldGuide(q, a, boardId, r);
    return shapeDocument(r);
  }).then((d) => { sendSoon(); return d; });
}

/** Bylaws, policies and minutes the board keeps here are recorded in Field Guide as governance documents, by link. */
async function documentToFieldGuide(q: Q, a: Actor, boardId: string, r: any) {
  const type = documentType(r.kind, r.policy_key);
  if (!type) return;
  await enqueue(q, a, boardId, "document", r.id, r.title, { type, date: day(r.adopted_on), link: r.url, notes: `${r.title} (from MyWildflower)` });
}

/** One document and the board's name, for someone who may change the board (share.ts). */
export async function documentForSharing(a: Actor, boardId: string, id: string) {
  if (!isId(id)) throw new BoardError(404, "No such document.");
  return run(a.userId, async (q) => {
    await need(q, boardId, "edit");
    const [r] = await q("SELECT d.*, b.name AS board_name FROM board_documents d JOIN board_boards b ON b.id = d.board_id WHERE d.id = $1 AND d.board_id = $2", [id, boardId]);
    if (!r) throw new BoardError(404, "No such document.");
    return { doc: shapeDocument(r), boardName: r.board_name as string };
  });
}
/** Records the Library's copy. Refuses if someone else shared the document in the meantime (its copy is no longer the one seen). */
export async function markDocumentShared(a: Actor, boardId: string, id: string, seen: string | null, itemId: string) {
  return run(a.userId, async (q) => {
    await need(q, boardId, "edit");
    const [r] = await q("UPDATE board_documents SET library_item_id = $3, shared_at = now(), updated_at = now() WHERE id = $1 AND board_id = $2 AND library_item_id IS NOT DISTINCT FROM $4::uuid RETURNING title", [id, boardId, itemId, seen]);
    if (!r) throw new BoardError(409, "Someone else just changed this document. Look at it again.");
    await log(q, a, boardId, `shared the document "${r.title}" with the network`);
  });
}
export async function markDocumentUnshared(a: Actor, boardId: string, id: string) {
  return run(a.userId, async (q) => {
    await need(q, boardId, "edit");
    const [r] = await q("UPDATE board_documents SET library_item_id = NULL, shared_at = NULL, updated_at = now() WHERE id = $1 AND board_id = $2 AND library_item_id IS NOT NULL RETURNING title", [id, boardId]);
    if (r) await log(q, a, boardId, `stopped sharing the document "${r.title}" with the network`);
  });
}

export async function deleteDocument(a: Actor, boardId: string, id: string) {
  if (!isId(id)) throw new BoardError(404, "No such document.");
  return run(a.userId, async (q) => {
    await need(q, boardId, "edit");
    const rows = await q("DELETE FROM board_documents WHERE id = $1 AND board_id = $2 RETURNING title", [id, boardId]);
    if (!rows.length) throw new BoardError(404, "No such document.");
    await log(q, a, boardId, `removed the document "${rows[0].title}"`);
    return { deleted: true };
  });
}

/** For previewing an invitation: the member and the board, if the person may invite (managers only). Changes nothing. */
export async function inviteeOf(a: Actor, boardId: string, memberId: string) {
  if (!isId(memberId)) throw new BoardError(404, "No such person on this board.");
  return run(a.userId, async (q) => {
    await need(q, boardId, "manage");
    const [m] = await q("SELECT m.id, m.email, m.name, m.status, m.invited_at, b.name AS board_name, b.archived_at FROM board_members m JOIN board_boards b ON b.id = m.board_id WHERE m.id = $1 AND m.board_id = $2", [memberId, boardId]);
    if (!m) throw new BoardError(404, "No such person on this board.");
    if (m.archived_at) throw new BoardError(400, "This board is archived.");
    if (m.status === "former") throw new BoardError(400, "This person has left the board. Change their status first.");
    return { id: m.id as string, email: m.email as string, name: m.name as string | null, status: m.status as string, invitedAt: m.invited_at ? new Date(m.invited_at).toISOString() : null, boardName: m.board_name as string };
  });
}

/** For the invite email: the board's name and this member, if the person may invite (managers only). */
export async function memberForInvite(a: Actor, boardId: string, memberId: string) {
  if (!isId(memberId)) throw new BoardError(404, "No such person on this board.");
  return run(a.userId, async (q) => {
    await need(q, boardId, "manage");
    const [m] = await q("SELECT m.*, b.name AS board_name, b.archived_at FROM board_members m JOIN board_boards b ON b.id = m.board_id WHERE m.id = $1 AND m.board_id = $2", [memberId, boardId]);
    if (!m) throw new BoardError(404, "No such person on this board.");
    if (m.archived_at) throw new BoardError(400, "This board is archived.");
    if (m.status === "former") throw new BoardError(400, "This person has left the board. Change their status first.");
    await q("UPDATE board_members SET invited_at = now(), status = CASE WHEN status = 'prospect' THEN 'invited' ELSE status END WHERE id = $1", [memberId]);
    await log(q, a, boardId, `emailed an invitation to ${m.name || m.email}`);
    return { email: m.email as string, name: m.name as string | null, boardName: m.board_name as string };
  });
}

// ---------- the public page ----------

/**
 * A board's public page, for the school's website: only what the board turned on. Names, roles and
 * terms of current members (never emails, and only people with a name); meeting dates if the calendar
 * is public; approved minutes if minutes are public. Read by the server, signed out.
 */
export async function publicPage(rawSlug: unknown) {
  const s = typeof rawSlug === "string" ? rawSlug.toLowerCase() : "";
  if (!/^[a-z0-9][a-z0-9-]{2,60}$/.test(s)) throw new BoardError(404, "No such board page.");
  return asSystem(async (q) => {
    const [b] = await q("SELECT * FROM board_boards WHERE public_slug = $1 AND public_page AND archived_at IS NULL", [s]);
    if (!b) throw new BoardError(404, "No such board page.");
    const members = (await q(`SELECT name, kind, voting, officer, term_start, term_end FROM board_members
      WHERE board_id = $1 AND status IN ('invited', 'active') AND name IS NOT NULL AND btrim(name) <> ''
      ORDER BY officer IS NULL, array_position(ARRAY['chair', 'vice_chair', 'secretary', 'treasurer'], officer), kind, name`, [b.id]))
      .map((m: any) => ({ name: m.name, kind: m.kind, voting: m.voting, officer: m.officer, termStart: day(m.term_start), termEnd: day(m.term_end) }));
    const t = today();
    const meetings = b.public_calendar
      ? (await q("SELECT title, meets_on, start_time, location, kind FROM board_meetings WHERE board_id = $1 AND status = 'planned' AND archived_at IS NULL AND meets_on >= $2 ORDER BY meets_on LIMIT 12", [b.id, t]))
        .map((m: any) => ({ title: m.title, meetsOn: day(m.meets_on), startTime: m.start_time, location: m.location, kind: m.kind }))
      : null;
    const minutes = b.public_minutes
      ? (await q("SELECT title, meets_on, minutes, minutes_approved_on FROM board_meetings WHERE board_id = $1 AND minutes_status = 'approved' AND archived_at IS NULL ORDER BY meets_on DESC LIMIT 24", [b.id]))
        .map((m: any) => ({ title: m.title, meetsOn: day(m.meets_on), approvedOn: day(m.minutes_approved_on), minutes: m.minutes }))
      : null;
    return { name: b.name, schoolName: b.school_name, members, meetings, minutes };
  });
}

// ---------- invitations, plans to attend, and attendance ----------

/**
 * Email the meeting's calendar invitation (or cancellation) to every current member, or to some.
 * The board's "automatic invitations" setting turns this off. Mail failures are logged, not thrown,
 * so a change to the meeting is never lost because an email failed.
 */
export async function sendInvites(a: Actor, boardId: string, meetingId: string, method: "REQUEST" | "CANCEL", onlyMemberIds?: string[]): Promise<number> {
  const data = await run(a.userId, async (q) => {
    await need(q, boardId, "edit");
    const [b] = await q("SELECT * FROM board_boards WHERE id = $1", [boardId]);
    if (!b.auto_invites) return null;
    // The "sent" time is set below, once at least one invitation has gone out. It used to be set here, before any
    // mail was tried, so a meeting read "Invitations sent" even when every send failed.
    const [r] = await q(`UPDATE board_meetings SET invite_sequence = invite_sequence + 1
      WHERE id = $1 AND board_id = $2 AND start_time IS NOT NULL RETURNING *`, [meetingId, boardId]);
    if (!r) return null;
    const people = (await q<Invitee & { id: string }>("SELECT id, email, name FROM board_members WHERE board_id = $1 AND status IN ('invited', 'active') ORDER BY coalesce(name, email)", [boardId]));
    const agenda = await q<{ m: number | null }>("SELECT sum(minutes)::int AS m FROM board_agenda_items WHERE meeting_id = $1", [meetingId]);
    const m: InviteMeeting = {
      id: r.id, boardId, title: r.title, meetsOn: day(r.meets_on)!, startTime: r.start_time, durationMinutes: r.duration_minutes ?? agenda[0]?.m ?? 90,
      location: r.location, videoLink: r.video_link ?? b.video_link, sequence: r.invite_sequence, boardName: b.name, timeZone: b.time_zone,
    };
    return { m, people, to: onlyMemberIds ? people.filter((p) => onlyMemberIds.includes(p.id)) : people };
  });
  if (!data) return 0;
  let sent = 0, notSent: string[] = data.to.map((p) => p.email);
  try { ({ sent, notSent } = await mailInvites(data.m, data.people, data.to, method, siteBase())); }
  catch (e: any) { console.error("board invitations failed:", e?.message ?? e); }
  await run(a.userId, async (q) => {
    if (sent) await q("UPDATE board_meetings SET invites_sent_at = coalesce(invites_sent_at, now()) WHERE id = $1 AND board_id = $2", [meetingId, boardId]);
    const what = method === "CANCEL" ? "a cancellation" : "calendar invitations";
    await log(q, a, boardId, `sent ${what} for "${data.m.title}" to ${sent} ${sent === 1 ? "person" : "people"}`
      + (notSent.length ? `; the email did not go out to ${notSent.join(", ")} (use "Send invitations again" on the meeting)` : ""));
  });
  return sent;
}
const siteBase = () => process.env.APP_BASE_URL?.replace(/\/+$/, "") || ((process.env.REPLIT_DOMAINS ?? process.env.REPLIT_DEV_DOMAIN ?? "").split(",")[0].trim() ? `https://${(process.env.REPLIT_DOMAINS ?? process.env.REPLIT_DEV_DOMAIN ?? "").split(",")[0].trim()}` : "http://localhost:5000");

/** A person added to the board gets the invitations for meetings already confirmed. */
async function inviteNewMember(a: Actor, boardId: string, memberId: string) {
  const ids = await run(a.userId, (q) => q<{ id: string }>(`SELECT id FROM board_meetings WHERE board_id = $1 AND confirmed AND status = 'planned'
    AND invites_sent_at IS NOT NULL AND meets_on >= $2 ORDER BY meets_on`, [boardId, today()]));
  for (const m of ids) await sendInvites(a, boardId, m.id, "REQUEST", [memberId]);
}

/** Say whether you plan to come to a meeting: yes, no or maybe, with an optional note. */
export async function rsvp(a: Actor, boardId: string, meetingId: string, input: { answer?: unknown; note?: unknown }) {
  if (!isId(meetingId)) throw new BoardError(404, "No such meeting on this board.");
  const answer = oneOf(input.answer, "Answer", ["yes", "no", "maybe"] as const);
  if (!answer) throw new BoardError(400, "Answer yes, no or maybe.");
  const note = str(input.note, "Note", 500) ?? "";
  return run(a.userId, async (q) => {
    await need(q, boardId, "view");
    const [r] = await q<{ id: string | null }>("SELECT wf_board_rsvp(m.id, $2, $3) AS id FROM board_meetings m WHERE m.id = $1 AND m.board_id = $4", [meetingId, answer, note, boardId]);
    if (!r?.id) throw new BoardError(400, "Only board members can answer, and only for a meeting that is still planned.");
    await log(q, a, boardId, `said ${answer === "yes" ? "they will come" : answer === "no" ? "they can't come" : "they might come"}`, { meetingId });
    return { memberId: r.id, answer, note };
  });
}

/**
 * Plans to attend and actual attendance, meeting by meeting, for every member (or one), with each
 * member's totals: for the meeting page, a member's own page, and the board's yearly evaluation.
 */
export async function attendance(userId: string, boardId: string, opts: { memberId?: string; from?: string; to?: string } = {}) {
  return run(userId, async (q) => {
    await need(q, boardId, "view");
    const members = (await q("SELECT * FROM board_members WHERE board_id = $1 AND status <> 'prospect' ORDER BY status = 'former', coalesce(name, email)", [boardId])).map(shapeMember)
      .filter((m) => !opts.memberId || m.id === opts.memberId);
    // The meetings in the range, and always the next four planned ones, so plans to attend show too.
    const meetings = (await q(`SELECT * FROM board_meetings WHERE board_id = $1 AND status <> 'cancelled' AND archived_at IS NULL AND (meets_on BETWEEN $2 AND $3
        OR id IN (SELECT id FROM board_meetings WHERE board_id = $1 AND status = 'planned' AND archived_at IS NULL AND meets_on >= $4 ORDER BY meets_on LIMIT 4)) ORDER BY meets_on`,
      [boardId, opts.from ?? "1900-01-01", opts.to ?? "2999-12-31", today()])).map(shapeMeeting);
    const rows = members.map((m) => {
      const record = meetings.map((x) => ({
        meetingId: x.id, title: x.title, meetsOn: x.meetsOn, status: x.status,
        plan: x.rsvp[m.id]?.answer ?? null, planNote: x.rsvp[m.id]?.note ?? "", attended: x.status === "held" ? x.attendance[m.id] ?? null : null,
      })).filter((r) => {
        // A member's record starts when they joined the board and ends when they left.
        const start = m.termStart ?? (m.joinedAt ? day(m.joinedAt) : null);
        return (!start || r.meetsOn >= start) && (m.status !== "former" || !m.termEnd || r.meetsOn <= m.termEnd);
      });
      const held = record.filter((r) => r.status === "held");
      const there = held.filter((r) => r.attended === "present" || r.attended === "remote").length;
      // The rate is over meetings where this member's attendance was written down. A held meeting with nothing
      // recorded is unknown, not an absence: it used to count against the member.
      const recorded = held.filter((r) => r.attended).length;
      return {
        member: { id: m.id, name: m.name, email: m.email, kind: m.kind, voting: m.voting, officer: m.officer, status: m.status },
        held: held.length, attended: there, absent: held.filter((r) => r.attended === "absent").length,
        recorded, unrecorded: held.length - recorded, rate: recorded ? there / recorded : null,
        saidYesThenAbsent: held.filter((r) => r.plan === "yes" && r.attended === "absent").length,
        upcoming: record.filter((r) => r.status === "planned"), record,
      };
    });
    return { members: rows, meetings: meetings.map((x) => ({ id: x.id, title: x.title, meetsOn: x.meetsOn, status: x.status })) };
  });
}

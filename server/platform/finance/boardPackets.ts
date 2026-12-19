// A school prepares one immutable version at a time. Only the reviewed summary
// can travel to a specific meeting. The reviewer's evidence stays on the desk.
import { z } from "zod";
import { previewInput } from "@shared/board/financialInputs";
import type { BoardReport, BoardSupport } from "@shared/board/financialUpdate";
import { asUser, type Q } from "../db";

export class BoardPacketError extends Error {
  constructor(public status: number, message: string) { super(message); }
}
type Source = "web" | "claude";
type Reviewer = "named" | "acting" | "chair";
export interface Checks { bank: boolean; register: boolean; payroll: boolean }
export interface Published {
  id: string;
  period: string;
  revision: number;
  summary: BoardReport;
  reviewedAt: string;
  meetingId: string;
  attachedAt: string;
}
export interface Revision {
  id: string;
  period: string;
  revision: number;
  status: "prepared" | "returned" | "reviewed" | "attached";
  summary: BoardReport;
  supporting: BoardSupport;
  preparedAt: string;
  reviewedAt: string | null;
  reviewerRole: Reviewer | null;
  note: string;
  checks: Checks | null;
  meetingId: string | null;
  attachedAt: string | null;
  canReview: boolean;
  canAttach: boolean;
}
export interface PacketDesk {
  boardId: string;
  schoolKey: string;
  canPrepare: boolean;
  canReview: boolean;
  isChair: boolean;
  reviewerRole: Reviewer | null;
  meetings: { id: string; title: string; meetsOn: string }[];
  revisions: Revision[];
}

interface Prepare { period: string; expectedRevision: number; confirmed: boolean }
interface Review { id: string; decision: "review" | "return"; checks: Checks; note?: string; confirmed: boolean }
interface Attach { id: string; meetingId: string; confirmed: boolean }
type Report = { summary: BoardReport; supporting: BoardSupport };

// Allow-list both on the way into the snapshot and on the way to the reader.
// Nested objects also strip unknown keys, even if a future report assembler
// happens to return source fields next to an aggregate.
const amount = z.number().finite().nullable();
const text = z.string();
const optionalText = text.nullable();
const texts = z.array(text);
const month = text.regex(/^[0-9]{4}-(0[1-9]|1[0-2])$/);
const aggregates = z.object({
  students: amount, groups: z.array(z.object({ label: text, students: z.number().finite() })),
  studentEarnings: amount, income: amount, expenses: amount, net: amount,
});
const year = aggregates.extend({ facilities: amount, fundraising: amount, fte: amount, supportPct: amount });
const summarySchema: z.ZodType<BoardReport> = z.object({
  schoolName: text, period: month, through: text, fiscalStart: text, fiscalEnd: text,
  booksThrough: optionalText, refreshedAt: optionalText, basis: optionalText,
  months: z.array(aggregates.extend({ month, state: z.enum(["actual", "provisional", "future"]), cashEnd: amount })),
  original: year.nullable(), ratified: year.nullable(), revised: z.boolean(),
  previous: year.nullable(), previousPeriod: month.nullable(), forecast: year.nullable(), ytd: year,
  position: z.object({
    cash: amount, restricted: amount, available: amount, dailyCost: amount, days: amount, availableDays: amount,
    receivables: amount, payables: amount, accountsPayable: amount, creditCards: amount,
    loans: amount, nextPayment: amount, nextDue: optionalText, assets: amount, liabilities: amount, equity: amount,
  }),
  lowPoint: z.object({ amount: z.number().finite(), date: text }).nullable(), coveragePct: amount,
  highlights: texts, caveats: texts, reported: texts,
  narrative: z.object({ context: text, actions: text, request: text, purpose: z.enum(["update", "advice", "support", "ratification"]) }),
});
const supportingSchema: z.ZodType<BoardSupport> = z.object({
  originalId: optionalText, ratifiedId: optionalText, forecastId: optionalText, checks: texts, sourceNotes: texts,
  overrides: previewInput.optional(),
});
const reportSchema = z.object({ summary: summarySchema, supporting: supportingSchema });

const uuid = z.string().uuid();
const invalid = (message: string) => new BoardPacketError(400, message);
const forbidden = () => new BoardPacketError(403, "You do not have access to this school’s financial updates.");
const changed = () => new BoardPacketError(409, "This update, its reviewer or the meeting has changed. Refresh and check the latest version.");
function confirm(input: { confirmed: boolean }, source: Source) {
  if (input?.confirmed !== true || (source !== "web" && source !== "claude")) {
    throw invalid("Confirm this financial update before saving.");
  }
}
async function run<T>(userId: string, fn: (q: Q) => Promise<T>): Promise<T> {
  try { return await asUser(userId, fn); }
  catch (e: any) {
    if (e?.code === "42501") throw forbidden();
    if (e?.code === "P0002") throw new BoardPacketError(404, "That board meeting is unavailable.");
    if (["23505", "23503", "40001", "40P01"].includes(e?.code)) throw changed();
    if (e?.code === "23514") throw invalid("Check the financial update, review checks and note.");
    throw e;
  }
}

type Access = Omit<PacketDesk, "meetings" | "revisions">;
async function access(q: Q, key: string | null, board: string | null): Promise<Access> {
  if (board !== null && !uuid.safeParse(board).success) throw invalid("Choose a board.");
  if (key !== null && (typeof key !== "string" || !key.trim() || key.length > 100)) throw invalid("Choose a school.");
  const [a] = await q<Access>(`SELECT school_key AS "schoolKey", board_id AS "boardId", can_prepare AS "canPrepare",
    can_review AS "canReview", is_chair AS "isChair", reviewer_role AS "reviewerRole"
    FROM wf_finance_packet_desk($1, $2)`, [key, board]);
  if (key !== null && !a?.canPrepare) {
    const [tl] = await q("SELECT wf_facility_plan_tl($1) AS ok", [key]);
    if (!tl?.ok) throw forbidden();
    throw new BoardPacketError(404, "This school needs an active, linked board before sharing updates.");
  }
  if (!a) throw forbidden();
  return a;
}

const iso = (date: Date) => date.toISOString();
async function revisions(q: Q, a: Access, id: string | null = null): Promise<Revision[]> {
  const rows = await q(`SELECT r.id, r.period, r.revision, r.summary, r.supporting, r.prepared_at, r.prepared_by = wf_me() AS mine,
      v.decision, v.bank, v.register, v.payroll, v.note, v.reviewed_at, v.reviewer_role, p.meeting_id, p.attached_at,
      CASE WHEN v.decision = 'review' AND p.revision_id IS NULL THEN wf_finance_review_current(r.id) ELSE false END AS eligible,
      NOT EXISTS (SELECT FROM finance_board_revisions newer WHERE newer.board_id = r.board_id
        AND newer.period = r.period AND newer.revision > r.revision) AS latest
    FROM finance_board_revisions r
    LEFT JOIN finance_board_reviews v ON v.revision_id = r.id
    LEFT JOIN finance_board_attachments p ON p.revision_id = r.id
    WHERE r.board_id = $1 AND r.school_key = $2 AND ($3::uuid IS NULL OR r.id = $3)
    ORDER BY r.period DESC, r.revision DESC`, [a.boardId, a.schoolKey, id]);
  return rows.map(r => ({
    id: r.id, period: r.period, revision: r.revision,
    status: r.attached_at ? "attached" : r.decision === "review" ? "reviewed" : r.decision ? "returned" : "prepared",
    ...reportSchema.parse(r),
    preparedAt: iso(r.prepared_at), reviewedAt: r.reviewed_at && iso(r.reviewed_at),
    reviewerRole: r.reviewer_role, note: r.note ?? "",
    checks: r.decision ? { bank: r.bank, register: r.register, payroll: r.payroll } : null,
    meetingId: r.meeting_id, attachedAt: r.attached_at && iso(r.attached_at),
    canReview: a.canReview && !r.mine && r.latest && !r.decision,
    canAttach: a.canPrepare && r.latest && r.eligible,
  }));
}

async function revision(q: Q, a: Access, id: string) {
  if (!uuid.safeParse(id).success) throw invalid("Choose a financial update.");
  const [row] = await revisions(q, a, id);
  if (!row) throw new BoardPacketError(404, "No such financial update for this school.");
  return row;
}
async function desk(q: Q, a: Access): Promise<PacketDesk> {
  const meetings = a.canPrepare ? await q(`SELECT id, title, meets_on::text AS "meetsOn"
    FROM wf_finance_packet_meetings($1)`, [a.boardId]) : [];
  return { ...a, meetings, revisions: await revisions(q, a) };
}
export function schoolPacketDesk(userId: string, schoolKey: string) {
  return run(userId, async q => desk(q, await access(q, schoolKey, null)));
}
// Navigation checks need no reports or private notes.
export function canOpenPacketDesk(userId: string, boardId: string) {
  return run(userId, async q => { await access(q, null, boardId); return true; });
}

export function boardPacketDesk(userId: string, boardId: string) {
  return run(userId, async q => desk(q, await access(q, null, boardId)));
}

// The server supplies the report. Never pass a caller's report JSON through
// this boundary. Callbacks can reassemble and check a preview under the same TL.
export function preparePacket(userId: string, schoolKey: string, input: Prepare,
  report: Report | ((q: Q) => Promise<Report>), source: Source): Promise<Revision> {
  return run(userId, async q => {
    confirm(input, source);
    if (!month.safeParse(input.period).success) throw invalid("Choose the month this update covers.");
    if (!Number.isSafeInteger(input.expectedRevision) || input.expectedRevision < 0 || input.expectedRevision >= 2147483647) {
      throw invalid("Check which revision you are updating.");
    }
    const a = await access(q, schoolKey, null);
    const [row] = await q(`SELECT coalesce(max(revision), 0) AS latest FROM finance_board_revisions
      WHERE board_id = $1 AND period = $2`, [a.boardId, input.period]);
    if (row.latest !== input.expectedRevision) throw changed();
    const parsed = reportSchema.safeParse(typeof report === "function" ? await report(q) : report);
    if (!parsed.success || parsed.data.summary.period !== input.period) throw invalid("Preview this month’s complete financial update first.");
    const { summary, supporting } = parsed.data;
    const [saved] = await q(`INSERT INTO finance_board_revisions
      (board_id, school_key, period, revision, summary, supporting, source)
      VALUES ($1, $2, $3, $4, $5::jsonb, $6::jsonb, $7) RETURNING id`,
    [a.boardId, a.schoolKey, input.period, input.expectedRevision + 1, JSON.stringify(summary), JSON.stringify(supporting), source]);
    return revision(q, a, saved.id);
  });
}

export function reviewPacket(userId: string, boardId: string, input: Review, source: Source): Promise<Revision> {
  return run(userId, async q => {
    confirm(input, source);
    const a = await access(q, null, boardId);
    if (!a.canReview) throw forbidden();
    if (input.decision !== "review" && input.decision !== "return") throw invalid("Choose review or return.");
    const c = input.checks;
    if (![c?.bank, c?.register, c?.payroll].every(v => typeof v === "boolean")) throw invalid("Record each of the three checks.");
    if (input.decision === "review" && !(c.bank && c.register && c.payroll)) {
      throw invalid("Complete all three checks or return this update to the teacher leaders.");
    }
    if (input.note !== undefined && typeof input.note !== "string") throw invalid("Enter a note for the teacher leaders.");
    const note = input.note?.trim() ?? "";
    if (note.length > 1000 || note.includes("\0")) throw invalid("Keep your note within 1,000 characters.");
    if (input.decision === "return" && !note) throw invalid("Tell the teacher leaders what to correct.");
    const current = await revision(q, a, input.id);
    if (current.status !== "prepared") throw changed();
    if (!current.canReview) {
      const [r] = await q("SELECT prepared_by = wf_me() AS mine FROM finance_board_revisions WHERE id = $1", [current.id]);
      if (r?.mine) throw new BoardPacketError(403, "You cannot review your own financial update.");
      throw changed();
    }
    await q(`INSERT INTO finance_board_reviews (revision_id, decision, bank, register, payroll, note, source)
      VALUES ($1, $2, $3, $4, $5, $6, $7)`, [current.id, input.decision, c.bank, c.register, c.payroll, note, source]);
    return revision(q, a, current.id);
  });
}

export function attachPacket(userId: string, schoolKey: string, input: Attach, source: Source): Promise<Revision> {
  return run(userId, async q => {
    confirm(input, source);
    if (!uuid.safeParse(input.meetingId).success) throw invalid("Choose a board meeting.");
    const a = await access(q, schoolKey, null);
    const current = await revision(q, a, input.id);
    if (!current.canAttach) throw changed();
    await q(`INSERT INTO finance_board_attachments (revision_id, meeting_id, source)
      VALUES ($1, $2, $3)`, [current.id, input.meetingId, source]);
    return revision(q, a, current.id);
  });
}

export function meetingPackets(userId: string, boardId: string, meetingId: string): Promise<Published[]> {
  return run(userId, async q => {
    if (!uuid.safeParse(boardId).success || !uuid.safeParse(meetingId).success) throw invalid("Choose a board meeting.");
    const rows = await q("SELECT * FROM wf_finance_meeting_packets($1, $2)", [boardId, meetingId]);
    return rows.map(r => ({
      id: r.id, period: r.period, revision: r.revision, summary: summarySchema.parse(r.summary),
      reviewedAt: iso(r.reviewed_at), meetingId: r.meeting_id, attachedAt: iso(r.attached_at),
    }));
  });
}

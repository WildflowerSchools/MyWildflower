import type { BoardReportPreview, BoardYear } from "@shared/board/financialUpdate";
import { prepareInput, previewInput, type FinancialInputs } from "@shared/board/financialInputs";
import { asUser, type Q } from "../db";
import { fingerprint } from "../confirm";
import { fiscalYearEnd } from "../plan/staff";
import { BoardPacketError, preparePacket } from "./boardPackets";
import { projectUpdate, endDate } from "./boardProjection";
import { readBoardSources } from "./boardSources";
import { fiscalYear, type QboBoardMonth } from "./quickbooks";
import { today } from "./service";

async function school(q: Q, key: string) {
  const [row] = await q<{school_name: string}>(`SELECT school_name FROM wf_my_menu_schools()
    WHERE school_key=$1 AND relation='teacher_leader' AND wf_facility_plan_tl($1)`, [key]);
  if (!row) throw new BoardPacketError(403, "Only a teacher leader at this school can prepare its update.");
  return row.school_name;
}

// Check the scope before looking up Field Guide, outside the write transaction.
// Recheck in the transaction that reads the school sources and produces the copy.
async function periodFor(userId: string, key: string, period: string) {
  const now = today();
  if (period >= now.slice(0,7)) throw new BoardPacketError(400, "Choose a month that has ended.");
  if (!key || key.length > 100) throw new BoardPacketError(400, "Choose a school.");
  await asUser(userId, q => school(q, key));
  const end = await fiscalYearEnd(userId, key);
  return { fy: fiscalYear(end.month, period + "-01"), defaultYear: end.source === "default", today: now };
}

async function assemble(q: Q, userId: string, key: string, input: FinancialInputs,
  dates: Awaited<ReturnType<typeof periodFor>>): Promise<BoardReportPreview> {
  const schoolName = await school(q, key);
  const { fy } = dates;
  const [qb] = await q<{ history: QboBoardMonth[] | null; read_at: Date; failed: boolean }>(
    `SELECT s.data->'boardMonths' AS history, s.read_at,
       c.last_error IS NOT NULL OR c.status <> 'connected' AS failed
     FROM finance_snapshots s JOIN finance_connections c USING (school_key, provider)
     WHERE s.school_key=$1 AND s.provider='quickbooks'`, [key]);
  const sources = await readBoardSources(q, key, fy.planYear, endDate(fy.now), input.forecastId, fy.startDate);
  const [previous] = await q<{ period: string; forecast: BoardYear }>(
    `SELECT r.period, r.summary->'forecast' AS forecast FROM finance_board_revisions r
      JOIN finance_board_attachments a ON a.revision_id=r.id
      WHERE r.school_key=$1 AND r.period < $2 AND r.summary->>'fiscalStart'=$3
        AND jsonb_typeof(r.summary->'forecast')='object'
      ORDER BY r.period DESC, r.revision DESC LIMIT 1`, [key, input.period, fy.startDate]);
  const report = projectUpdate(input, {
    ...dates, schoolName, sources, previous: previous ?? null, history: qb?.history ?? [],
    refreshedAt: qb?.read_at?.toISOString() ?? null, refreshFailed: !!qb?.failed,
  });
  const previewKey = fingerprint({ userId, key, input, summary: report.summary, supporting: report.supporting });
  return { ...report, previewKey };
}

export async function previewUpdate(userId: string, key: string, body: unknown) {
  const input = previewInput.parse(body);
  const dates = await periodFor(userId, key, input.period);
  return asUser(userId, q => assemble(q, userId, key, input, dates));
}

export async function prepareUpdate(userId: string, key: string, body: unknown, source: "web" | "claude") {
  const { expectedRevision, confirmed, previewKey, ...input } = prepareInput.parse(body);
  const dates = await periodFor(userId, key, input.period);
  return preparePacket(userId, key, { expectedRevision, confirmed, period: input.period }, async q => {
    const updated = await assemble(q, userId, key, input, dates);
    if (updated.previewKey !== previewKey) throw new BoardPacketError(409, "The figures changed. Refresh and check the preview again.");
    if (updated.blockers.length) throw new BoardPacketError(400, updated.blockers[0]);
    return { summary: updated.summary, supporting: updated.supporting };
  }, source);
}

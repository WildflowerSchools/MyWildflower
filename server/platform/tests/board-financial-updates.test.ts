// Run after support, calendar and menu in a throwaway platform database.
// DATABASE_URL=... npx tsx server/platform/tests/board-financial-updates.test.ts
// The reports here are fictional. No bank, accounting, email or Drive calls.
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import type { BoardReport, BoardSupport, BoardYear } from "@shared/board/financialUpdate";
import { asSystem, asUser, migratePlatform, type Q } from "../db";
import { publicPage } from "../board/service";
import * as packets from "../finance/boardPackets";
import { previewUpdate, prepareUpdate } from "../finance/boardUpdate";

delete process.env.FIELD_GUIDE_API_URL; // Exercise the default fiscal calendar offline.

let passed = 0;
async function check(name: string, test: () => Promise<void>) {
  await test();
  console.log("ok", name);
  passed++;
}
const denied = (call: Promise<unknown>) => assert.rejects(call,
  (err: unknown) => err instanceof packets.BoardPacketError && [403, 404].includes(err.status));
const invalid = (call: Promise<unknown>) => assert.rejects(call,
  (err: unknown) => err instanceof packets.BoardPacketError && [400, 409, 422].includes(err.status));
async function winner(first: Promise<packets.Revision>, second: Promise<packets.Revision>) {
  const results = await Promise.allSettled([first, second]);
  assert.equal(results.filter(r => r.status === "fulfilled").length, 1, "a racing request won twice or both requests failed");
  const rejected = results.find(r => r.status === "rejected")!;
  assert.ok(rejected.reason instanceof packets.BoardPacketError);
  assert.equal(rejected.reason.status, 409);
  return results.find(r => r.status === "fulfilled")!.value;
}

const fullChecks = { bank: true, register: true, payroll: true };

const key = "packet-fixture-a", otherKey = "packet-fixture-b";
const board = randomUUID(), otherBoard = randomUUID(), slug = "financial-update-" + board;
const run = randomUUID().slice(0, 8);
const email = (role: string) => `board-${role}-${run}@example.org`;
const roles = ["treasurer", "chair", "acting", "director", "invited", "unverified"] as const;
type Role = typeof roles[number];

async function setup(q: Q) {
  const users = await q<{ id: string; email: string }>("SELECT id, email FROM users");
  const user = (address: string) => users.find(u => u.email === address)!.id;
  const tl = user("tl1@school.org"), elsewhere = user("other@example.org");
  const ids = {} as Record<Role, string>;
  const members = {} as Record<Role, string>;
  // Keep these fixtures isolated from the Acorn and Birch boards used elsewhere.
  for (const [school, schoolKey, person, boardId, owner] of [
    [8971, key, 7001, board, "tl1@school.org"], [8972, otherKey, 7004, otherBoard, "other@example.org"],
  ] as const) {
    await q("INSERT INTO mywildflower.schools(id,external_identifier,name,fg_school_id) VALUES ($1,$2,'School with a common name',$3)", [school, schoolKey, boardId]);
    const [rel] = await q("INSERT INTO mywildflower.school_relationships(person_id,school_id) VALUES ($1,$2) RETURNING id", [person, school]);
    await q(`INSERT INTO mywildflower.taggings(tag_id,taggable_type,taggable_id,context)
      SELECT id,'SchoolRelationship',$1,'roles' FROM mywildflower.tags WHERE name='Teacher Leader' LIMIT 1`, [rel.id]);
    await q(`INSERT INTO board_boards(name,school_name,creator_email,fg_school_id,auto_invites,share_with_wildflower)
      VALUES ('Test board','School with a common name',$1,$2,false,true)`, [owner, boardId]);
  }
  for (const role of roles) {
    const [u] = await q("INSERT INTO public.users(email) VALUES ($1) RETURNING id", [email(role)]);
    ids[role] = u.id;
    await q(`INSERT INTO platform_identities(provider,subject,user_id,email,email_verified)
      VALUES('email',$1,$2,$3,$4)`, [u.id, u.id, email(role), role !== "unverified"]);
    const [member] = await q(`INSERT INTO board_members(board_id,email,kind,officer,status,access)
      VALUES ($1,$2,'director',$3,$4,$5) RETURNING id`, [board, email(role), role === "treasurer" || role === "chair" ? role : null,
      role === "invited" ? "invited" : "active", role === "director" ? "manage" : "view"]);
    members[role] = member.id;
  }
  // Being a TL at one school and a board member at another is ordinary.
  await q("INSERT INTO board_members(board_id,email,kind,status) VALUES ($1,'other@example.org','director','active')", [board]);
  await q(`UPDATE board_boards SET public_page=true, public_calendar=true, public_minutes=true, public_slug=$1,
    acting_treasurer_id=$2 WHERE id=$3`, [slug, members.acting, board]);
  const meeting = async (id: string, title: string, status = "planned") => {
    const [m] = await q<{ id: string }>(`INSERT INTO board_meetings(board_id,title,meets_on,confirmed,status)
      VALUES ($1,$2,current_date + 14,true,$3) RETURNING id`, [id, title, status]);
    return m.id;
  };
  return { tl, elsewhere, staff: user("staff.member@wildflowerschools.org"), ids, members,
    meeting: await meeting(board, "Monthly meeting"), later: await meeting(board, "Later meeting"),
    cancelled: await meeting(board, "Cancelled", "cancelled"), foreign: await meeting(otherBoard, "Foreign meeting") };
}

async function cleanup(q: Q) {
  await q("DELETE FROM board_boards WHERE id = ANY($1::uuid[])", [[board, otherBoard]]);
  await q(`DELETE FROM mywildflower.taggings WHERE taggable_type='SchoolRelationship' AND taggable_id IN
    (SELECT id FROM mywildflower.school_relationships WHERE school_id IN (8971,8972))`);
  await q("DELETE FROM mywildflower.school_relationships WHERE school_id IN (8971,8972)");
  await q("DELETE FROM mywildflower.schools WHERE external_identifier IN ($1,$2)", [key, otherKey]);
  await q("DELETE FROM public.users WHERE email=ANY($1::text[])", [roles.map(email)]);
}

function report(period: string, context: string) {
  const year = period.slice(0, 4), elapsed = Number(period.slice(5));
  const through = new Date(Date.UTC(Number(year), elapsed, 0)).toISOString().slice(0, 10);
  const ytd: BoardYear = { students: 18, groups: [{ label: "Primary", students: 18 }], fte: 2, supportPct: 30,
    studentEarnings: 9000 * elapsed, expenses: 8000 * elapsed, income: 9000 * elapsed, net: 1000 * elapsed,
    facilities: 1200 * elapsed, fundraising: 0 };
  const summary: BoardReport = {
    schoolName: "School with a common name", period, through, fiscalStart: year + "-01-01", fiscalEnd: year + "-12-31",
    booksThrough: through, refreshedAt: through + "T22:00:00.000Z", basis: "Cash", ytd,
    months: Array.from({ length: 12 }, (_, i) => {
      const actual = i < elapsed;
      return { month: year + "-" + String(i + 1).padStart(2, "0"), state: actual ? "actual" : "future",
        students: actual ? 18 : null, groups: actual ? ytd.groups : [], studentEarnings: actual ? 9000 : null,
        income: actual ? 9000 : null, expenses: actual ? 8000 : null, net: actual ? 1000 : null, cashEnd: actual ? 12000 : null };
    }),
    original: null, ratified: null, revised: false, previous: null, previousPeriod: null, forecast: null,
    position: { cash: 12000, restricted: 2000, available: 10000, dailyCost: 250, days: 48, availableDays: 40,
      receivables: 0, payables: 0, accountsPayable: 0, creditCards: 0, loans: null, nextPayment: null,
      nextDue: null, assets: 12000, liabilities: 0, equity: 12000 },
    lowPoint: null, coveragePct: 112.5, highlights: [], caveats: [], reported: [],
    narrative: { context, purpose: "update", actions: "Follow the collection schedule.", request: "" },
  };
  const supporting: BoardSupport = { originalId: null, ratifiedId: null, forecastId: null, checks: [], sourceNotes: ["Reviewer evidence only"] };
  return { summary, supporting };
}

await migratePlatform();
await migratePlatform();
const f = await asSystem(setup);
const { tl, elsewhere, staff, ids, members, meeting } = f;
const period = "2025-03";
const prepare = (expectedRevision: number, text: string, id = tl) =>
  packets.preparePacket(id, key, { period, expectedRevision, confirmed: true }, report(period, text), "web");
const review = (id: string, userId = ids.treasurer) =>
  packets.reviewPacket(userId, board, { id, decision: "review", checks: fullChecks, note: "Checked privately", confirmed: true }, "web");
const attach = (id: string, meetingId = meeting, userId = tl) =>
  packets.attachPacket(userId, key, { id, meetingId, confirmed: true }, "web");
const visible = (userId = ids.director, meetingId = meeting) => packets.meetingPackets(userId, board, meetingId);
const change = (statement: string, params: unknown[]) => asSystem(q => q(statement, params));

try {
  await check("school leaders and board officers have separate, current permissions", async () => {
    const desk = await packets.schoolPacketDesk(tl, key);
    assert.equal(desk.boardId, board);
    assert.ok(desk.canPrepare && !desk.canReview);
    assert.deepEqual(desk.meetings.map(m => m.id).sort(), [meeting, f.later].sort());
    const treasurer = await packets.boardPacketDesk(ids.treasurer, board);
    assert.ok(treasurer.canReview && !treasurer.canPrepare);
    assert.equal(treasurer.reviewerRole, "named");
    const chair = await packets.boardPacketDesk(ids.chair, board);
    assert.ok(chair.isChair && !chair.canReview && !chair.canPrepare);
    const other = await packets.schoolPacketDesk(elsewhere, otherKey);
    assert.equal(other.boardId, otherBoard);
    for (const user of [ids.director, ids.acting, ids.invited, ids.unverified, staff, elsewhere]) {
      await denied(packets.boardPacketDesk(user, board));
    }
    for (const user of [ids.director, ids.treasurer, ids.chair, elsewhere, staff]) await denied(prepare(0, "Forbidden", user));
    for (const user of [ids.invited, ids.unverified, staff]) await denied(visible(user));
    await denied(packets.schoolPacketDesk(tl, otherKey));
    await denied(packets.meetingPackets(tl, board, f.foreign));
  });

  await check("matching school names do not connect boards, expired or unverified leaders lose preparation", async () => {
    await change("UPDATE mywildflower.schools SET fg_school_id=NULL WHERE external_identifier=$1", [key]);
    await denied(packets.schoolPacketDesk(tl, key));
    await denied(packets.boardPacketDesk(ids.treasurer, board));
    await change("UPDATE mywildflower.schools SET fg_school_id=$1 WHERE external_identifier=$2", [board, key]);
    await change("UPDATE mywildflower.school_relationships SET end_date=current_date-1 WHERE school_id=$1", [8971]);
    await denied(prepare(0, "Expired"));
    await change("UPDATE mywildflower.school_relationships SET end_date=NULL WHERE school_id=$1", [8971]);
    const verify = (ok: boolean) => change("UPDATE platform_identities SET email_verified=$1 WHERE user_id=$2 AND provider='email' AND subject='901'", [ok, tl]);
    try {
      await verify(false);
      await denied(prepare(0, "Unverified leader"));
    } finally { await verify(true); }
  });

  let initial: packets.Revision, replacement: packets.Revision;
  await check("preparation requires confirmation, freezes only the allowed fields and stays off the meeting", async () => {
    const input = report(period, "An early draft");
    const action = { period, expectedRevision: 0, confirmed: true };
    await invalid(packets.preparePacket(tl, key, { ...action, confirmed: false }, input, "web"));
    await invalid(packets.preparePacket(tl, key, { ...action, period: "2025-02" }, input, "web"));
    // A newly added provider field must never become part of a board update.
    Object.assign(input.summary.position, { bankAccount: "Private account detail" });
    Object.assign(input.summary.months[0], { family: "Private family name" });
    Object.assign(input.summary.ytd.groups[0], { salary: "Private salary" });
    Object.assign(input.summary, { draft: "Private draft", supporting: input.supporting });
    initial = await packets.preparePacket(tl, key, action, input, "web");
    assert.equal(initial.status, "prepared");
    assert.equal(initial.revision, 1);
    assert.equal(initial.canAttach, false);
    assert.doesNotMatch(JSON.stringify(initial.summary), /Private|Reviewer evidence/);
    input.summary.narrative.context = "Changed after saving";
    const saved = (await packets.boardPacketDesk(ids.treasurer, board)).revisions[0];
    assert.equal(saved.summary.narrative.context, "An early draft");
    assert.deepEqual(saved.supporting.sourceNotes, ["Reviewer evidence only"]);
    assert.ok(saved.canReview);
    assert.deepEqual(await visible(), []);
    await invalid(attach(initial.id));
    await denied(review(initial.id, ids.director));
    await denied(review(initial.id, ids.chair));
    await denied(packets.reviewPacket(elsewhere, otherBoard, { id: initial.id, decision: "review", checks: fullChecks, confirmed: true }, "web"));
    await denied(packets.attachPacket(elsewhere, otherKey, { id: initial.id, meetingId: f.foreign, confirmed: true }, "web"));
  });

  await check("independent review requires all three checks and a return needs a reason", async () => {
    const action = { id: initial.id, decision: "review" as const, checks: fullChecks, confirmed: true };
    const request = (extra: Partial<Parameters<typeof packets.reviewPacket>[2]>) =>
      packets.reviewPacket(ids.treasurer, board, { ...action, ...extra }, "claude");
    await invalid(request({ confirmed: false }));
    for (const k of ["bank", "register", "payroll"]) await invalid(request({ checks: { ...fullChecks, [k]: false } }));
    await invalid(request({ decision: "return", note: "  " }));
    // One person can fill two roles. They may not sign their own report.
    await change("UPDATE board_members SET officer=NULL WHERE id=$1", [members.treasurer]);
    await change("UPDATE board_members SET officer='treasurer' WHERE board_id=$1 AND kind='teacher_leader'", [board]);
    await denied(review(initial.id, tl));
    await change("UPDATE board_members SET officer=NULL WHERE board_id=$1 AND kind='teacher_leader'", [board]);
    await change("UPDATE board_members SET officer='treasurer' WHERE id=$1", [members.treasurer]);
    const sentBack = await request({ decision: "return", checks: { ...fullChecks, bank: false }, note: "Recheck bank balance" });
    assert.equal(sentBack.status, "returned");
    assert.equal(sentBack.note, "Recheck bank balance");
    assert.equal(sentBack.reviewerRole, "named");
    await invalid(attach(initial.id));
    await invalid(review(initial.id));
    assert.deepEqual(await visible(), []);
  });

  await check("competing saves and competing reviews each have exactly one winner", async () => {
    const r = await winner(prepare(1, "Corrected A"), prepare(1, "Corrected B"));
    assert.equal(r.revision, 2);
    assert.equal(r.status, "prepared");
    await invalid(prepare(1, "Old browser"));
    const reviewed = await winner(review(r.id), review(r.id));
    assert.equal(reviewed.status, "reviewed");
    assert.equal(reviewed.reviewerRole, "named");
    assert.deepEqual(reviewed.checks, fullChecks);
    assert.deepEqual(await visible(), []);
    const desk = await packets.schoolPacketDesk(tl, key);
    assert.equal(desk.revisions.length, 2);
    assert.equal(desk.revisions.find(x => x.id === initial.id)?.status, "returned");
    assert.ok(desk.revisions.find(x => x.id === r.id)?.canAttach);
    replacement = r;
  });

  await check("a revoked sign-in invalidates a prior review before attachment", async () => {
    const verify = (ok: boolean) => change("UPDATE platform_identities SET email_verified=$1 WHERE user_id=$2", [ok, ids.treasurer]);
    try {
      await verify(false);
      await denied(packets.boardPacketDesk(ids.treasurer, board));
      const desk = await packets.schoolPacketDesk(tl, key);
      assert.equal(desk.revisions.find(r => r.id === replacement.id)?.canAttach, false);
      await invalid(attach(replacement.id));
      assert.deepEqual(await visible(), []);
    } finally { await verify(true); }
  });

  await check("treasurer turnover requires fresh review, falling back to the acting treasurer and then chair", async () => {
    await change("UPDATE board_members SET term_end=current_date-1 WHERE id=$1", [members.treasurer]);
    await denied(packets.boardPacketDesk(ids.treasurer, board));
    assert.equal((await packets.boardPacketDesk(ids.acting, board)).reviewerRole, "acting");
    await invalid(attach(replacement.id));
    const third = await prepare(2, "For acting reviewer");
    await invalid(attach(replacement.id));
    await denied(review(third.id, ids.treasurer));
    const acted = await review(third.id, ids.acting);
    assert.equal(acted.reviewerRole, "acting");
    await change("UPDATE board_members SET term_start=current_date+1 WHERE id=$1", [members.acting]);
    await denied(packets.boardPacketDesk(ids.acting, board));
    await invalid(attach(third.id));
    const chair = await packets.boardPacketDesk(ids.chair, board);
    assert.ok(chair.isChair && chair.canReview && chair.reviewerRole === "chair");
    const fourth = await prepare(3, "Reviewed by the chair");
    const reviewed = await review(fourth.id, ids.chair);
    assert.equal(reviewed.reviewerRole, "chair");
    assert.equal(reviewed.status, "reviewed");
    replacement = reviewed;
  });

  await check("a reviewed update needs a confirmed attachment to a current meeting of this school", async () => {
    const { id } = replacement;
    await denied(attach(id, meeting, ids.chair));
    await denied(attach(id, meeting, ids.director));
    await invalid(packets.attachPacket(tl, key, { id, meetingId: meeting, confirmed: false }, "web"));
    for (const m of [f.foreign, f.cancelled]) {
      await assert.rejects(attach(id, m), (e: any) => [404, 409].includes(e.status));
    }
    await change("UPDATE board_meetings SET archived_at=now() WHERE id=$1", [f.later]);
    await assert.rejects(attach(id, f.later), (e: any) => [404, 409].includes(e.status));
    await change("UPDATE board_meetings SET archived_at=NULL WHERE id=$1", [f.later]);
    assert.deepEqual(await visible(), []);
    const published = await winner(attach(id), attach(id));
    assert.equal(published.meetingId, meeting);
    assert.equal(published.status, "attached");
    assert.deepEqual(await visible(ids.director, f.later), []);
    await invalid(attach(id, f.later));
  });

  await check("board members see one reviewed summary, with no working versions or private supporting material", async () => {
    const reports = await visible();
    assert.equal(reports.length, 1);
    const [published] = reports;
    assert.equal(published.id, replacement.id);
    assert.equal(published.summary.narrative.context, "Reviewed by the chair");
    assert.deepEqual(Object.keys(published).sort(), ["attachedAt", "id", "meetingId", "period", "reviewedAt", "revision", "summary"]);
    assert.doesNotMatch(JSON.stringify(reports), /Checked privately|Reviewer evidence|An early draft|Recheck bank balance|@example.org/);
    assert.deepEqual(await visible(elsewhere), reports, "the TL from another school has ordinary director access here");
    await denied(visible(ids.acting));
    await denied(visible(ids.treasurer));
    const page = await publicPage(slug);
    assert.ok(page.meetings?.some(m => m.title === "Monthly meeting"), "the public calendar really is enabled");
    assert.doesNotMatch(JSON.stringify(page), /Reviewed by the chair|Reviewer evidence|availableDays|cashEnd|financialUpdates|financialPackets/);
    const [stored] = await asSystem(q => q("SELECT packet_links, raw_notes, minutes FROM board_meetings WHERE id=$1", [meeting]));
    assert.deepEqual(stored, { packet_links: [], raw_notes: "", minutes: "" });
  });

  await check("database policies hide the private rows and prevent changes even by their authors", async () => {
    const rows = (userId: string) => asUser(userId, q => q(`SELECT id FROM finance_board_revisions WHERE board_id=$1
      UNION ALL SELECT revision_id FROM finance_board_reviews WHERE revision_id=$2
      UNION ALL SELECT revision_id FROM finance_board_attachments WHERE revision_id=$2`, [board, replacement.id]));
    assert.equal((await rows(tl)).length, 6);
    assert.equal((await rows(ids.chair)).length, 6);
    for (const user of [ids.director, ids.invited, ids.unverified, ids.treasurer, staff, elsewhere]) assert.deepEqual(await rows(user), []);
    for (const [userId, statement] of [
      [tl, "UPDATE finance_board_revisions SET summary='{}' WHERE id=$1"],
      [ids.chair, "UPDATE finance_board_reviews SET note='Changed' WHERE revision_id=$1"],
      [tl, "DELETE FROM finance_board_attachments WHERE revision_id=$1"],
      [tl, "DELETE FROM finance_board_revisions WHERE id=$1"],
    ]) {
      await assert.rejects(asUser(userId, q => q(statement, [replacement.id])), (err: any) => err.code === "42501");
    }
    assert.equal((await visible())[0].id, replacement.id);
  });

  await check("a correction replaces the published version only after another review and explicit attachment", async () => {
    const fresh = await prepare(4, "Corrected cash figure");
    assert.equal((await visible())[0].id, replacement.id);
    await invalid(attach(fresh.id));
    await review(fresh.id, ids.chair);
    assert.equal((await visible())[0].id, replacement.id);
    await attach(fresh.id);
    assert.deepEqual((await visible()).map(x => x.id), [fresh.id]);
    const desk = await packets.schoolPacketDesk(tl, key);
    assert.equal(desk.revisions.length, 5);
    assert.equal(desk.revisions.find(r => r.id === replacement.id)?.status, "attached");
    assert.ok(desk.revisions.every(r => !r.canAttach));
    assert.deepEqual(await visible(ids.director, f.later), []);
  });

  await check("later drafts cannot be reviewed out of order or appear as published history", async () => {
    const another = "2025-04";
    const prepareNext = (expectedRevision: number) => packets.preparePacket(tl, key,
      { period: another, expectedRevision, confirmed: true }, async () => report(another, "Not shared yet"), "claude");
    const first = await prepareNext(0), second = await prepareNext(1);
    await invalid(review(first.id, ids.chair));
    assert.equal((await review(second.id, ids.chair)).status, "reviewed");
    const third = await prepareNext(2);
    await invalid(attach(second.id));
    const current = await packets.boardPacketDesk(ids.chair, board);
    assert.deepEqual(current.revisions.filter(r => r.canReview).map(r => r.id), [third.id]);
    const shared = await visible();
    assert.deepEqual(shared.map(r => r.period), [period]);
    assert.doesNotMatch(JSON.stringify(shared), /Not shared yet/);
  });

  await check("a manual month without QuickBooks needs a current preview and leaves Planning and Finance alone", async () => {
    const input = {
      period: "2024-07", booksThrough: "2024-07-31", categoriesChecked: true, restricted: 1500,
      months: { "2024-07": { students: 17, income: 9000, expenses: 8100, studentEarnings: 8700, cashEnd: 10100 } },
    };
    // A draft in the same year and an unrelated connection have private data.
    // Neither is a source for this update unless the teacher selects it.
    const sources = () => asSystem(async q => ({
      plans: await q("SELECT * FROM plan_versions WHERE school_key=$1", [key]),
      exercises: await q("SELECT * FROM plan_exercises WHERE school_key=$1", [key]),
      connections: await q("SELECT * FROM finance_connections WHERE school_key=$1", [key]),
      snapshots: await q("SELECT * FROM finance_snapshots WHERE school_key=$1", [key]),
    }));
    await asSystem(async q => {
      await q("INSERT INTO plan_versions(school_key,fiscal_year,name,created_by) VALUES ($1,2024,'Private scenario',$2)", [key, tl]);
      await q("INSERT INTO finance_connections(school_key,provider,external_id,environment) VALUES ($1,'stripe','Private account','test')", [key]);
      await q(`INSERT INTO finance_snapshots(school_key,provider,data) VALUES ($1,'stripe','{"note":"Private balance detail"}')`, [key]);
    });
    try {
      const before = await sources();
      await denied(previewUpdate(elsewhere, key, input));
      const preview = await previewUpdate(tl, key, input);
      assert.deepEqual(preview.blockers, []);
      assert.equal(preview.summary.refreshedAt, null);
      assert.equal(preview.summary.ytd.net, 900);
      assert.equal(preview.summary.position.available, 8600);
      assert.equal(preview.summary.months[0].state, "actual");
      assert.equal(preview.summary.forecast, null);
      assert.equal(preview.forecastChoices.length, 1);
      const submit = { ...input, confirmed: true, expectedRevision: 0, previewKey: preview.previewKey };
      await denied(prepareUpdate(elsewhere, key, submit, "web"));
      await assert.rejects(prepareUpdate(tl, key, { ...submit, restricted: 2000 }, "web"),
        (e: unknown) => e instanceof packets.BoardPacketError && e.status === 409);
      const desk = await packets.schoolPacketDesk(tl, key);
      assert.ok(!desk.revisions.some(r => r.period === input.period));
      const saved = await prepareUpdate(tl, key, submit, "web");
      assert.equal(saved.status, "prepared");
      assert.deepEqual(saved.summary, preview.summary);
      assert.doesNotMatch(JSON.stringify(saved), /Private scenario|Private account|Private balance detail|forecastChoices/);
      assert.ok(!(await visible()).some(r => r.period === input.period));
      assert.deepEqual(await sources(), before);
    } finally {
      await asSystem(async q => {
        await q("DELETE FROM plan_versions WHERE school_key=$1", [key]);
        await q("DELETE FROM finance_snapshots WHERE school_key=$1", [key]);
        await q("DELETE FROM finance_connections WHERE school_key=$1", [key]);
      });
    }
  });

  await check("resigned directors lose access and a replacement meeting never inherits an old packet", async () => {
    await change("UPDATE board_members SET status='former' WHERE id=$1", [members.director]);
    await denied(visible());
    assert.equal((await visible(elsewhere)).length, 1);
    await change("UPDATE board_meetings SET archived_at=now() WHERE id=$1", [meeting]);
    await denied(visible(elsewhere));
    await change("DELETE FROM board_meetings WHERE id=$1", [meeting]);
    await change(`INSERT INTO board_meetings(id,board_id,title,meets_on)
      VALUES ($1,$2,'New meeting',current_date+30)`, [meeting, board]);
    assert.deepEqual(await visible(elsewhere), []);
  });
} finally {
  await asSystem(cleanup);
}
console.log(passed, "board financial update checks passed");
process.exit(0);

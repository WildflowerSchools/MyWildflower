// The board tool: who can see and change what, the school year plan, meetings to approved minutes,
// resolutions, and the emailed sign-in for board members. Runs like roadmap.test.ts (see README.md),
// with the same seeded users, and adds what it needs: a stub mywildflower.users table when the test
// database has none, email sign-in identities, and the "board" beta switch for one teacher leader.
// Run: DATABASE_URL=... npx tsx server/platform/tests/board.test.ts

import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { planYear } from "@shared/board/calendar";
import { boardChecks } from "@shared/board/checks";
import { asSystem, migratePlatform } from "../db";
import { setMailer, type Mail } from "../mail";
import * as b from "../board/service";
import { proposeMeetings } from "../board/schedule";
import { resolutionsForSubjob, searchResolutions } from "../board/cards";
import { requestLink, sendInvite, useLink } from "../board/signin";

let n = 0; const check = (name: string, fn: () => void | Promise<void>) => Promise.resolve(fn()).then(() => { n++; console.log("ok", name); });
const rejects = async (p: Promise<unknown>, re: RegExp, status?: number) => { try { await p; } catch (e: any) { assert.match(e.message, re); if (status) assert.equal(e.status, status); return; } assert.fail("expected rejection " + re); };

// ---------- pure parts ----------
const facts = { stage: "open" as const, kind: "independent" as const, state: "MA", firstSchoolYear: 2020, fiscalYearStartMonth: 7, noticeDays: 7, hasAudit: false, hasLoans: false, insuranceRenewalMonth: null, openMeetings: false };
await check("open school: four quarterly meetings, 990 before it is due", () => {
  const p = planYear(facts, 2026);
  assert.deepEqual(p.meetings.map((m) => m.key), ["q1", "q2", "q3", "q4"]);
  assert.equal(p.meetings[0].meetsOn, "2026-09-17"); // third Thursday of September
  const f990 = p.items.find((i) => i.title === "Approve the Form 990")!;
  // Last year's 990 is due 2026-11-15: approve it at the last meeting at least a week before.
  assert.equal(f990.meetingKey, "q1");
  assert.match(f990.detail!, /2026-11-15/);
  assert.equal(p.items.filter((i) => i.title.startsWith("Board review of bank")).length, 12);
});
await check("year 1 school adds the October check-in", () => {
  const p = planYear({ ...facts, firstSchoolYear: 2026 }, 2026);
  assert.ok(p.meetings.some((m) => m.key === "y1oct"));
  assert.ok(p.items.some((i) => i.title.startsWith("Year 2 budget") && i.meetingKey === "q3"));
});
await check("new school: the first four meetings, in order", () => {
  const p = planYear({ ...facts, stage: "new", firstSchoolYear: null }, 2026);
  assert.deepEqual(p.meetings.map((m) => m.key).slice(0, 4), ["first1", "first2", "first3", "first4"]);
});
await check("MN charter: monthly authorizer uploads", () => {
  const p = planYear({ ...facts, kind: "charter", state: "MN" }, 2026);
  assert.equal(p.items.filter((i) => i.title.startsWith("Send agenda")).length, 12);
});
await check("board checks", () => {
  const m = (o: any) => ({ id: o.id, name: o.id, email: `${o.id}@x.org`, kind: "director", voting: true, officer: null, status: "active", termEnd: null, skills: [], paidStaff: false, relativeOfTl: false, coiDisclosedOn: "2026-10-01", ...o });
  const c = boardChecks([m({ id: "a", officer: "treasurer", paidStaff: true }), m({ id: "b", relativeOfTl: true, termEnd: "2026-12-31" })], { minDirectors: 3, quorumNumber: null, noticeDays: 7 }, "2026-12-11");
  const keys = c.map((x) => x.key);
  for (const k of ["officer_chair", "officer_secretary", "too_few", "independence", "skills", "term_ending_b"]) assert.ok(keys.includes(k), k);
  assert.equal(c.find((x) => x.key === "independence")!.tone, "bad");
  assert.ok(!keys.includes("officer_treasurer"));
});

// ---------- database ----------
await migratePlatform();
const sent: Mail[] = [];
setMailer(async (m) => { sent.push(m); });

const U = await asSystem((q) => q<{ id: string; email: string }>("SELECT id, email FROM users"));
const id = (email: string) => U.find((u) => u.email === email)!.id;
const tl = id("tl1@school.org"), admin = id("tl2@other.org"), staff = id("staff.member@wildflowerschools.org");
const T = (userId: string, email: string): b.Actor => ({ userId, email, name: null, source: "web" });
const tlA = T(tl, "tl1@school.org");

await asSystem(async (q) => {
  await q("CREATE SCHEMA IF NOT EXISTS mywildflower");
  await q("CREATE TABLE IF NOT EXISTS mywildflower.users (id integer PRIMARY KEY, is_admin boolean, deleted_at timestamptz)");
  await q("CREATE SEQUENCE IF NOT EXISTS mywildflower.users_id_seq START 5000");
  await q("ALTER TABLE mywildflower.users ALTER COLUMN id SET DEFAULT nextval('mywildflower.users_id_seq')");
  for (const c of ["email text", "encrypted_password text", "person_id integer", "external_identifier text", "jti text", "created_at timestamp", "updated_at timestamp"]) {
    await q(`ALTER TABLE mywildflower.users ADD COLUMN IF NOT EXISTS ${c}`);
  }
  await q("INSERT INTO mywildflower.users (id, is_admin, email) VALUES (901, false, 'tl1@school.org'), (902, true, 'tl2@other.org'), (903, false, 'staff.member@wildflowerschools.org') ON CONFLICT (id) DO UPDATE SET is_admin = EXCLUDED.is_admin, email = EXCLUDED.email, deleted_at = NULL");
  for (const [sub, uid, email, hd] of [["901", tl, "tl1@school.org", null], ["902", admin, "tl2@other.org", null], ["903", staff, "staff.member@wildflowerschools.org", "wildflowerschools.org"]]) {
    await q(`INSERT INTO platform_identities (provider, subject, user_id, email, email_verified, hosted_domain) VALUES ('email', $1, $2, $3, true, $4)
             ON CONFLICT (provider, subject) DO UPDATE SET user_id = EXCLUDED.user_id, email = EXCLUDED.email, email_verified = true, hosted_domain = EXCLUDED.hosted_domain`, [sub, uid, email, hd]);
  }
  // Wildflower staff are the people on the staff list (normally copied from Field Guide; see staff-list.test.ts).
  await q("INSERT INTO program_staff (email, name) VALUES ('staff.member@wildflowerschools.org', 'Staff Member') ON CONFLICT (email) DO NOTHING");
  // Start clean: earlier runs' boards and the members' test accounts.
  await q("DELETE FROM board_boards WHERE name LIKE 'Test board%' OR name LIKE 'Test FG board%'");
  await q("DELETE FROM board_sign_in_tokens");
  await q("DELETE FROM feature_flag_members WHERE flag_key = 'board'");
  await q("DELETE FROM platform_identities WHERE email IN ('member@example.org', 'treasurer@example.org')");
  await q("DELETE FROM users WHERE email IN ('member@example.org', 'treasurer@example.org')");
  await q("DELETE FROM mywildflower.users WHERE email IN ('member@example.org', 'treasurer@example.org')");
});

await check("starting a board needs the beta switch", () => rejects(b.createBoard(tlA, { name: "Test board", fgSchoolId: randomUUID() }), /in testing/, 403));
await asSystem((q) => q("INSERT INTO feature_flag_members (flag_key, mw_user_id) VALUES ('board', 901)"));

const created = await b.createBoard(tlA, { name: "Test board Acorn", state: "ma", stage: "open", firstSchoolYear: 2020, fgSchoolId: randomUUID() });
const boardId = created.board.id;
await check("the starter manages it; no meetings are made up, and the board is told so", async () => {
  assert.equal(created.board.role, "manage");
  assert.equal(created.board.state, "MA");
  assert.equal(created.board.shareWithWildflower, true, "shares with Wildflower by default");
  assert.equal(created.members.length, 1);
  assert.equal(created.members[0].kind, "teacher_leader");
  assert.equal((await b.listMeetings(tl, boardId)).length, 0);
  assert.ok(created.checks.some((c) => c.key === "no_meetings"));
});
await b.updateBoard(tlA, boardId, { shareWithWildflower: false });
await check("asked to, the tool proposes meetings 18 months ahead", async () => {
  const proposal = await proposeMeetings(tlA, boardId, { description: "  " });
  assert.equal(proposal.source, "standard");
  assert.equal((await b.listMeetings(tl, boardId)).length, 0, "proposing saves nothing");
  assert.equal((await b.acceptMeetings(tlA, boardId, proposal)).added, proposal.meetings.length);
  const t = b.today();
  const all = await b.listMeetings(tl, boardId);
  assert.ok(all.every((m) => m.meetsOn >= t), "nothing planned in the past");
  const horizon = new Date(Date.parse(`${t}T00:00:00Z`) + 455 * 86400_000).toISOString().slice(0, 10);
  assert.ok(all.some((m) => m.meetsOn >= horizon), "a meeting at least 15 months out");
  const nextYear = created.schoolYear + 1;
  const nextQuarterlies = all.filter(m => b.schoolYearOf(m.meetsOn, created.board.fiscalYearStartMonth) === nextYear);
  assert.deepEqual(nextQuarterlies.map(m => m.planKey).sort(), ["q1", "q2", "q3", "q4"],
    "each quarter of the next fiscal year has its own meeting for the financial update");
  assert.ok(all.every((m) => !m.confirmed), "planned dates start unconfirmed");
  assert.deepEqual((await proposeMeetings(tlA, boardId, {})).meetings, [], "nothing left to propose");
  assert.deepEqual(await b.acceptMeetings(tlA, boardId, proposal), { added: 0, skipped: proposal.meetings.length });
  const y = await b.getYear(tl, boardId, created.schoolYear + 1);
  assert.ok(y.planned && y.items.length >= 16);
});
await check("the year can be edited: add and remove the board's own items", async () => {
  const it = await b.addCalendarItem(tlA, boardId, { title: "Annual retreat", dueOn: "2027-08-15", kind: "review" });
  assert.equal(it.schoolYear, 2027);
  await b.updateCalendarItem(tlA, boardId, it.id, { title: "Annual board retreat" });
  assert.deepEqual(await b.deleteCalendarItem(tlA, boardId, it.id), { deleted: true });
});
await check("the board list says which board is the teacher leader's own school", async () => {
  const mine = (await b.listBoards(tl)).boards.find((x) => x.id === boardId);
  assert.equal(mine?.myKind, "teacher_leader");
});
await check("others don't see it", async () => {
  assert.equal((await b.listBoards(admin)).boards.length, 0);
  await rejects(b.getBoard(admin, boardId), /No such board/, 404);
  await rejects(b.getBoard(staff, boardId), /No such board/, 404);
});
await check("Wildflower staff read it once shared, never change it", async () => {
  await b.updateBoard(tlA, boardId, { shareWithWildflower: true });
  assert.equal((await b.getBoard(staff, boardId)).board.role, "staff");
  assert.equal((await b.getBoard(admin, boardId)).board.role, "staff");
  await rejects(b.createMeeting(T(staff, "staff.member@wildflowerschools.org"), boardId, { meetsOn: "2027-01-01" }), /read a shared board/, 403);
  await b.updateBoard(tlA, boardId, { shareWithWildflower: false });
  await rejects(b.getBoard(staff, boardId), /No such board/, 404);
});

// A confirmed meeting before the member joins: they get its invitation when added.
await b.updateBoard(tlA, boardId, { videoLink: "https://zoom.us/j/123", timeZone: "America/New_York" });
const early = await b.createMeeting(tlA, boardId, { meetsOn: "2027-01-21", startTime: "18:30", title: "Test January meeting" });
await check("confirming emails calendar invitations with the standing link", async () => {
  sent.length = 0;
  await rejects(b.updateMeeting(tlA, boardId, early.meeting.id, { startTime: null, confirmed: true }), /start time/, 400);
  await b.updateMeeting(tlA, boardId, early.meeting.id, { startTime: "18:30", confirmed: true });
  assert.equal(sent.length, 1); // only the TL is on the board so far
  const ics = Buffer.from(sent[0].attachments![0].content, "base64").toString();
  assert.match(ics, /METHOD:REQUEST/);
  assert.match(ics, /DTSTART;TZID=America\/New_York:20270121T183000/);
  assert.match(ics, /zoom\.us\/j\/123/);
  assert.match(ics, /SEQUENCE:1/);
});
sent.length = 0;
const member = await b.addMember(tlA, boardId, { email: "Member@Example.org", name: "Mo Member", skills: ["Finance", "Nope"] });
await check("a person added later gets the confirmed meetings' invitations, and a note to confirm their email", () => {
  assert.deepEqual(sent.map((m) => m.to), ["member@example.org", "member@example.org"]);
  assert.match(sent[1].subject, /confirm your email/i);
  assert.match(sent[1].text, /\/board\/confirm-email\?token=/);
});
await check("moving a confirmed meeting sends updates; cancelling sends cancellations", async () => {
  sent.length = 0;
  await b.updateMeeting(tlA, boardId, early.meeting.id, { topic: "no change to time" });
  assert.equal(sent.length, 0);
  await b.updateMeeting(tlA, boardId, early.meeting.id, { startTime: "19:00" });
  assert.equal(sent.length, 2);
  assert.match(sent[0].subject, /^Updated/);
  sent.length = 0;
  await rejects(b.deleteMeeting(tlA, boardId, early.meeting.id), /Mark it cancelled/, 400);
  await b.updateMeeting(tlA, boardId, early.meeting.id, { status: "cancelled" });
  assert.equal(sent.length, 2);
  assert.match(Buffer.from(sent[0].attachments![0].content, "base64").toString(), /METHOD:CANCEL/);
});
await check("archiving a meeting hides it; bringing it back restores it; a confirmed one is cancelled first", async () => {
  const m = await b.createMeeting(tlA, boardId, { meetsOn: "2027-02-18", startTime: "18:30", title: "Test archive meeting" });
  await b.updateMeeting(tlA, boardId, m.meeting.id, { confirmed: true });
  await rejects(b.archiveMeeting(T(admin, "tl2@other.org"), boardId, m.meeting.id, true), /No such board/, 404);
  sent.length = 0;
  await b.archiveMeeting(tlA, boardId, m.meeting.id, true);
  assert.equal(sent.length, 2);
  assert.match(Buffer.from(sent[0].attachments![0].content, "base64").toString(), /METHOD:CANCEL/);
  const archivedAt = async () => (await b.listMeetings(tl, boardId)).find((x) => x.id === m.meeting.id)!.archivedAt;
  assert.ok(await archivedAt());
  const got = await b.getMeeting(tl, boardId, m.meeting.id);
  assert.ok(got.meeting.archivedAt);
  assert.equal(got.meeting.status, "cancelled");
  sent.length = 0;
  await b.archiveMeeting(tlA, boardId, m.meeting.id, false);
  assert.equal(sent.length, 0);
  assert.equal(await archivedAt(), null);
  await b.archiveMeeting(tlA, boardId, m.meeting.id, true);
});
await check("a new director: voting, view access, invited, a term", () => {
  assert.equal(member.email, "member@example.org");
  assert.deepEqual([member.voting, member.access, member.status], [true, "view", "invited"]);
  assert.deepEqual(member.skills, ["Finance"]);
  assert.ok(member.termEnd);
});
await check("treasurer: named, else acting, else the chair", async () => {
  let h = await b.getBoard(tl, boardId);
  assert.equal(h.checks.find((c) => c.key === "officer_treasurer")!.tone, "bad");
  await b.updateMember(tlA, boardId, member.id, { officer: "chair" });
  h = await b.getBoard(tl, boardId);
  assert.match(h.checks.find((c) => c.key === "officer_treasurer")!.text, /Mo Member is acting treasurer as chair/);
  await b.updateMember(tlA, boardId, member.id, { officer: null });
  await b.updateBoard(tlA, boardId, { actingTreasurerId: member.id });
  h = await b.getBoard(tl, boardId);
  assert.match(h.checks.find((c) => c.key === "officer_treasurer")!.text, /the acting treasurer/);
  await rejects(b.updateBoard(tlA, boardId, { actingTreasurerId: "00000000-0000-0000-0000-000000000000" }), /current member/, 400);
});
await check("the board keeps a manager", async () => {
  const me = created.members[0];
  await rejects(b.updateMember(tlA, boardId, me.id, { access: "view" }), /at least one person who can manage/, 400);
});

// The member signs in with an emailed link and gets a board-only MyWildflower account.
let memberUser = "";
await check("requesting a link for an unknown address sends nothing", async () => {
  sent.length = 0;
  assert.deepEqual(await requestLink("nobody@example.org", "https://x.test"), { ok: true });
  assert.equal(sent.length, 0);
});
await check("an invitation emails a single-use link", async () => {
  sent.length = 0;
  await rejects(sendInvite(T(admin, "tl2@other.org"), boardId, member.id, "https://x.test"), /No such board/, 404);
  const r = await sendInvite(tlA, boardId, member.id, "https://x.test");
  assert.equal(r.email, "member@example.org");
  assert.equal(sent.length, 1);
  const token = /token=([A-Za-z0-9_-]+)/.exec(sent[0].text)![1];
  let session: any = null;
  const fake = async (_req: any, identity: any) => {
    // What signIn does, minus the browser session: find or create the app user and record the identity.
    const [u] = await asSystem((q) => q<{ id: string }>("INSERT INTO users (email) VALUES ($1) ON CONFLICT (email) DO UPDATE SET email = EXCLUDED.email RETURNING id", [identity.email]));
    await asSystem((q) => q(`INSERT INTO platform_identities (provider, subject, user_id, email, email_verified) VALUES ('email', $1, $2, $3, true)
      ON CONFLICT (provider, subject) DO UPDATE SET user_id = EXCLUDED.user_id`, [identity.subject, u.id, identity.email]));
    session = { ...identity, userId: u.id };
    return {} as any;
  };
  const out = await useLink({} as any, token, fake);
  assert.equal(out.boardId, boardId);
  assert.ok(Number(session.subject) >= 5000, "a new board-only MyWildflower account");
  const [mw] = await asSystem((q) => q("SELECT person_id, encrypted_password FROM mywildflower.users WHERE id = $1", [Number(session.subject)]));
  assert.deepEqual([mw.person_id, mw.encrypted_password], [null, ""]);
  memberUser = session.userId;
  await rejects(useLink({} as any, token, fake), /used or has expired/, 410);
  const home = await b.getBoard(memberUser, boardId);
  assert.equal(home.board.role, "view");
  assert.equal(home.members.find((m) => m.id === member.id)!.status, "active");
});
const memberA = () => T(memberUser, "member@example.org");
await check("a view member reads but doesn't change; keeps their own onboarding", async () => {
  await rejects(b.createMeeting(memberA(), boardId, { meetsOn: "2027-02-01" }), /read this board, not change it/, 403);
  await rejects(b.addMember(memberA(), boardId, { email: "x@example.org" }), /Only a board manager/, 403);
  await b.updateMe(memberA(), boardId, { onboarding: ["role", "handbook", "bogus"], coiDisclosedOn: "2026-12-01" });
  const m = (await b.getBoard(tl, boardId)).members.find((x) => x.id === member.id)!;
  assert.deepEqual(m.onboarding, ["role", "handbook"]);
  assert.equal(m.coiDisclosedOn, "2026-12-01");
});

await check("plans to attend: members answer for themselves", async () => {
  const next = (await b.listMeetings(tl, boardId)).filter((m) => m.status === "planned").pop()!;
  await b.rsvp(memberA(), boardId, next.id, { answer: "no", note: "Travelling" });
  await b.rsvp(tlA, boardId, next.id, { answer: "yes" });
  const m = await b.getMeeting(tl, boardId, next.id);
  assert.equal(m.meeting.rsvp[member.id].answer, "no");
  await rejects(b.rsvp(T(admin, "tl2@other.org"), boardId, next.id, { answer: "yes" }), /No such board/, 404);
  const att = await b.attendance(memberUser, boardId, { memberId: member.id });
  assert.equal(att.members[0].upcoming.find((r) => r.meetingId === next.id)!.plan, "no");
});

// A meeting from agenda to approved minutes, starting from the board's own agenda template.
await b.updateBoard(tlA, boardId, { agendaTemplate: [{ section: "opening", title: "Check-in", minutes: 5 }, { section: "consent", title: "Consent agenda", minutes: 5 }, { section: "report", title: "TL update", minutes: 20 }, { section: "closing", title: "Closing", minutes: 5 }] });
await rejects(b.updateBoard(tlA, boardId, { agendaTemplate: [{ section: "nope", title: "x" }] }), /Section must be/, 400);
const mt = await b.createMeeting(tlA, boardId, { meetsOn: "2026-12-03", title: "Test meeting", startTime: "18:30" });
await check("a meeting starts with Wildflower's agenda", () => {
  assert.equal(mt.agenda[0].title, "Check-in");
  assert.ok(mt.agenda.some((a) => a.section === "consent"));
  assert.equal(mt.totalMinutes, 35);
});
const decision = await b.saveAgendaItem(tlA, boardId, mt.meeting.id, { section: "decision", title: "Approve the budget" });
await check("new items go before the closing items", async () => {
  const m = await b.getMeeting(tl, boardId, mt.meeting.id);
  const order = m.agenda.map((a) => a.id);
  const closing = m.agenda.findIndex((a) => a.section === "closing");
  assert.ok(order.indexOf(decision.id) < closing);
  assert.ok(m.checks.some((c) => c.key === "notice"));
});
await check("drag to reorder: the agenda takes the new order", async () => {
  const m = await b.getMeeting(tl, boardId, mt.meeting.id);
  const ids = m.agenda.map((a) => a.id).reverse();
  await b.reorderAgenda(tlA, boardId, mt.meeting.id, ids);
  assert.deepEqual((await b.getMeeting(tl, boardId, mt.meeting.id)).agenda.map((a) => a.id), ids);
  await rejects(b.reorderAgenda(tlA, boardId, mt.meeting.id, ids.slice(1)), /agenda changed/, 409);
  await rejects(b.reorderAgenda(memberA(), boardId, mt.meeting.id, ids), /read this board/, 403);
  await b.reorderAgenda(tlA, boardId, mt.meeting.id, ids.reverse());
});
await check("voting members vote on decisions in the app; the counts follow", async () => {
  const r = await b.castVote(memberA(), boardId, "agenda", decision.id, "yes");
  assert.equal(r.vote, "yes");
  let m = await b.getMeeting(memberUser, boardId, mt.meeting.id);
  assert.equal(m.myVotingMemberId, member.id);
  assert.deepEqual(m.votes[decision.id], [{ memberId: member.id, vote: "yes" }]);
  assert.equal(m.agenda.find((a) => a.id === decision.id)!.votesYes, 1);
  await b.castVote(memberA(), boardId, "agenda", decision.id, "no");
  m = await b.getMeeting(memberUser, boardId, mt.meeting.id);
  assert.deepEqual([m.agenda.find((a) => a.id === decision.id)!.votesYes, m.agenda.find((a) => a.id === decision.id)!.votesNo], [0, 1]);
  await b.castVote(memberA(), boardId, "agenda", decision.id, null);
  assert.equal((await b.getMeeting(memberUser, boardId, mt.meeting.id)).votes[decision.id], undefined);
  // The teacher leader isn't a voting member here; a report item takes no vote.
  await rejects(b.castVote(tlA, boardId, "agenda", decision.id, "yes"), /Only voting members/, 400);
  const report = mt.agenda.find((a) => a.section === "report")!;
  await rejects(b.castVote(memberA(), boardId, "agenda", report.id, "yes"), /Only voting members/, 400);
  await rejects(b.castVote(memberA(), boardId, "agenda", decision.id, "maybe"), /Vote must be/, 400);
});
const tlMember = created.members[0].id;
await check("record attendance, the vote, and a draft of the minutes", async () => {
  await b.updateMeeting(tlA, boardId, mt.meeting.id, { status: "held", attendance: { [member.id]: "present", [tlMember]: "present" } });
  await b.saveAgendaItem(tlA, boardId, mt.meeting.id, { id: decision.id, motion: "To approve the 2026-27 budget as presented.", outcome: "approved", votesYes: 1, votesNo: 0, movedBy: "Mo Member", secondedBy: "Mo Member" });
  const d = await b.minutesDraft(tl, boardId, mt.meeting.id);
  assert.match(d.text, /Present: .*Mo Member/);
  assert.match(d.text, /Motion: To approve the 2026-27 budget/);
  assert.match(d.text, /Quorum: present/);
});
await check("minutes can't be approved for a meeting that hasn't been held", async () => {
  const ahead = await b.createMeeting(tlA, boardId, { meetsOn: "2027-05-06", title: "Test not held yet", startTime: "18:30" });
  await b.updateMeeting(tlA, boardId, ahead.meeting.id, { minutes: "Written early", minutesStatus: "draft" });
  await rejects(b.updateMeeting(tlA, boardId, ahead.meeting.id, { minutesStatus: "approved" }, { allowApprove: true }), /Mark the meeting as held/, 400);
  assert.equal((await b.getMeeting(tl, boardId, ahead.meeting.id)).meeting.minutesStatus, "draft");
  await b.updateMeeting(tlA, boardId, ahead.meeting.id, { minutes: "", minutesStatus: "none" });
  await b.deleteMeeting(tlA, boardId, ahead.meeting.id);
});
await check("Claude can't approve minutes; approving locks them", async () => {
  await rejects(b.updateMeeting({ ...tlA, source: "claude" }, boardId, mt.meeting.id, { minutesStatus: "approved" }), /approved by the board/, 403);
  await rejects(b.updateMeeting(tlA, boardId, mt.meeting.id, { minutesStatus: "approved" }, { allowApprove: true }), /Write the minutes/, 400);
  await b.updateMeeting(tlA, boardId, mt.meeting.id, { minutes: "Minutes text", minutesStatus: "draft" });
  const m = await b.updateMeeting(tlA, boardId, mt.meeting.id, { minutesStatus: "approved" }, { allowApprove: true });
  assert.equal(m.meeting.minutesStatus, "approved");
  assert.ok(m.meeting.minutesApprovedOn);
  await rejects(b.updateMeeting(tlA, boardId, mt.meeting.id, { minutes: "changed" }), /approved and locked/, 400);
  await rejects(b.saveAgendaItem(tlA, boardId, mt.meeting.id, { id: decision.id, votesNo: 1 }), /locked/, 400);
  await rejects(b.deleteMeeting(tlA, boardId, mt.meeting.id), /stays in the record/, 400);
});

// The catalog Wisdom shows as cards.
await check("resolution catalog: every sample has a card, old Library posts find theirs", () => {
  const all = b.resolutionCatalog() as { groups: { key: string }[]; templates: { key: string; group: string; cardPath: string; replacesPost?: number; body?: string }[] };
  assert.ok(all.templates.length >= 25);
  assert.equal(new Set(all.templates.map((t) => t.key)).size, all.templates.length);
  for (const t of all.templates) {
    assert.ok(all.groups.some((g) => g.key === t.group), t.key);
    assert.equal(t.cardPath, `/library/resolution/${t.key}`);
    assert.equal(t.body, undefined); // the list leaves the text for the card
  }
  assert.deepEqual(b.resolutionCatalog("4710513").templates.map((t: { key: string }) => t.key), ["advisory_committee"]);
  assert.deepEqual(b.resolutionCatalog("123").templates, []);
  assert.deepEqual(b.resolutionCatalog("x; drop").templates, []);
  const card = b.resolutionCard("elect_director");
  assert.match(card.body, /RESOLVED, that under Section/);
  assert.match(card.certification!, /duly appointed Secretary/);
  assert.ok(card.related.some((r) => r.key === "remove_director"));
  assert.equal(b.resolutionCard("secretary_certificate").certification, null);
  assert.throws(() => b.resolutionCard("nope"), /No such sample/);
});

await check("resolution cards in Wisdom: search finds the right sample, sub-jobs list them", () => {
  assert.equal(searchResolutions("how do I add a new board member")[0]?.href, "/library/resolution/elect_director");
  assert.equal(searchResolutions("who can sign checks")[0]?.href, "/library/resolution/signature_authority");
  assert.equal(searchResolutions("990 approval")[0]?.label, "Board resolution");
  assert.deepEqual(searchResolutions("what is the licensing ratio in Minnesota"), []);
  assert.equal(resolutionsForSubjob("board.resolutions").length, b.resolutionCatalog().templates.length);
  assert.ok(resolutionsForSubjob("team.pay").some((h) => h.href.endsWith("/tl_compensation")));
  assert.deepEqual(resolutionsForSubjob("enroll.comms"), []);
});

await check("a meeting reads as invited only once an invitation has gone out, and unknown attendance isn't an absence", async () => {
  setMailer(async () => { throw new Error("mail is down"); });
  const quiet = await b.createMeeting(tlA, boardId, { meetsOn: "2027-06-03", title: "Test mail down", startTime: "18:30", confirmed: true });
  assert.equal((await b.getMeeting(tl, boardId, quiet.meeting.id)).meeting.invitesSentAt, null);
  assert.match(JSON.stringify(await b.history(tl, boardId)), /did not go out to/);
  setMailer(async (m) => { sent.push(m); });
  assert.ok((await b.sendInvites(tlA, boardId, quiet.meeting.id, "REQUEST")) >= 1);
  assert.ok((await b.getMeeting(tl, boardId, quiet.meeting.id)).meeting.invitesSentAt);
  await b.archiveMeeting(tlA, boardId, quiet.meeting.id, true);
  const rows = (await b.attendance(tl, boardId)).members;
  for (const r of rows) { assert.equal(r.recorded + r.unrecorded, r.held); assert.equal(r.rate, r.recorded ? r.attended / r.recorded : null); }
});

// Resolutions.
await check("resolutions: draft from a template, adopt, numbered and locked", async () => {
  await rejects(b.saveResolution(tlA, boardId, { templateKey: "nope" }), /No such template/, 400);
  const r = await b.saveResolution(tlA, boardId, { templateKey: "open_bank_account" });
  assert.match(r.body, /^WHEREAS[\s\S]*RESOLVED, that/);
  await rejects(b.saveResolution(memberA(), boardId, { templateKey: "approve_budget" }), /read this board/, 403);
  // A template still holding its blanks, a resolution with no vote, and one that lost can't be recorded as adopted.
  await rejects(b.decideResolution(tlA, boardId, r.id, { status: "adopted", adoptedOn: "2026-12-03", votesYes: 3 }), /Fill in the blanks.*\[School name\]/, 400);
  await b.saveResolution(tlA, boardId, { id: r.id, body: "WHEREAS, Test School desires to open a bank account;\n\nRESOLVED, that the treasurer is authorized to open it." });
  await rejects(b.decideResolution(tlA, boardId, r.id, { status: "adopted", adoptedOn: "2026-12-03" }), /Record the vote/, 400);
  await rejects(b.decideResolution(tlA, boardId, r.id, { status: "adopted", adoptedOn: "2026-12-03", votesYes: 1, votesNo: 2 }), /did not carry/, 400);
  await rejects(b.decideResolution(tlA, boardId, r.id, { status: "adopted", adoptedOn: "2999-01-01", votesYes: 3 }), /future/, 400);
  const adopted = await b.decideResolution(tlA, boardId, r.id, { status: "adopted", adoptedOn: "2026-12-03", votesYes: 3 });
  assert.equal(adopted.number, "2026-01");
  await rejects(b.saveResolution(tlA, boardId, { id: r.id, body: "RESOLVED, something else" }), /adopted and is locked/, 400);
  await rejects(b.deleteResolution(tlA, boardId, r.id), /Only a draft/, 400);
  const second = await b.saveResolution(tlA, boardId, { title: "Second", body: "RESOLVED, that two." });
  // Written consent: a voting member votes on the draft from their own page; adopted, it is locked to votes too.
  await b.castVote(memberA(), boardId, "resolution", second.id, "yes");
  assert.deepEqual((await b.listResolutions(tl, boardId)).find((x) => x.id === second.id)!.votes, [{ memberId: member.id, vote: "yes" }]);
  assert.equal((await b.decideResolution(tlA, boardId, second.id, { status: "adopted", adoptedOn: "2026-12-10" })).number, "2026-02");
  await rejects(b.castVote(memberA(), boardId, "resolution", second.id, "no"), /still a draft/, 400);
});

// Cross-board safety: an item can't be attached to another board's meeting.
await check("another board's meeting can't be borrowed", async () => {
  const other = await b.createBoard(tlA, { name: "Test board Birch", fgSchoolId: randomUUID() });
  const om = await b.createMeeting(tlA, other.board.id, { meetsOn: "2027-03-01", defaultAgenda: false });
  await rejects(b.saveAction(tlA, boardId, { title: "x", meetingId: om.meeting.id }), /another board/, 400);
  await rejects(b.saveAgendaItem(tlA, boardId, om.meeting.id, { title: "x" }), /No such meeting/, 404);
});

// A drafted resolution is put on a meeting from the Resolutions page or the meeting page; its agenda item follows it.
await check("resolutions: put a draft on a meeting, move it, take it off", async () => {
  const m1 = await b.createMeeting(tlA, boardId, { meetsOn: "2027-04-15", defaultAgenda: true });
  const m2 = await b.createMeeting(tlA, boardId, { meetsOn: "2027-05-20", defaultAgenda: false });
  const items = async (mid: string) => (await b.getMeeting(tl, boardId, mid)).agenda.filter((x) => x.resolutionId);
  const r = await b.saveResolution(tlA, boardId, { title: "Move me", body: "RESOLVED, that we move." });
  assert.equal(r.meetingId, null);
  const on1 = await b.saveResolution(tlA, boardId, { id: r.id, meetingId: m1.meeting.id });
  assert.equal(on1.meetingId, m1.meeting.id);
  const [i1] = await items(m1.meeting.id);
  assert.equal(i1.section, "decision");
  assert.match(i1.motion, /Move me/);
  // Before the closing items of the default agenda.
  const agenda1 = (await b.getMeeting(tl, boardId, m1.meeting.id)).agenda;
  assert.ok(agenda1.findIndex((x) => x.id === i1.id) < agenda1.findIndex((x) => x.section === "closing"));
  assert.deepEqual((await b.getMeeting(tl, boardId, m1.meeting.id)).resolutions.map((x) => x.id), [r.id]);
  // Moving: off the first meeting's agenda, onto the second's; a new title follows.
  await b.saveResolution(tlA, boardId, { id: r.id, meetingId: m2.meeting.id, title: "Moved" });
  assert.equal((await items(m1.meeting.id)).length, 0);
  const [i2] = await items(m2.meeting.id);
  assert.match(i2.title, /Moved/);
  // Taking the agenda item off takes the resolution off the meeting.
  await b.deleteAgendaItem(tlA, boardId, m2.meeting.id, i2.id);
  assert.equal((await b.listResolutions(tl, boardId)).find((x) => x.id === r.id)!.meetingId, null);
  // Not on an archived meeting, nor another board's.
  await b.archiveMeeting(tlA, boardId, m1.meeting.id, true);
  await rejects(b.saveResolution(tlA, boardId, { id: r.id, meetingId: m1.meeting.id }), /No such meeting/, 404);
  const other = await b.createBoard(tlA, { name: "Test board Aspen", fgSchoolId: randomUUID() });
  const om = await b.createMeeting(tlA, other.board.id, { meetsOn: "2027-03-01", defaultAgenda: false });
  await rejects(b.saveResolution(tlA, boardId, { title: "x", body: "RESOLVED, x.", meetingId: om.meeting.id }), /No such meeting/, 404);
  // Deleting a draft takes its agenda item with it.
  await b.saveResolution(tlA, boardId, { id: r.id, meetingId: m2.meeting.id });
  await b.deleteResolution(tlA, boardId, r.id);
  assert.equal((await items(m2.meeting.id)).length, 0);
});

// A board is part of its school (Dec 16 2026): its id is the school's Field Guide id, one per school, and it stays there.
await check("a board is its school's: the school's id, one per school, can't move", async () => {
  const school = randomUUID();
  const made = await b.createBoard(tlA, { name: "Test board Elm", fgSchoolId: school });
  assert.equal(made.board.id, school);
  await rejects(b.createBoard(tlA, { name: "Test board Elm again", fgSchoolId: school }), /already has its board/, 409);
  await rejects(b.createBoard(tlA, { name: "Test board no school" }), /Choose your school/, 400);
  await rejects(b.updateBoard(tlA, school, { fgSchoolId: randomUUID() }), /can't move/, 400);
  // An old link (from before boards took their school's id) finds the board.
  const old = randomUUID();
  await asSystem((q) => q("UPDATE board_boards SET legacy_id = $1 WHERE id = $2", [old, school]));
  assert.deepEqual(await b.boardMovedTo(tl, old), { id: school });
  await rejects(b.boardMovedTo(tl, randomUUID()), /No such board/, 404);
});

await check("documents: links only, policies with review dates", async () => {
  await rejects(b.saveDocument(tlA, boardId, { title: "Bylaws", url: "http://x.org" }), /https/, 400);
  await b.saveDocument(tlA, boardId, { kind: "bylaws", title: "Bylaws", url: "https://drive.google.com/x" });
  await b.saveDocument(tlA, boardId, { title: "COI policy", url: "https://drive.google.com/y", policyKey: "coi", adoptedOn: "2020-01-01" });
  const d = await b.listDocuments(tl, boardId);
  assert.ok(!d.missing.includes("Bylaws"));
  const coi = d.policies.find((p) => p.key === "coi")!;
  assert.equal(coi.reviewOn, "2021-12-31");
  assert.equal(coi.overdue, true);
});

await check("attendance: per member, for the board evaluation", async () => {
  // Their record starts with their term: a meeting before it doesn't count.
  assert.equal((await b.attendance(tl, boardId, { memberId: member.id })).members[0].held, 0);
  await b.updateMember(tlA, boardId, member.id, { termStart: "2026-09-01" });
  const a = await b.attendance(tl, boardId, { from: "2026-07-01", to: "2027-06-30" });
  const mo = a.members.find((r) => r.member.id === member.id)!;
  assert.deepEqual([mo.held, mo.attended, mo.rate], [1, 1, 1]);
});
await check("public page: off until turned on, never emails", async () => {
  await rejects(b.publicPage("acorn-board"), /No such board page/, 404);
  await rejects(b.updateBoard(tlA, boardId, { publicPage: true }), /Choose an address/, 400);
  await b.updateBoard(tlA, boardId, { publicSlug: "Acorn Board!", publicPage: true });
  let pg = await b.publicPage("acorn-board");
  assert.ok(pg.members.some((m) => m.name === "Mo Member"));
  assert.ok(!JSON.stringify(pg).includes("@"));
  assert.equal(pg.minutes, null);
  await b.updateBoard(tlA, boardId, { publicMinutes: true, publicCalendar: true });
  pg = await b.publicPage("acorn-board");
  assert.ok(pg.minutes!.some((m) => m.minutes === "Minutes text"));
  assert.ok(Array.isArray(pg.meetings));
});
await check("history records who did what", async () => {
  const h = await b.history(tl, boardId);
  assert.ok(h.some((e: any) => /approved the minutes/.test(e.action)));
  assert.ok(h.some((e: any) => /emailed an invitation/.test(e.action)));
});
await check("removing a member who served keeps them as former, and ends access", async () => {
  const r = await b.removeMember(tlA, boardId, member.id);
  assert.equal(r.kept, true);
  await rejects(b.getBoard(memberUser, boardId), /No such board/, 404);
});

console.log(`\n${n} checks passed`);
process.exit(0);

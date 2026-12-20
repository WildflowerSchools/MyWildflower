// The board and Field Guide: starting a board from a Field Guide school, and sending the board's changes back.
// Field Guide is a stand-in here (setFieldGuideFetch); nothing leaves the machine. Run after board.test.ts, the same
// way: DATABASE_URL=... npx tsx server/platform/tests/board-fieldguide.test.ts

import assert from "node:assert/strict";
import { asSystem, migratePlatform } from "../db";
import { setMailer, type Mail } from "../mail";
import { setFieldGuideFetch } from "../fieldguide";
import * as b from "../board/service";
import { boardFromSchool, sendPending, splitName, retryFailed } from "../board/fieldguide";
import { confirmLink, sendInvite, useLink } from "../board/signin";

let n = 0; const check = (name: string, fn: () => void | Promise<void>) => Promise.resolve(fn()).then(() => { n++; console.log("ok", name); });

process.env.FIELD_GUIDE_API_URL = "https://field-guide.test";
process.env.WFTLS_MYWILDFLOWER_API_TOKEN = "test-token";

// ---------- a stand-in Field Guide ----------
const S = "11111111-1111-4111-8111-111111111111";
const P = (k: number) => `22222222-2222-4222-8222-00000000000${k}`;
const SV3 = "33333333-3333-4333-8333-000000000003";
const calls: { method: string; path: string; body: any; actingFor: string | null; auth: string | null }[] = [];
let failDocs = 0;
let nextService = 10;
const detail = {
  school: { id: S, name: "Acorn Montessori", shortName: "Acorn", status: "open", stage: "year_2", state: "MA", openedOn: "2024-08-26", governanceModel: null,
    legalEntity: { id: P(9), name: "Acorn Montessori Inc", fiscalYearEndMonth: 6 } },
  teacherLeaders: [
    { personId: P(1), name: "Tess Leader", firstName: "Tess", lastName: "Leader", email: "tl1@school.org", startedOn: "2023-01-01", founder: true },
    { personId: P(2), name: "Tia Second", firstName: "Tia", lastName: "Second", email: "Tia.Second@example.org", startedOn: "2024-01-01", founder: false },
  ],
  board: [
    { id: SV3, personId: P(3), name: "Carla Chair", firstName: "Carla", lastName: "Chair", email: "carla@example.org", role: "Chair", termStart: "2025-07-01", termEnd: "2027-06-30", serviceEnd: null, current: true },
    { id: P(8), personId: P(4), name: "Nora Noemail", firstName: "Nora", lastName: "Noemail", email: null, role: null, termStart: null, termEnd: null, serviceEnd: null, current: true },
    { id: P(7), personId: P(5), name: "Fern Former", firstName: "Fern", lastName: "Former", email: "fern@example.org", role: "Member", termStart: "2020-01-01", termEnd: "2022-01-01", serviceEnd: "2022-01-01", current: false },
  ],
  documents: [],
};
setFieldGuideFetch((async (url: string, init: any) => {
  const u = new URL(url);
  const path = u.pathname.replace("/api/integrations/mywildflower/v1", "") + u.search;
  const body = init?.body ? JSON.parse(init.body) : null;
  calls.push({ method: init.method, path, body, actingFor: init.headers["x-acting-for"] ?? null, auth: init.headers.authorization ?? null });
  const json = (status: number, x: unknown) => new Response(JSON.stringify(x), { status, headers: { "content-type": "application/json" } });
  if (init.method === "GET" && path.startsWith("/schools?q=")) return json(200, { schools: [detail.school] });
  if (init.method === "GET" && path === `/schools/${S}`) return json(200, detail);
  if (init.method === "POST" && path === `/schools/${S}/board-service`) return json(200, { id: `44444444-4444-4444-8444-0000000000${nextService++}`, personId: body.personId ?? P(6), current: true });
  if (init.method === "PATCH" && path.startsWith("/board-service/")) return json(200, { id: path.split("/")[2] });
  if (init.method === "POST" && /^\/people\/[^/]+\/email-confirmed$/.test(path)) return json(200, { confirmed: true, action: "reactivated" });
  if (init.method === "PATCH" && path.startsWith("/people/")) return json(200, { id: path.split("/")[2], nameCorrection: { status: "sent_for_review" } });
  if (init.method === "POST" && path === `/schools/${S}/governance-docs`) {
    if (failDocs > 0) { failDocs--; return json(503, { error: "Field Guide is restarting", code: "unavailable" }); }
    return json(200, { id: P(0), created: true });
  }
  return json(404, { error: "no such route", code: "not_found" });
}) as any);
const sentFor = (method: string, prefix: string) => calls.filter((c) => c.method === method && c.path.startsWith(prefix));

// ---------- pure parts ----------
await check("names split into first and last", () => {
  assert.deepEqual(splitName("Ana María López"), { firstName: "Ana María", lastName: "López" });
  assert.deepEqual(splitName("Cher"), { firstName: "Cher", lastName: "" });
});
await check("Field Guide's school becomes the board's settings", () => {
  assert.deepEqual(boardFromSchool(detail as any), { name: "Acorn Montessori", schoolName: "Acorn Montessori", state: "MA", stage: "open", firstSchoolYear: 2024, fiscalYearStartMonth: 7 });
});

// ---------- database ----------
await migratePlatform();
const mail: Mail[] = [];
setMailer(async (m) => { mail.push(m); });
const U = await asSystem((q) => q<{ id: string; email: string }>("SELECT id, email FROM users"));
const tl = U.find((u) => u.email === "tl1@school.org")!.id;
const tlA: b.Actor = { userId: tl, email: "tl1@school.org", name: "Tess Leader", source: "web" };
await asSystem(async (q) => {
  await q("DELETE FROM board_boards WHERE name LIKE 'Test FG board%' OR fg_school_id = $1", [S]);
  await q("INSERT INTO feature_flag_members (flag_key, mw_user_id) VALUES ('board', 901) ON CONFLICT DO NOTHING");
});
const due = () => asSystem((q) => q("UPDATE board_fg_outbox SET next_attempt_at = now() WHERE status = 'pending'"));

const created = await b.createBoard(tlA, { name: "Test FG board Acorn", schoolName: "Acorn Montessori", fgSchoolId: S, stage: "open", state: "MA" });
const boardId = created.board.id;
const byEmail = (home: Awaited<ReturnType<typeof b.getBoard>>, e: string) => home.members.find((m) => m.email === e);
await check("starting from Field Guide adds its teacher leaders and current board, and emails nobody", () => {
  assert.equal(created.board.fgSchoolId, S);
  assert.equal(created.members.length, 3);
  assert.ok(byEmail(created, "tl1@school.org")!.inFieldGuide, "the starter is linked to their Field Guide person");
  const tia = byEmail(created, "tia.second@example.org")!;
  assert.equal(tia.kind, "teacher_leader"); assert.equal(tia.access, "manage"); assert.equal(tia.voting, false); assert.equal(tia.status, "invited");
  const carla = byEmail(created, "carla@example.org")!;
  assert.equal(carla.kind, "director"); assert.equal(carla.officer, "chair"); assert.equal(carla.termEnd, "2027-06-30"); assert.equal(carla.access, "edit");
  assert.ok(!created.members.some((m) => m.name === "Fern Former" || m.name === "Nora Noemail"));
  assert.equal(mail.length, 0);
  assert.equal(created.fieldGuide.waiting, 0, "what came from Field Guide isn't sent back");
  assert.ok(calls.every((c) => c.auth === "Bearer test-token"));
});
await check("updating from Field Guide again adds no one twice, and names who has no email", async () => {
  const r = await (await import("../board/fieldguide")).importFromFieldGuide(tlA, boardId);
  assert.deepEqual(r.added, []);
  assert.deepEqual(r.noEmail, ["Nora Noemail"]);
});

const dee = await b.addMember(tlA, boardId, { email: "dee@example.org", name: "Dee Director" });
await check("a new director goes to Field Guide as board service, with who added them", async () => {
  await sendPending();
  const post = sentFor("POST", `/schools/${S}/board-service`).at(-1)!;
  assert.deepEqual(post.body.person, { firstName: "Dee", lastName: "Director", email: "dee@example.org" });
  assert.equal(post.body.role, "Member");
  assert.ok(post.body.termEnd, "a term");
  assert.equal(post.actingFor, "tl1@school.org");
  assert.ok(byEmail(await b.getBoard(tl, boardId), "dee@example.org")!.inFieldGuide);
});
await check("a new director is asked to confirm their email; confirming tells Field Guide", async () => {
  const letter = mail.find((m) => m.to === "dee@example.org" && /confirm your email/i.test(m.subject))!;
  assert.ok(letter, "a confirmation email");
  const token = decodeURIComponent(letter.text.match(/confirm-email\?token=([^\s]+)/)![1]);
  await assert.rejects(useLink({} as any, token, async () => {}), /used or has expired/, "a confirmation link doesn't sign anyone in");
  assert.deepEqual(await confirmLink(token), { confirmed: true });
  await assert.rejects(confirmLink(token), /used or has expired/);
  await sendPending();
  const post = sentFor("POST", `/people/${P(6)}/email-confirmed`).at(-1)!;
  assert.equal(post.body.email, "dee@example.org");
  assert.ok(post.body.confirmedAt);
  assert.equal(post.actingFor, "dee@example.org");
  assert.ok(byEmail(await b.getBoard(tl, boardId), "dee@example.org")!.emailConfirmed);
});
await check("following an invitation confirms the address too", async () => {
  const carla = byEmail(created, "carla@example.org")!;
  const before = mail.length;
  await sendInvite(tlA, boardId, carla.id, "https://mw.test");
  const token = decodeURIComponent(mail.slice(before).find((m) => m.to === "carla@example.org")!.text.match(/sign-in\?token=([^\s]+)/)![1]);
  await useLink({} as any, token, async () => {});
  await sendPending();
  assert.equal(sentFor("POST", `/people/${P(3)}/email-confirmed`).at(-1)!.body.email, "carla@example.org");
});
await check("an officer change updates the existing board service", async () => {
  const carla = byEmail(created, "carla@example.org")!;
  await b.updateMember(tlA, boardId, carla.id, { officer: "treasurer" });
  await sendPending();
  const patch = sentFor("PATCH", `/board-service/${SV3}`).at(-1)!;
  assert.equal(patch.body.role, "Treasurer");
  assert.equal(patch.body.serviceEnd, undefined);
});
await check("a name correction goes to the person in Field Guide", async () => {
  const carla = byEmail(created, "carla@example.org")!;
  await b.updateMember(tlA, boardId, carla.id, { name: "Carla Chair-Smith" });
  await sendPending();
  assert.deepEqual(sentFor("PATCH", `/people/${P(3)}`).at(-1)!.body, { firstName: "Carla", lastName: "Chair-Smith" });
});
await check("leaving the board ends the service in Field Guide", async () => {
  await b.removeMember(tlA, boardId, dee.id);
  await sendPending();
  const patch = sentFor("PATCH", "/board-service/44444444").at(-1)!;
  assert.equal(patch.body.serviceEnd, b.today());
});
await check("a prospect and an advisor stay out of Field Guide", async () => {
  const before = calls.length;
  await b.addMember(tlA, boardId, { email: "pat@example.org", name: "Pat Prospect", status: "prospect" });
  await b.addMember(tlA, boardId, { email: "ava@example.org", name: "Ava Advisor", kind: "advisor" });
  await sendPending();
  assert.equal(calls.length, before);
});
await check("bylaws go to Field Guide; when it can't be reached the change waits and is sent later", async () => {
  failDocs = 1;
  await b.saveDocument(tlA, boardId, { kind: "bylaws", title: "Bylaws 2026", url: "https://drive.google.com/file/d/bylaws", adoptedOn: "2026-10-01" });
  await sendPending();
  let home = await b.getBoard(tl, boardId);
  assert.equal(home.fieldGuide.waiting, 1);
  await due();
  await sendPending();
  home = await b.getBoard(tl, boardId);
  assert.equal(home.fieldGuide.waiting, 0);
  const doc = sentFor("POST", `/schools/${S}/governance-docs`).at(-1)!.body;
  assert.deepEqual([doc.type, doc.date, doc.link], ["Bylaws", "2026-10-01", "https://drive.google.com/file/d/bylaws"]);
  const before = sentFor("POST", `/schools/${S}/governance-docs`).length;
  await b.saveDocument(tlA, boardId, { kind: "budget", title: "Budget", url: "https://drive.google.com/file/d/budget" });
  await sendPending();
  assert.equal(sentFor("POST", `/schools/${S}/governance-docs`).length, before, "Field Guide doesn't keep budgets");
});
await check("only adoption files the exact policy once with the linked school", async () => {
  const policyUrl = "https://example.org/policies/retention-v2.pdf";
  const draft = { templateKey: "adopt_policy", policyKey: "retention", policyUrl };
  const docs = () => sentFor("POST", `/schools/${S}/governance-docs`).filter(c => c.body.link === policyUrl);
  const local = async () => (await b.listDocuments(tl, boardId)).documents.filter(d => d.url === policyUrl);
  await assert.rejects(b.saveResolution(tlA, boardId, { ...draft, policyUrl: "http://example.org" }), /HTTPS/);
  const failed = await b.saveResolution(tlA, boardId, draft);
  await b.decideResolution(tlA, boardId, failed.id, { status: "failed", votesNo: 2 });
  const r = await b.saveResolution(tlA, boardId, draft);
  assert.equal(r.effect, "policy");
  assert.equal(r.policyUrl, policyUrl);
  await assert.rejects(b.saveResolution(tlA, boardId, { id: r.id, body: "Replace policy" }), /locked/);
  await sendPending();
  assert.equal(docs().length, 0);
  assert.equal((await local()).length, 0);
  const vote = { status: "adopted", votesYes: 2, adoptedOn: "2026-11-20" };
  await b.decideResolution(tlA, boardId, r.id, vote);
  await b.decideResolution(tlA, boardId, r.id, vote);
  await sendPending();
  assert.equal((await local()).length, 1);
  assert.equal(docs().length, 1);
  assert.equal(docs()[0].body.type, "Document Retention policy");
  assert.equal(docs()[0].body.date, vote.adoptedOn);
  const text = await b.saveResolution(tlA, boardId, { title: r.title, body: r.body, policyUrl });
  assert.equal(text.effect, null);
});
await check("an adopted resolution is recorded in Field Guide", async () => {
  const r = await b.saveResolution(tlA, boardId, { title: "Open a bank account", body: "Resolved, that the school opens an account." });
  await b.decideResolution(tlA, boardId, r.id, { status: "adopted", votesYes: 2, adoptedOn: "2026-11-20" });
  await sendPending();
  const doc = sentFor("POST", `/schools/${S}/governance-docs`).at(-1)!.body;
  assert.equal(doc.type, "Board resolution"); assert.equal(doc.date, "2026-11-20"); assert.match(doc.link, /resolutions/);
});
await check("what Field Guide can't take is shown, and can be tried again once fixed", async () => {
  const m = await b.addMember(tlA, boardId, { email: "noname@example.org" });
  await sendPending();
  let home = await b.getBoard(tl, boardId);
  assert.equal(home.fieldGuide.failed.length, 1);
  assert.match(home.fieldGuide.failed[0].error!, /Add this person's name/);
  await b.updateMember(tlA, boardId, m.id, { name: "Nell Named" });
  await retryFailed(tlA, boardId);
  await sendPending(); await due(); await sendPending();
  home = await b.getBoard(tl, boardId);
  assert.equal(home.fieldGuide.failed.length, 0);
  assert.equal(home.fieldGuide.waiting, 0);
  assert.deepEqual(sentFor("POST", `/schools/${S}/board-service`).at(-1)!.body.person, { firstName: "Nell", lastName: "Named", email: "noname@example.org" });
});
await check("with Field Guide connected, a board needs a school from Field Guide", async () => {
  await assert.rejects(b.createBoard(tlA, { name: "Test FG board Typed" }), /Choose your school from Field Guide/);
});
await check("a board has its school's Field Guide id, so there is nothing to link", async () => {
  assert.equal(boardId, S);
  assert.equal((await b.getBoard(tl, boardId)).fieldGuide.schoolId, S);
});

await check("a linked board's school settings come from Field Guide, not a copy", async () => {
  const { forgetSchoolSettings } = await import("../board/fieldguide");
  forgetSchoolSettings();
  await asSystem((q) => q("UPDATE board_boards SET school_name = 'Typed name', first_school_year = 2030, fiscal_year_start_month = 1 WHERE id = $1", [boardId]));
  const home = await b.getBoard(tl, boardId);
  assert.equal(home.board.schoolName, "Acorn Montessori");
  assert.equal(home.board.firstSchoolYear, 2024);
  assert.equal(home.board.fiscalYearStartMonth, 7);
  assert.deepEqual([...home.board.fromFieldGuide].sort(), ["firstSchoolYear", "fiscalYearStartMonth", "schoolName", "stage", "state"]);
  await assert.rejects(b.updateBoard(tlA, boardId, { state: "NY" }), /state comes from Field Guide/);
  // the same value again (a form sending every field) is fine, and the board's own settings still save
  await b.updateBoard(tlA, boardId, { state: "MA", noticeDays: 9 });
  assert.equal((await b.getBoard(tl, boardId)).board.noticeDays, 9);
  // when Field Guide changes, the board follows
  detail.school.state = "NH"; forgetSchoolSettings();
  assert.equal((await b.getBoard(tl, boardId)).board.state, "NH");
  detail.school.state = "MA"; forgetSchoolSettings();
});

console.log(`\n${n} checks passed`);
process.exit(0);

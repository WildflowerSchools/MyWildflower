// Proposing a board's meetings from a plain description, and accepting the list: nothing is saved before accepting,
// weekday dates are worked out here and not by the model, and the year's decisions follow the meetings the board has.
// The model is a stand-in. Runs after board.test.ts, the same way (see README.md).
// Run: DATABASE_URL=... npx tsx server/platform/tests/board-schedule.test.ts

import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { asSystem, migratePlatform } from "../db";
import * as b from "../board/service";
import { dateOf, proposeMeetings, type ModelMeeting } from "../board/schedule";
import { AiError, setModelCaller } from "../facilities/ai";
import { addDays } from "@shared/board/calendar";

let n = 0; const check = async (name: string, fn: () => void | Promise<void>) => { await fn(); n++; console.log("ok", name); };
const rejects = async (p: Promise<unknown>, re: RegExp, status?: number) => { try { await p; } catch (e: any) { assert.match(e.message, re); if (status) assert.equal(e.status, status); return; } assert.fail("expected rejection " + re); };
let answer: () => { meetings: ModelMeeting[]; note: string } = () => ({ meetings: [], note: "" }), asked = "", calls = 0;
setModelCaller((async (c: { user: string }) => { calls++; asked = c.user; return answer(); }) as any);

await migratePlatform();
const who = async (email: string) => (await asSystem((q) => q<{ id: string }>("SELECT id FROM users WHERE email = $1", [email])))[0].id;
const tl: b.Actor = { userId: await who("tl1@school.org"), email: "tl1@school.org", source: "web" };
const other: b.Actor = { userId: await who("tl2@other.org"), email: "tl2@other.org", source: "web" };
const viewer: b.Actor = { userId: await who("staff.member@wildflowerschools.org"), email: "staff.member@wildflowerschools.org", source: "web" };
await asSystem((q) => q("INSERT INTO feature_flag_members (flag_key, mw_user_id) VALUES ('board', 901) ON CONFLICT DO NOTHING"));
await asSystem((q) => q("DELETE FROM board_boards WHERE name LIKE 'Test board Schedule%'"));
const make = async (name: string) => (await b.createBoard(tl, { name: `Test board Schedule ${name}`, state: "ma", stage: "open", firstSchoolYear: 2020, fgSchoolId: randomUUID() })).board;
const meetings = async (id: string) => (await b.listMeetings(tl.userId, id)).filter((m) => !m.archivedAt).sort((x, y) => x.meetsOn.localeCompare(y.meetsOn));
const m = (v: Partial<ModelMeeting>): ModelMeeting => ({ title: "Board meeting", year: 2027, month: 1, day: null, weekday: null, week: null, startTime: null, ...v });

await check("the date of a weekday is worked out here", () => {
  assert.equal(dateOf(m({ weekday: "Tuesday", week: 2, month: 2 })), "2027-02-09");
  assert.equal(dateOf(m({ weekday: "Friday", week: 1 })), "2027-01-01");
  assert.equal(dateOf(m({ weekday: "Sunday", week: 5 })), "2027-01-31");
  assert.equal(dateOf(m({ weekday: "Monday", week: -1, month: 5 })), "2027-05-31");
  assert.equal(dateOf(m({ weekday: "Tuesday", week: 5, month: 2 })), null);
  assert.equal(dateOf(m({ day: 30, month: 2 })), null);
  assert.equal(dateOf(m({ month: 13 })), null);
  assert.equal(dateOf(m({ day: 14 })), "2027-01-14");
  assert.equal(dateOf(m({})), "2027-01-21", "a month alone falls on the usual third Thursday");
});

const board = await make("Oak"), t = b.today(), year = Number(t.slice(0, 4)) + 1;
await check("a description becomes a list, and nothing is saved", async () => {
  answer = () => ({ note: "I assumed 90 minutes.", meetings: [
    m({ year, month: 3, weekday: "Tuesday", week: 2, startTime: "18:30" }), m({ year, month: 2, weekday: "Tuesday", week: 2, startTime: "18:30" }),
    m({ year, month: 2, weekday: "Tuesday", week: 2, startTime: "18:30" }), m({ year: year - 2, month: 2, day: 1 }), m({ year: year + 9, month: 2, day: 1 }), m({ year, month: 2, day: 31 }),
    m({ year, month: 4, day: 6, startTime: "25:99", title: "" }),
  ] });
  const r = await proposeMeetings(tl, board.id, { description: "Second Tuesdays at 6:30" });
  assert.deepEqual(r.meetings.map((x) => [x.meetsOn.slice(0, 7), x.startTime, x.title]), [[`${year}-02`, "18:30", "Board meeting"], [`${year}-03`, "18:30", "Board meeting"], [`${year}-04`, null, "Board meeting"]]);
  assert.equal(new Date(`${r.meetings[0].meetsOn}T00:00:00Z`).getUTCDay(), 2);
  assert.equal(r.note, "I assumed 90 minutes.");
  assert.match(asked, /Second Tuesdays at 6:30/);
  assert.equal((await meetings(board.id)).length, 0);
});
await check("no meetings in the answer says what to write", async () => {
  answer = () => ({ meetings: [], note: "" });
  assert.match((await proposeMeetings(tl, board.id, { description: "hello" })).note, /Say how often/);
});
await check("a failed or missing model gives a plain message; the usual calendar still works", async () => {
  answer = () => { throw new AiError("x", 503); };
  await rejects(proposeMeetings(tl, board.id, { description: "monthly" }), /isn't set up here yet/, 503);
  answer = () => { throw new AiError("x"); };
  await rejects(proposeMeetings(tl, board.id, { description: "monthly" }), /try again in a minute/, 502);
  const before = calls;
  assert.ok((await proposeMeetings(tl, board.id, {})).meetings.length >= 4);
  assert.equal(calls, before, "a blank description never reaches the model");
});
await check("someone outside the board, or who can only read it, can't propose or accept", async () => {
  await b.updateBoard(tl, board.id, { shareWithWildflower: false }); // shared with Wildflower staff unless turned off
  const before = calls, one = { meetings: [{ meetsOn: addDays(t, 30) }] };
  await rejects(proposeMeetings(other, board.id, { description: "monthly" }), /No such board/, 404);
  await rejects(b.acceptMeetings(other, board.id, one), /No such board/, 404);
  await b.updateBoard(tl, board.id, { shareWithWildflower: true });
  await rejects(proposeMeetings(viewer, board.id, { description: "monthly" }), /Only people who can edit/, 403);
  await rejects(b.acceptMeetings(viewer, board.id, one), /./, 403);
  assert.equal(calls, before);
});
await check("a bad list is refused whole", async () => {
  for (const bad of [undefined, [], [{ title: "No date" }], [{ meetsOn: addDays(t, -1) }], [{ meetsOn: addDays(t, 9) }, { meetsOn: addDays(t, 10), startTime: "late" }], Array(41).fill({ meetsOn: addDays(t, 9) })])
    await rejects(b.acceptMeetings(tl, board.id, { meetings: bad }), /./, 400);
  assert.equal((await meetings(board.id)).length, 0);
});

const usual = (await proposeMeetings(tl, board.id, {})).meetings, next = b.schoolYearOf(t, board.fiscalYearStartMonth) + 1;
const nextYear = usual.filter((x) => b.schoolYearOf(x.meetsOn, board.fiscalYearStartMonth) === next);
await check("accepting adds the edited list, unconfirmed, with agendas and the year's decisions at the nearest meeting", async () => {
  // The board moves each meeting twelve days, renames them, and drops the second.
  const list = nextYear.filter((_, i) => i !== 1).map((x) => ({ title: "Our meeting", meetsOn: addDays(x.meetsOn, 12), startTime: "18:30" }));
  assert.deepEqual(await b.acceptMeetings(tl, board.id, { meetings: list }), { added: 3, skipped: 0 });
  const got = await meetings(board.id);
  assert.deepEqual(got.map((x) => [x.meetsOn, x.startTime, x.confirmed, x.planKey]), list.map((x, i) => [x.meetsOn, "18:30", false, ["q1", "q3", "q4"][i]]));
  const y = await b.getYear(tl.userId, board.id, next);
  for (const x of got) {
    const due = y.items.filter((i) => i.meetingId === x.id);
    assert.ok(due.length && due.every((i) => i.dueOn === x.meetsOn), `${x.planKey} has its decisions, due that day`);
    const { agenda } = await b.getMeeting(tl.userId, board.id, x.id);
    assert.ok(agenda.some((i: any) => i.title === due[0].title), "and they are on its agenda");
  }
  assert.ok(y.items.filter((i) => i.kind !== "task" && !i.meetingId).length, "what the dropped meeting would have decided stays on the year");
  const f990 = y.items.find((i) => i.title === "Approve the Form 990")!;
  assert.equal(f990.meetingId, got[0].id); assert.ok(f990.dueOn <= `${next}-11-08`);
});
await check("accepting twice adds nothing", async () => {
  const same = (await meetings(board.id)).map((x) => ({ title: x.title, meetsOn: x.meetsOn, startTime: x.startTime }));
  assert.deepEqual(await b.acceptMeetings(tl, board.id, { meetings: same }), { added: 0, skipped: 3 });
});
await check("after archiving every meeting, a new list can be proposed and takes over what was due", async () => {
  const items = (await b.getYear(tl.userId, board.id, next)).items.length;
  for (const x of await meetings(board.id)) await b.archiveMeeting(tl, board.id, x.id, true);
  const again = (await proposeMeetings(tl, board.id, {})).meetings;
  assert.deepEqual(again, usual);
  await b.acceptMeetings(tl, board.id, { meetings: again });
  const y = await b.getYear(tl.userId, board.id, next), live = new Set((await meetings(board.id)).map((x) => x.id));
  assert.equal(y.items.length, items, "nothing is listed twice");
  for (const i of y.items.filter((i) => i.kind !== "task")) assert.ok(i.meetingId && live.has(i.meetingId), `${i.title} is at a meeting that is still on`);
});

console.log(`\n${n} checks passed`);
process.exit(0);

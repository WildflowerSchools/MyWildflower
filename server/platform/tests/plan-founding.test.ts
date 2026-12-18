// The founding five-year plan: the years worked out from the Budget Planning Exercises' answers, and the Google Sheet
// made from them (Google is replaced by a stub; nothing leaves the machine).
// Run support.test.ts, calendar.test.ts and menu.test.ts first for the school and teacher-leader fixtures.
// Run: DATABASE_URL=... npx tsx server/platform/tests/plan-founding.test.ts

import assert from "node:assert/strict";
import { generateKeyPairSync } from "node:crypto";
import { asSystem, asUser, migratePlatform } from "../db";

const { privateKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
process.env.GOOGLE_SERVICE_ACCOUNT_JSON = JSON.stringify({ client_email: "sa@test.iam", private_key: privateKey.export({ type: "pkcs8", format: "pem" }) });
delete process.env.GOOGLE_IMPERSONATE_EMAIL;
delete process.env.SCHOOL_DOCS_FOLDER_ID;
delete process.env.FIELD_GUIDE_API_URL;

const calls: { method: string; url: string; body: any }[] = [];
const tabs: { sheetId: number; title: string }[] = [];
let gone = false;
globalThis.fetch = (async (input: any, init: any = {}) => {
  const url = String(input);
  const method = (init.method ?? "GET").toUpperCase();
  const body = init.body && typeof init.body === "string" ? JSON.parse(init.body) : null;
  calls.push({ method, url, body });
  const json = (o: unknown, status = 200) => new Response(JSON.stringify(o), { status, headers: { "content-type": "application/json" } });
  if (url.startsWith("https://oauth2.googleapis.com/token")) return json({ access_token: "tok", expires_in: 3600 });
  if (url.includes("sheets.googleapis.com")) {
    if (url.includes(":batchUpdate") && body?.requests) {
      for (const r of body.requests) {
        if (r.addSheet) tabs.push({ sheetId: tabs.length + 100, title: r.addSheet.properties.title });
        if (r.updateSheetProperties?.fields === "title") tabs.find((t) => t.sheetId === r.updateSheetProperties.properties.sheetId)!.title = r.updateSheetProperties.properties.title;
      }
    }
    if (method === "GET") return json({ sheets: tabs.map((t) => ({ properties: t })) });
    return json({});
  }
  const m = /drive\/v3\/files(?:\/([^/?]+))?(\/permissions)?/.exec(url)!;
  if (!m[1] && method === "POST" && body.mimeType === "application/vnd.google-apps.spreadsheet") {
    tabs.length = 0; tabs.push({ sheetId: 0, title: "Sheet1" });
    return json({ id: "sheetAAAAAAAAAAAAAAAA", name: body.name, mimeType: body.mimeType });
  }
  if (!m[1] && method === "POST") return json({ id: "folderAAAAAAAAAAAAAAA", name: body.name });
  if (m[2]) return json({ id: "perm" });
  if (gone) return json({ error: "gone" }, 404);
  return json({ id: m[1], name: "x", mimeType: "application/vnd.google-apps.spreadsheet" });
}) as typeof fetch;

const { foundingPlan, answerText } = await import("../plan/founding");
const { planRows } = await import("../plan/sheet");
const sheet = await import("../plan/sheet");
const svc = await import("../plan/service");
const { EXERCISES } = await import("../plan/model");
let n = 0; const check = (name: string, fn: () => void | Promise<void>) => Promise.resolve(fn()).then(() => { n++; console.log("ok", name); });

const answers = {
  kind: "Independent", program: "Primary class: 3 to 6 years", capacity: 24, firstYear: 2027, enrollmentByYear: [12, 18, 24],
  dayHours: "8:30 to 3:00", ratios: "1:10", staffTeacherLeaders: 2, staffAssistants: 1,
  staffByYear: [["Teacher leaders", 1, 2, 2, 2], ["Assistants", 0.5, 1, 1, 1]],
  salaryTL1: 50000, salaryTL2: 48000, salaryAssistant: 32000,
  mixFull: 60, mixModerate: 20, mixReduced: 20, tuitionFull: 15000, tuitionModerate: 10500, tuitionReduced: 6000, subsidyPerStudent: 9000,
  sqftIndoor: 35, rentPerSqft: 18, payrollTaxPct: 15, otherCostPerStudent: 2500, startupCosts: 40000,
};

await check("five years from the answers: enrollment grows to full, staff follows the startup table, money adds up", () => {
  const p = foundingPlan(answers);
  assert.equal(p.years.length, 5);
  assert.deepEqual(p.years.map((y) => y.label), ["2027-28", "2028-29", "2029-30", "2030-31", "2031-32"]);
  assert.deepEqual(p.years.map((y) => y.students), [12, 18, 24, 24, 24]);
  assert.equal(p.years[0].fte, 1.5);
  assert.equal(p.years[1].fte, 3);
  for (const y of p.years) {
    assert.equal(y.tuition + y.publicFunding + y.fees + y.otherIncome, y.totalIncome);
    assert.equal(y.personnel + y.facility + y.otherExpenses + y.startup, y.totalExpenses);
    assert.equal(y.net, y.totalIncome - y.totalExpenses);
  }
  assert.equal(p.years[4].cumulative, p.years.reduce((s, y) => s + y.net, 0));
  assert.equal(p.fullIn, "2029-30");
  assert.ok(p.ready);
  assert.deepEqual(p.missing, []);
  assert.ok(p.years[0].tuition > 0 && p.years[0].publicFunding > 0);
  assert.equal(p.years[0].startup, 40000);
  assert.equal(p.years[1].startup, 0);
  assert.equal(p.years[2].otherExpenses, 24 * 2500);
  // A year past the startup table's last column uses the full-enrollment staff.
  assert.equal(p.years[4].fte, p.years[3].fte);
});

await check("few answers: not ready, and says what's missing", () => {
  const p = foundingPlan({ program: "Primary class: 3 to 6 years" });
  assert.equal(p.ready, false);
  assert.ok(p.missing.includes("your tuition"));
  assert.equal(p.years[0].label, "Year 1");
});

await check("the sheet's rows: totals are formulas over the lines above, the running total chains", () => {
  const r = planRows("Acorn", answers, "December 14, 2026");
  const row = (label: string) => r.rows.findIndex((x) => x[0] === label) + 1;
  const ti = row("Total income");
  assert.equal(r.rows[ti - 1][1], `=SUM(B${row("Tuition, after flexible tuition")}:B${row("Other income")})`);
  assert.equal(r.rows[row("Total expenses") - 1][2], `=SUM(C${row("Staff pay, payroll taxes and benefits")}:C${row("One-time costs before opening")})`);
  assert.equal(r.rows[row("Surplus or (deficit)") - 1][3], `=D${ti}-D${row("Total expenses")}`);
  const run = row("Running total");
  assert.equal(r.rows[run - 1][1], `=B${row("Surplus or (deficit)")}`);
  assert.equal(r.rows[run - 1][2], `=B${run}+C${row("Surplus or (deficit)")}`);
  assert.ok(r.money.includes(ti) && !r.money.includes(row("Students")));
  assert.equal(r.rows[r.header - 1][1], "2027-28");
});

await check("answers as text for the assumptions tab", () => {
  const q = (id: string) => EXERCISES.flatMap((s) => s.questions).find((x) => x.id === id)!;
  assert.equal(answerText(q("enrollmentByYear"), [12, null, 24]), "Year 1: 12, Year 3: 24");
  assert.equal(answerText(q("tuitionFull"), 15000), "$15,000");
  assert.match(answerText(q("staffByYear"), [["Teacher leaders", 1, 2], ["", "", ""]]), /^Teacher leaders, Year 1: 1, Year 2: 2$/);
});

const { fromExercises, compute, prePayrollCost, loanCheck, totalCapacity, outdoorSquareFeet } = await import("../plan/model");

await check("several programs: seats, students by year and tuition per program; a blank year carries forward", () => {
  const a = {
    ...answers, program: "Toddler community: 12/15 months to 3 years; Primary class: 3 to 6 years", capacity: 24,
    programDetails: [["Toddler", 12, 18000, 6, 10, 12], ["Primary", 24, "", 12, 18, 24], ["", "", ""]],
  };
  assert.equal(totalCapacity(a), 36);
  const y0 = fromExercises(a, 0);
  assert.deepEqual(y0.enrollment.programs.map((p) => [p.name, p.seats, p.students, p.ageGroup]), [["Toddler", 12, 6, "toddler"], ["Primary", 24, 12, "preschool"]]);
  assert.deepEqual(y0.tuition.rates.map((r) => [r.program, r.annual]), [["Toddler", 18000], ["Primary", 15000]]);
  assert.deepEqual(y0.ratios.map((r) => r.ageGroup), ["toddler", "preschool"]);
  assert.ok(y0.staffing.positions.every((p) => p.room === ""), "staff float between rooms");
  assert.equal(compute(y0).income[0].amount, 6 * 18000 + 12 * 15000);
  const y4 = fromExercises(a, 4);
  assert.deepEqual(y4.enrollment.programs.map((p) => p.students), [12, 24]);
  // The programs' students disagree with the Students row (12, 18, 24): the plan says so.
  assert.match(foundingPlan(a).checks[0], /add up to 18 students in 2027-28, not the 12/);
});

await check("several ages picked but no program table: the school's numbers are shared evenly", () => {
  const i = fromExercises({ ...answers, program: "Toddler community: 12/15 months to 3 years; Primary class: 3 to 6 years", enrollmentByYear: [13] }, 0);
  assert.deepEqual(i.enrollment.programs.map((p) => [p.seats, p.students]), [[12, 7], [12, 6]]);
  assert.equal(i.tuition.rates.length, 2);
});

await check("before, after and summer care count their children, fewer while the school fills", () => {
  const i = fromExercises({ ...answers, feeBefore: 1500, careBefore: 8, feeAfter: 3000, careAfter: 10, feeSummer: 2000 }, 0);
  assert.deepEqual(i.tuition.fees.map((f) => [f.name, f.students]), [["Before care", 4], ["After care", 5], ["Summer program", 0]]);
  assert.equal(fromExercises({ ...answers, feeAfter: 3000, careAfter: 10 }, 2).tuition.fees[0].students, 10);
});

await check("vouchers are their own group: no tuition, subsidy counted once; older answers keep their meaning", () => {
  const v = { ...answers, mixFull: 50, mixModerate: 20, mixReduced: 10, mixVoucher: 20 };
  const i = fromExercises(v, 2);
  assert.equal(i.tuition.mix.voucher, 20);
  assert.deepEqual(i.publicFunding, [{ name: "Subsidies and vouchers", perStudent: 9000, students: 5 }]);
  const c = compute(i);
  // Aid: moderate 20% at 30% off, reduced 10% at 60% off, vouchers 20% at 100% off, of 24 × 15,000.
  assert.equal(c.income.find((l) => l.name === "Flexible tuition and aid")!.amount, -Math.round(360000 * (20 * 30 + 10 * 60 + 20 * 100) / 10000));
  const old = fromExercises(answers, 2);
  assert.equal(old.tuition.mix.voucher, 0);
  assert.equal(old.publicFunding[0].students, Math.round(24 * 0.2));
  assert.deepEqual(loanCheck(v), { answered: true, lowIncome: 30, lowToMiddle: 50, meets: false });
  assert.equal(loanCheck({ mixFull: 30, mixModerate: 35, mixReduced: 15, mixVoucher: 20 }).meets, true);
  assert.equal(loanCheck({}).answered, false);
  assert.equal(foundingPlan({ ...v, kind: "Charter" }).loan, null);
});

await check("pay and rent before opening join the first year's one-time costs", () => {
  const a = { ...answers, rentMonthsBefore: 2, prePayroll: [["Teacher leader 1", 6, "50%"], ["Teacher leader 2", 3, ""], ["Assistant", 1, 0.5], ["Cook", 2, 100, 24000]] };
  // 50,000 × 6/12 × 50% + 48,000 × 3/12 + 32,000 × 1/12 × 50% + 24,000 × 2/12, plus 15% payroll taxes.
  assert.equal(prePayrollCost(a), Math.round((12500 + 12000 + 32000 / 24 + 4000) * 1.15));
  const p = foundingPlan(a);
  const rent = fromExercises(a, 0).facilities.rentMonthly;
  assert.equal(p.years[0].prePayroll, prePayrollCost(a));
  assert.equal(p.years[0].preRent, rent * 2);
  assert.equal(p.years[0].startup, 40000 + prePayrollCost(a) + rent * 2);
  assert.equal(p.years[1].startup, 0);
});

await check("rent uses the space you plan to rent when given; outdoor space from capacity", () => {
  assert.equal(fromExercises(answers, 0).facilities.squareFeet, Math.round(24 * 35 * 1.25));
  const i = fromExercises({ ...answers, sqftRent: 2000 }, 0);
  assert.equal(i.facilities.squareFeet, 2000);
  assert.equal(i.facilities.rentMonthly, Math.round((2000 * 18) / 12));
  const planned = { ...answers, sqftIndoor: undefined, sqftRent: 2000 };
  const withArea = foundingPlan(planned);
  assert.equal(withArea.years[0].facility, 36000);
  assert.ok(!withArea.missing.includes("space and rent"));
  assert.ok(foundingPlan({ ...planned, sqftRent: null }).missing.includes("space and rent"));
  assert.ok(foundingPlan({ ...planned, rentPerSqft: null }).missing.includes("space and rent"));
  assert.equal(outdoorSquareFeet({ capacity: 24, sqftOutdoor: 75 }), 1800);
});

await migratePlatform();
const U = await asSystem((q) => q<{ id: string; email: string }>("SELECT id, email FROM users"));
const P = (email: string) => ({ userId: U.find((u) => u.email === email)!.id, email, name: "Test person" });
const tl = P("tl1@school.org"), other = P("other@example.org");
await asSystem((q) => q("DELETE FROM plan_exercises WHERE school_key = 'sup-a'"));
await svc.saveExercises(tl, "sup-a", { answers, schoolName: "Acorn" });

await check("the sheet is made in the school's folder, set up with two tabs, filled, and shared once", async () => {
  calls.length = 0;
  const r = await sheet.updateFoundingSheet(tl, "sup-a", "Acorn");
  assert.equal(r.made, true);
  assert.equal(r.url, "https://docs.google.com/spreadsheets/d/sheetAAAAAAAAAAAAAAAA/edit");
  assert.deepEqual(tabs.map((t) => t.title).sort(), ["Assumptions", "Five-year plan"]);
  const values = calls.find((c) => c.url.includes("values:batchUpdate"))!.body;
  assert.equal(values.valueInputOption, "USER_ENTERED");
  assert.equal(values.data[0].values[0][0], "Acorn: startup five-year plan");
  assert.ok(values.data[1].values.some((row: string[]) => row[2] === "$15,000"));
  assert.ok(calls.some((c) => c.url.includes("/permissions")));
  const ex = await svc.getExercises(tl.userId, "sup-a");
  assert.equal(ex.sheet?.url, r.url);
  assert.equal(ex.fiveYear.years.length, 5);
});

await check("pressing it again redoes the same sheet without sharing again; a deleted sheet is made anew", async () => {
  calls.length = 0;
  const again = await sheet.updateFoundingSheet(tl, "sup-a", "Acorn");
  assert.equal(again.made, false);
  assert.ok(!calls.some((c) => c.url.includes("/permissions")));
  assert.ok(!calls.some((c) => c.body?.mimeType === "application/vnd.google-apps.spreadsheet"));
  gone = true;
  const fresh = await sheet.updateFoundingSheet(tl, "sup-a", "Acorn");
  gone = false;
  assert.equal(fresh.made, true);
});

await check("a working space blocks the sheet API before any Google request, including an existing sheet", async () => {
  const { sampleState } = await import("@shared/facilities/model");
  const { computeAll } = await import("@shared/facilities/calc");
  const { makeFacilityDraft } = await import("@shared/facilities/workingPlan");
  const facilities = await import("../facilities/service");
  const project = await facilities.createProject(tl.userId, { name: "Acorn export test", schoolKey: "sup-a" }, "web");
  try {
    const s = sampleState();
    s.spaces[0].address = "Test property";
    const saved = await facilities.updateProject(tl.userId, project.id, [
      { path: "spaces.0.address", value: s.spaces[0].address },
    ], project.version, "web");
    const draft = makeFacilityDraft(s, computeAll(s), {
      projectId: saved.id, propertyId: "space-0-0", projectVersion: saved.version, appliedAt: "2027-03-02T00:00:00Z",
    });
    const before = (await svc.getExercises(tl.userId, "sup-a")).sheet;
    calls.length = 0;
    await asUser(tl.userId, q => q("UPDATE plan_exercises SET facility_draft = $1 WHERE school_key = 'sup-a'", [JSON.stringify(draft)]));
    await assert.rejects(sheet.updateFoundingSheet(tl, "sup-a", "Acorn"),
      (e: any) => e.status === 409 && e.message.includes("MyWildflower Planning") && !e.message.includes(draft.address));
    assert.deepEqual(calls, []);
    assert.deepEqual((await svc.getExercises(tl.userId, "sup-a")).sheet, before);
  } finally {
    await asUser(tl.userId, q => q("UPDATE plan_exercises SET facility_draft = NULL WHERE school_key = 'sup-a'"));
    await asSystem(q => q("DELETE FROM facilities_projects WHERE id = $1", [project.id]));
  }
  const restored = await sheet.updateFoundingSheet(tl, "sup-a", "Acorn");
  assert.equal(restored.made, false);
});

await check("someone not at the school can't make it", async () => {
  await assert.rejects(sheet.updateFoundingSheet(other, "sup-a", "Acorn"), (e: any) => e.status === 403);
});

console.log(`${n} passed`);
process.exit(0);

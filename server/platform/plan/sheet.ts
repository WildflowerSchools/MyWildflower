// The founding plan as a Google Sheet, for the school to look at and share (Matt, Dec 13 2026). MyWildflower makes it
// in the school's Drive folder, shares it with the school's people, and fills it with what the answers work out to:
// a "Five-year plan" tab (the totals are formulas, so it reads like a budget sheet) and an "Assumptions" tab (every
// answer). The answers stay in MyWildflower and Field Guide; pressing the button again redoes the sheet from them.

import * as g from "../docs/google";
import { schoolFolder, teamEmails } from "../docs/service";
import { profile } from "./facts";
import { answerText, foundingPlan } from "./founding";
import { EXERCISES } from "./model";
import { BudgetError, foundingSheetId, setFoundingSheet, type Person } from "./service";

const PLAN = "Five-year plan";
const ASSUMPTIONS = "Assumptions";
const SPREADSHEET = "application/vnd.google-apps.spreadsheet";

/** Column letter for a 0-based column. */
const col = (n: number) => String.fromCharCode(65 + n);

/** The rows of the five-year tab. Row numbers matter: the totals are formulas over the rows above them. */
export function planRows(schoolName: string, answers: Record<string, unknown>, today: string) {
  const p = foundingPlan(answers);
  const ys = p.years;
  const last = col(ys.length);
  const rows: (string | number)[][] = [];
  const at = () => rows.length + 1; // the sheet row the next push lands on
  const money: number[] = [];
  const line = (label: string, f: (y: (typeof ys)[number]) => number, isMoney = true) => {
    if (isMoney) money.push(at());
    rows.push([label, ...ys.map(f)]);
    return rows.length;
  };
  const formula = (label: string, f: (c: string) => string) => {
    money.push(at());
    rows.push([label, ...ys.map((_, n) => f(col(n + 1)))]);
    return rows.length;
  };

  rows.push([`${schoolName}: startup five-year plan`]);
  rows.push([`Worked out by MyWildflower on ${today} from the school's answers to the Budget Planning Exercises, in today's dollars. Change the answers in MyWildflower, then update this sheet there; changes made here are replaced.`]);
  rows.push([]);
  const header = at();
  rows.push(["", ...ys.map((y) => y.label)]);
  line("Students", (y) => y.students, false);
  line("Seats", (y) => y.seats, false);
  line("Staff (full-time equivalent)", (y) => y.fte, false);
  rows.push([]);
  rows.push(["Income"]);
  const i1 = line("Tuition, after flexible tuition", (y) => y.tuition);
  line("Public funding (subsidies, charter per-pupil)", (y) => y.publicFunding);
  line("Before and after care and other fees", (y) => y.fees);
  const i4 = line("Other income", (y) => y.otherIncome);
  const income = formula("Total income", (c) => `=SUM(${c}${i1}:${c}${i4})`);
  rows.push([]);
  rows.push(["Expenses"]);
  const e1 = line("Staff pay, payroll taxes and benefits", (y) => y.personnel);
  line("Rent and facility costs", (y) => y.facility);
  line("Other running costs", (y) => y.otherExpenses);
  const e4 = line("One-time costs before opening", (y) => y.startup);
  const expenses = formula("Total expenses", (c) => `=SUM(${c}${e1}:${c}${e4})`);
  rows.push([]);
  const net = formula("Surplus or (deficit)", (c) => `=${c}${income}-${c}${expenses}`);
  formula("Running total", (c) => (c === "B" ? `=B${net}` : `=${String.fromCharCode(c.charCodeAt(0) - 1)}${rows.length + 1}+${c}${net}`));
  formula("Income per student", (c) => `=IF(${c}${header + 1}>0,${c}${income}/${c}${header + 1},0)`);
  formula("Cost per student", (c) => `=IF(${c}${header + 1}>0,${c}${expenses}/${c}${header + 1},0)`);
  rows.push([]);
  const notes = [
    p.fullIn ? `Full enrollment in ${p.fullIn}.` : "",
    p.breaksEvenIn ? `First year with a surplus: ${p.breaksEvenIn}.` : "No year shows a surplus yet.",
    p.lowestCumulative < 0 ? `At its lowest, the running total is ${p.lowestCumulative.toLocaleString("en-US", { style: "currency", currency: "USD", maximumFractionDigits: 0 })}: plan startup fundraising or a loan to cover it.` : "",
    p.missing.length ? `Still to answer: ${p.missing.join("; ")}.` : "",
    p.loan?.answered ? `Wildflower loan income mix: ${p.loan.lowIncome}% low income (needs a third), ${p.loan.lowToMiddle}% low to middle income (needs two thirds)${p.loan.meets ? "." : ": not there yet."}` : "",
  ].filter(Boolean);
  for (const n of notes) rows.push([n]);
  return { rows, header, money, bold: [header, income, expenses, net], lastCol: last, plan: p };
}

/** The assumptions tab: every question, its section, and the answer as text. */
export function assumptionRows(answers: Record<string, unknown>) {
  const charter = String(answers.kind ?? "").toLowerCase() === "charter";
  const rows: string[][] = [["Part", "Question", "Answer"]];
  for (const s of EXERCISES) {
    for (const q of s.questions) {
      if (q.only && q.only !== (charter ? "charter" : "independent")) continue;
      rows.push([s.title, q.label, answerText(q, answers[q.id])]);
    }
  }
  return rows;
}

/** Make (the first time) or redo the school's founding-plan sheet. Returns its link. */
export async function updateFoundingSheet(who: Person, schoolKey: string, schoolName: string | null) {
  if (!g.driveConfigured()) throw new BudgetError(503, "Google Drive isn't connected to MyWildflower yet, so the sheet can't be made.");
  const prof = await profile(who, schoolKey);
  // The legacy school-wide sheet is built from the original answers. It
  // cannot represent a working property's cash timing or private details.
  // Stop before even opening an existing file, including for direct API calls.
  if (prof.facilityDraft) {
    throw new BudgetError(409, "A working space is part of this plan. View the five-year plan and opening cash needs in MyWildflower Planning. The shared Google Sheet has not been updated.");
  }
  const name = (schoolName || "Our school").trim().slice(0, 200);
  const today = new Date().toLocaleDateString("en-US", { month: "long", day: "numeric", year: "numeric", timeZone: "America/Chicago" });
  const plan = planRows(name, prof.answers, today);
  const assumptions = assumptionRows(prof.answers);

  try {
    let id = await foundingSheetId(who.userId, schoolKey);
    if (id) {
      try { await g.getFile(id); } catch (e) { if (e instanceof g.DriveError && e.status === 404) id = null; else throw e; }
    }
    let made = false;
    if (!id) {
      const folder = await schoolFolder(schoolKey, name);
      id = (await g.createFile(`${name}: startup five-year plan`, SPREADSHEET, folder)).id;
      made = true;
    }

    // The two tabs, by name: rename the first tab of a new sheet, add whichever is missing.
    const meta = await g.sheets<{ sheets: { properties: { sheetId: number; title: string } }[] }>(`${id}?fields=sheets.properties(sheetId,title)`);
    const tabs = meta.sheets.map((s) => s.properties);
    const setup: any[] = [];
    if (!tabs.some((t) => t.title === PLAN)) {
      if (made && tabs[0]) setup.push({ updateSheetProperties: { properties: { sheetId: tabs[0].sheetId, title: PLAN }, fields: "title" } });
      else setup.push({ addSheet: { properties: { title: PLAN } } });
    }
    if (!tabs.some((t) => t.title === ASSUMPTIONS)) setup.push({ addSheet: { properties: { title: ASSUMPTIONS } } });
    if (setup.length) await g.sheets(`${id}:batchUpdate`, { method: "POST", body: JSON.stringify({ requests: setup }) });
    const after = (await g.sheets<typeof meta>(`${id}?fields=sheets.properties(sheetId,title)`)).sheets.map((s) => s.properties);
    const planTab = after.find((t) => t.title === PLAN)!.sheetId;
    const asmTab = after.find((t) => t.title === ASSUMPTIONS)!.sheetId;

    await g.sheets(`${id}/values:batchClear`, { method: "POST", body: JSON.stringify({ ranges: [`'${PLAN}'`, `'${ASSUMPTIONS}'`] }) });
    await g.sheets(`${id}/values:batchUpdate`, {
      method: "POST",
      body: JSON.stringify({
        valueInputOption: "USER_ENTERED",
        data: [
          { range: `'${PLAN}'!A1`, values: plan.rows },
          { range: `'${ASSUMPTIONS}'!A1`, values: assumptions.map((r) => r.map((c) => (/^[=+@-]/.test(c) ? `'${c}` : c))) },
        ],
      }),
    });

    // Looks: bold title and totals, dollars without cents, a frozen header and label column, readable widths.
    const n = plan.lastCol.charCodeAt(0) - 64;
    const rowRange = (r: number) => ({ sheetId: planTab, startRowIndex: r - 1, endRowIndex: r, startColumnIndex: 0, endColumnIndex: n });
    const bold = (range: object) => ({ repeatCell: { range, cell: { userEnteredFormat: { textFormat: { bold: true } } }, fields: "userEnteredFormat.textFormat.bold" } });
    const requests: any[] = [
      { repeatCell: { range: { sheetId: planTab }, cell: { userEnteredFormat: { textFormat: { bold: false } } }, fields: "userEnteredFormat.textFormat.bold" } },
      { updateSheetProperties: { properties: { sheetId: planTab, gridProperties: { frozenRowCount: plan.header, frozenColumnCount: 1 } }, fields: "gridProperties.frozenRowCount,gridProperties.frozenColumnCount" } },
      { updateSheetProperties: { properties: { sheetId: asmTab, gridProperties: { frozenRowCount: 1 } }, fields: "gridProperties.frozenRowCount" } },
      { repeatCell: { range: { sheetId: planTab, startRowIndex: 0, endRowIndex: 1, startColumnIndex: 0, endColumnIndex: 1 }, cell: { userEnteredFormat: { textFormat: { bold: true, fontSize: 14 } } }, fields: "userEnteredFormat.textFormat" } },
      ...plan.bold.map((r) => bold(rowRange(r))),
      bold({ sheetId: planTab, startColumnIndex: 0, endColumnIndex: 1, startRowIndex: plan.header, endRowIndex: plan.header + 1 }),
      bold({ sheetId: asmTab, startRowIndex: 0, endRowIndex: 1 }),
      ...plan.money.map((r) => ({
        repeatCell: { range: { ...rowRange(r), startColumnIndex: 1 }, cell: { userEnteredFormat: { numberFormat: { type: "CURRENCY", pattern: "$#,##0;($#,##0)" } } }, fields: "userEnteredFormat.numberFormat" },
      })),
      { updateDimensionProperties: { range: { sheetId: planTab, dimension: "COLUMNS", startIndex: 0, endIndex: 1 }, properties: { pixelSize: 320 }, fields: "pixelSize" } },
      { updateDimensionProperties: { range: { sheetId: planTab, dimension: "COLUMNS", startIndex: 1, endIndex: n }, properties: { pixelSize: 120 }, fields: "pixelSize" } },
      { updateDimensionProperties: { range: { sheetId: asmTab, dimension: "COLUMNS", startIndex: 0, endIndex: 1 }, properties: { pixelSize: 170 }, fields: "pixelSize" } },
      { updateDimensionProperties: { range: { sheetId: asmTab, dimension: "COLUMNS", startIndex: 1, endIndex: 3 }, properties: { pixelSize: 420 }, fields: "pixelSize" } },
      { repeatCell: { range: { sheetId: asmTab, startColumnIndex: 1, endColumnIndex: 3 }, cell: { userEnteredFormat: { wrapStrategy: "WRAP", verticalAlignment: "TOP" } }, fields: "userEnteredFormat.wrapStrategy,userEnteredFormat.verticalAlignment" } },
    ];
    await g.sheets(`${id}:batchUpdate`, { method: "POST", body: JSON.stringify({ requests }) });

    const share = made ? await g.shareWith(id, await teamEmails(who, schoolKey)) : { shared: 0, skipped: 0 };
    await setFoundingSheet(who.userId, schoolKey, schoolName, id);
    return { url: `https://docs.google.com/spreadsheets/d/${id}/edit`, made, shared: share.shared, updatedAt: new Date().toISOString() };
  } catch (e) {
    if (e instanceof g.DriveError) throw new BudgetError(e.status === 404 ? 502 : e.status, e.message);
    throw e;
  }
}

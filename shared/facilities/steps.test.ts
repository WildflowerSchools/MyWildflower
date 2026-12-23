// Tab order and numbering: numbers come from the order in steps.ts, never from typed text.
// Run: npx tsx shared/facilities/steps.test.ts
import { CONTENT } from "./content";
import { STEPS, stepLabel, stepNumber, tab, Tab, tabRange, tabs, Tabs } from "./steps";

let fails = 0;
const eq = (name: string, got: unknown, want: unknown) => {
  if (JSON.stringify(got) !== JSON.stringify(want)) { fails++; console.log(`FAIL ${name}\n  got:  ${JSON.stringify(got)}\n  want: ${JSON.stringify(want)}`); }
};

eq("order", STEPS.map((s) => s.key), ["start", "prework1", "timeline", "prework2", "school", "search", "visit", "reno", "afford", "loi", "lease", "after"]);
eq("numbers follow the order", STEPS.map((s) => s.n), [null, null, null, null, 1, 2, 3, 4, 5, 6, 7, 8]);
eq("menu label", stepLabel("reno"), "4. Estimate renovation costs");
eq("menu label, prework", stepLabel("prework2"), "Prework 2: What we need");
eq("number", stepNumber("afford"), 5);
eq("tab", tab("afford"), "tab 5 (Can we afford this space?)");
eq("Tab", Tab("loi"), "Tab 6 (Making an offer)");
eq("tab, prework", tab("prework2"), "Prework 2");
eq("tabs", tabs("visit", "reno"), "tabs 3 (Visit and check) and 4 (Estimate renovation costs)");
eq("Tabs", Tabs("lease", "after"), "Tabs 7 (Lease checklist) and 8 (After we sign)");
eq("tabs, mixed", tabs("prework2", "visit"), "Prework 2 and tab 3 (Visit and check)");
eq("tabRange", tabRange("search", "afford"), "tabs 2 to 5 (Search and screen to Can we afford this space?)");

// No copy may carry a typed tab or step number: every mention goes through tab() and friends, so it carries a name.
const typed: string[] = [];
const walk = (x: unknown, at: string) => {
  if (typeof x === "string") { for (const m of x.matchAll(/\b(tabs?|steps?) \d+(?! \(| to \d+ \()/gi)) typed.push(`${at}: ${m[0]}`); }
  else if (Array.isArray(x)) x.forEach((v, i) => walk(v, `${at}.${i}`));
  else if (x && typeof x === "object") for (const [k, v] of Object.entries(x)) { walk(k, `${at} (key)`); walk(v, `${at}.${k}`); }
};
walk(CONTENT, "CONTENT");
eq("no typed tab numbers in the copy", typed, []);

console.log(fails === 0 ? "ALL CHECKS PASS" : `${fails} check(s) failed`);
process.exit(fails ? 1 : 0);

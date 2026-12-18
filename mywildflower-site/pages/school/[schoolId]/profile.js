// The startup plan (Matt, Dec 13 2026: the school profile is really the school's founding plan, its first five years;
// Dec 14: called "Startup plan"). The school type, ages, first school year and students each year are set right on the
// five-year table; the other questions sit two to a row, so more fits on the page.
// The founding decisions a school makes during the Startup Journey's planning (kind of school, program and ages, size,
// hours and care options, ratios, pay, tuition, space), asked in the order of Wildflower's Budget Planning
// Exercises sheet, a step at a time, and shown as one five-year table of what they add up to. The school can make a
// Google Sheet of that table to look at and share. The annual plan starts its first draft from these answers.
//
// Once the school has an adopted budget, the annual plan takes over: the founding plan stays as a record, read-only
// unless someone chooses to change it, with the adopted budget's students and surplus shown beside the plan's.
//
// The answers are school facts, kept in Field Guide when the school is linked there: working while they are worked out,
// decided once settled (usually at the end of the Planning Advice Process), ratified by the board.
import { useCallback, useEffect, useRef, useState } from "react";
import { useRouter } from "next/router";
import { serverSideTranslations } from "next-i18next/serverSideTranslations";
import { Alert, Box, Checkbox, ListItemText, MenuItem, Skeleton, Step, StepButton, Stepper, TextField } from "@mui/material";
import { PageContainer, Stack, Typography, Button } from "@ui";
import useSchool from "@hooks/useSchool";
import useAuth from "@lib/utils/useAuth";
import { planApi, money } from "@lib/plan";
import { Panel, PlanFrame } from "@components/plan/PlanParts";
import Question from "@components/plan/ProfileQuestion";
import FacilityDraft from "@components/plan/FacilityDraft";

// Answered on the five-year table itself, so the steps leave them out.
const TABLE_IDS = new Set(["kind", "program", "capacity", "firstYear", "enrollmentByYear"]);
const fiscalLabel = (y) => `${y}-${String((y + 1) % 100).padStart(2, "0")}`;
// Combinations that used to be options of their own, as the ages they are now picked as.
const LEGACY_AGES = {
  "Nido and toddler (infant to 3 years)": ["Nido (infant environment): 2 months to 12/15 months", "Toddler community: 12/15 months to 3 years"],
  "Toddler and primary (12/15 months to 6 years)": ["Toddler community: 12/15 months to 3 years", "Primary class: 3 to 6 years"],
};
/** The ages answer ("A; B") as a list of options. */
const agesOf = (v) => String(v ?? "").split(";").map((x) => x.trim()).filter(Boolean).flatMap((x) => LEGACY_AGES[x] || [x]);
const short = (o) => o.split(":")[0].replace(/ \(.*\)$/, "");

const blank = (v) => v === null || v === undefined || v === "" || (Array.isArray(v) && !v.some((x) => (Array.isArray(x) ? x.some((c) => String(c ?? "").trim()) : x !== null && x !== "")));

/** An answer as plain text, for the read-only view. */
function answerText(q, v) {
  if (blank(v)) return "";
  if (q.type === "years") return v.map((x, n) => (x === null || x === "" ? null : `Year ${n + 1}: ${x}`)).filter(Boolean).join(", ");
  if (q.type === "table") {
    return v.filter((r) => Array.isArray(r) && r.some((c) => String(c ?? "").trim()))
      .map((r) => r.map((c, n) => (String(c ?? "").trim() ? `${n ? `${q.columns?.[n] ?? ""}: ` : ""}${String(c).trim()}` : "")).filter(Boolean).join(", ")).join(" · ");
  }
  if (q.type === "money") return money(Number(v));
  if (q.type === "percent") return `${v}%`;
  return String(v);
}

export default function FoundingPlan() {
  const router = useRouter();
  const { schoolId } = router.query;
  useAuth("/login");
  const { data: school } = useSchool(schoolId);
  const schoolName = school?.data?.attributes?.name;
  const [d, setD] = useState(null);
  const [adopted, setAdopted] = useState(null);
  const [answers, setAnswers] = useState({});
  const [step, setStep] = useState(0);
  const [editing, setEditing] = useState(false);
  const [saving, setSaving] = useState("");
  const [unsaved, setUnsaved] = useState(false);
  const [inFlight, setInFlight] = useState(0);
  const [sheet, setSheet] = useState({ busy: false, url: null, note: "" });
  const [error, setError] = useState(null);
  const timer = useRef(null);
  const stepFromLink = useRef(false);
  const latest = useRef({});

  const load = useCallback(async () => {
    if (!schoolId) return;
    try {
      const [r, a] = await Promise.all([planApi.exercises(schoolId), planApi.adopted(schoolId).catch(() => null)]);
      setD(r); setAnswers(r.answers || {}); latest.current = r.answers || {}; setAdopted(a);
      setSheet((s) => ({ ...s, url: r.sheet?.url || null }));
    } catch (e) { setError(e.message); }
  }, [schoolId]);
  useEffect(() => { load(); }, [load]);
  useEffect(() => () => clearTimeout(timer.current), []);

  // patch: the answers that change. Kept in a ref too, so two changes in a row both count.
  const update = (patch) => {
    const next = { ...latest.current, ...patch };
    latest.current = next;
    setAnswers(next);
    setUnsaved(true);
    setSaving("Changes not saved yet…");
    clearTimeout(timer.current);
    timer.current = setTimeout(async () => {
      setSaving("Saving…");
      setInFlight((n) => n + 1);
      try {
        const r = await planApi.saveExercises(schoolId, { answers: next, schoolName });
        if (latest.current !== next) return;
        setD((x) => ({ ...x, facilityDraft: r.facilityDraft ?? null, canRestoreSpace: r.canRestoreSpace, preview: r.preview, fiveYear: r.fiveYear, indoorSquareFeet: r.indoorSquareFeet, outdoorSquareFeet: r.outdoorSquareFeet, fieldGuide: r.fieldGuide }));
        setUnsaved(false);
        setSaving(r.fieldGuide?.saved ? "School answers saved in Field Guide" : "Answers saved");
      } catch (e) {
        if (latest.current === next) { setSaving(""); setError(`Could not save your answers. ${e.message}`); }
      } finally { setInFlight((n) => n - 1); }
    }, 900);
  };

  const decide = async () => {
    const n = d?.fieldGuide?.toDecide || 0;
    if (!window.confirm(`${d?.facilityDraft ? "This updates only your underlying school answers in Field Guide. The applied property terms stay in the working plan. " : ""}Mark ${n === 1 ? "this answer" : `these ${n} answers`} decided? Decided answers are treated as final for now; you can still change one later, and the change will wait to be decided in the same way.`)) return;
    try { const r = await planApi.decideExercises(schoolId, {}); setD(r); setAnswers(r.answers || {}); latest.current = r.answers || {}; setSaving(`${r.settled} marked decided`); }
    catch (e) { setError(e.message); }
  };

  const draft = async () => {
    try {
      const first = Number(answers.firstYear);
      const v = await planApi.create({ schoolKey: schoolId, schoolName, from: "exercises", fiscalYear: Number.isInteger(first) && first > 2000 ? first : undefined });
      router.push(`/school/${schoolId}/plan/${v.id}`);
    } catch (e) { setError(e.message); }
  };

  const makeSheet = async () => {
    if (d?.facilityDraft) return;
    setSheet((s) => ({ ...s, busy: true, note: "" }));
    try {
      const r = await planApi.foundingSheet(schoolId, { schoolName });
      setSheet({ busy: false, url: r.url, note: r.made ? "Made and shared with your school's people." : "Updated from your answers." });
      window.open(r.url, "_blank", "noopener");
    } catch (e) { setSheet((s) => ({ ...s, busy: false })); setError(e.message); }
  };

  const adoptedYears = (adopted?.years || []).filter((y) => y.plan?.totals);
  const locked = adoptedYears.length > 0 && !editing;
  if (!d) return <PlanFrame schoolId={schoolId} tab="profile">{error ? <Alert severity="error">{error}</Alert> : <Skeleton height={300} />}</PlanFrame>;
  const kind = String(answers.kind || "").toLowerCase() === "charter" ? "charter" : "independent";
  const all = d.sections.flatMap((x) => x.questions);
  const kindQ = all.find((q) => q.id === "kind");
  const agesQ = all.find((q) => q.id === "program");
  const sections = d.sections
    .map((x) => ({ ...x, questions: x.questions.filter((q) => (!q.only || q.only === kind) && !TABLE_IDS.has(q.id)) }))
    .filter((x) => x.questions.length);
  // ?step=startup (from a Startup Journey milestone) opens that step once.
  if (router.query.step && !stepFromLink.current) {
    stepFromLink.current = true;
    const at = sections.findIndex((x) => x.key === router.query.step);
    if (at > 0 && at !== step) setTimeout(() => setStep(at), 0);
  }
  const s = sections[Math.min(step, sections.length - 1)];
  const space = d.facilityDraft;
  const done = (sec) => sec.questions.length > 0 && sec.questions.every((q) => !blank(answers[q.id]));

  return (
    <PlanFrame schoolId={schoolId} tab="profile">
      <Stack spacing={3}>
        {error ? <Alert severity="error" onClose={() => setError(null)}>{error}</Alert> : null}

        {space && <FacilityDraft key={`${schoolId}/${space.appliedAt}`} draft={space} schoolId={schoolId} canRestore={d.canRestoreSpace}
          plan={d.fiveYear} answers={answers} indoorSquareFeet={d.indoorSquareFeet} unsaved={unsaved || inFlight > 0} />}

        <FiveYears plan={d.fiveYear} space={space} adoptedYears={adoptedYears} sheet={sheet} onSheet={makeSheet}
          answers={answers} update={update} locked={locked} kindQ={kindQ} agesQ={agesQ} />

        <FieldGuideStatus fg={d.fieldGuide} onDecide={decide} space={space} />

        {locked ? (
          <Panel title={space ? "Your underlying startup answers" : "Your startup answers"}
            intro="Your school now runs on its adopted annual plan, so these stay as the record of how you planned it. Reconsidering something, such as adding summer care or another classroom? Try it as a scenario in the annual plan."
            action={<Button small variant="light" onClick={() => setEditing(true)}><Typography variant="bodySmall" bold>Change the startup plan</Typography></Button>}>
            <Stack spacing={2}>
              {sections.map((sec) => {
                const rows = sec.questions.filter((q) => !blank(answers[q.id]));
                if (!rows.length) return null;
                return (
                  <Stack key={sec.key} spacing={0.75}>
                    <Typography variant="bodyRegular" bold>{sec.title}</Typography>
                    <Box sx={{ display: "grid", gridTemplateColumns: { xs: "1fr", md: "repeat(2, minmax(0, 1fr))" }, columnGap: 3, rowGap: 1.25 }}>
                      {rows.map((q) => (
                        <Box key={q.id} sx={{ gridColumn: q.type === "table" ? "1 / -1" : "auto" }}>
                          <Typography variant="bodySmall" lightened>{q.label}</Typography>
                          <Typography variant="bodySmall" style={{ whiteSpace: "pre-wrap" }}>{answerText(q, answers[q.id])}</Typography>
                        </Box>
                      ))}
                    </Box>
                  </Stack>
                );
              })}
            </Stack>
          </Panel>
        ) : (
          <>
            <Box sx={{ overflowX: "auto", pb: 0.5 }}>
              <Stepper nonLinear activeStep={step} alternativeLabel sx={{ minWidth: 620 }}>
                {sections.map((sec, n) => (
                  <Step key={sec.key} completed={done(sec)}>
                    <StepButton onClick={() => setStep(n)}>{sec.title}</StepButton>
                  </Step>
                ))}
              </Stepper>
            </Box>
            <Panel title={`Step ${step + 1} of ${sections.length}: ${s.title}`} intro={space && s.key === "facilities"
              ? "These are your underlying space estimates. Editing them changes your school answers. The working five-year plan keeps using the terms applied from Facilities until you return to estimates."
              : s.intro}
              action={<Typography variant="bodySmall" lightened>{saving}</Typography>}>
              <Stack spacing={2.5}>
                {space && s.key === "costs" && <Alert severity="info">The plan already includes the space’s opening costs. The {money(d.fiveYear?.years?.[0]?.startupOverlap ?? space.startupOverlap)} that overlaps with your other one-time costs counts once.</Alert>}
                <Box sx={{ display: "grid", gridTemplateColumns: { xs: "1fr", md: "repeat(2, minmax(0, 1fr))" }, columnGap: 3, rowGap: 2.5, alignItems: "start" }}>
                  {s.questions.map((q) => (
                    <Box key={q.id} sx={{ gridColumn: q.type === "table" ? "1 / -1" : "auto", minWidth: 0 }}>
                      <Question q={q} value={answers[q.id]} fact={d.fieldGuide?.facts?.[q.id]} onChange={(v) => update({ [q.id]: v })} />
                    </Box>
                  ))}
                </Box>
                {s.key === "facilities" && d.indoorSquareFeet ? (
                  <Typography variant="bodySmall">
                    You need about {d.indoorSquareFeet.toLocaleString("en-US")} square feet indoors, counting a quarter more for space licensing doesn&apos;t count
                    {d.outdoorSquareFeet ? `, and about ${d.outdoorSquareFeet.toLocaleString("en-US")} square feet outdoors` : ""}.
                  </Typography>
                ) : null}
                <Box sx={{ display: "flex", gap: 1, pt: 1 }}>
                  {step > 0 ? <Button small variant="light" onClick={() => { setStep(step - 1); window.scrollTo({ top: 0, behavior: "smooth" }); }}><Typography variant="bodySmall" bold>Back</Typography></Button> : null}
                  {step < sections.length - 1 ? (
                    <Button small onClick={() => { setStep(step + 1); window.scrollTo({ top: 0, behavior: "smooth" }); }}><Typography variant="bodySmall" bold light>Next: {sections[step + 1].title}</Typography></Button>
                  ) : null}
                  {editing ? <Box sx={{ ml: "auto" }}><Button small variant="light" onClick={() => setEditing(false)}><Typography variant="bodySmall" bold>Done changing</Typography></Button></Box> : null}
                </Box>
              </Stack>
            </Panel>
          </>
        )}

        {adoptedYears.length ? null : (
          <Panel title="Ready for your first year?" action={<Button small onClick={draft}><Typography variant="bodySmall" bold light>Make my first annual plan</Typography></Button>}>
            <Typography variant="bodyRegular">
              Your first annual draft starts from these answers{space ? ` and the applied costs for ${space.address}` : ""}.
              Refine the budget, daily schedule and staffing before bringing the plan to your board for ratification.
            </Typography>
          </Panel>
        )}
      </Stack>
    </PlanFrame>
  );
}

/**
 * The five-year table, with the adopted budget beside it once there is one, and the Google Sheet. The school type and
 * ages are picked above it, the first school year in the first column's header, and the students each year in the
 * first row (the largest is when the school is full).
 */
function FiveYears({ plan, space, adoptedYears, sheet, onSheet, answers, update, locked, kindQ, agesQ }) {
  if (!plan) return null;
  const ys = plan.years;
  const first = Number(answers.firstYear);
  const firstOk = Number.isInteger(first) && first > 2000 && first < 2100;
  const now = new Date().getFullYear();
  const yearChoices = Array.from({ length: 13 }, (_, n) => now - 6 + n);
  if (firstOk && !yearChoices.includes(first)) yearChoices.push(first);
  const head = (y) => (firstOk ? fiscalLabel(first + y.index) : y.label);
  const byYear = Array.isArray(answers.enrollmentByYear) ? answers.enrollmentByYear : [];
  const setStudents = (i, raw) => {
    const n = Array.from({ length: Math.max(byYear.length, ys.length) }, (_, k) => byYear[k] ?? null);
    n[i] = raw === "" ? null : Math.max(0, Math.round(Number(raw)));
    const most = Math.max(0, ...n.map((v) => Number(v) || 0));
    update({ enrollmentByYear: n, ...(most ? { capacity: most } : {}) });
  };
  const ages = agesOf(answers.program);
  const ageOptions = [...(agesQ?.options || []), ...ages.filter((a) => !(agesQ?.options || []).includes(a))];
  const adoptedFor = (y) => (y.fiscalYear ? adoptedYears.find((a) => a.fiscalYear === y.fiscalYear)?.plan?.totals : null);
  const anyAdopted = ys.some((y) => adoptedFor(y));
  const red = (n) => (n < 0 ? "#C2410C" : undefined);
  const rows = [
    { label: "Students", get: (y) => y.students, plain: true, students: true },
    ...(anyAdopted ? [{ label: "In the adopted budget", get: (y) => adoptedFor(y)?.students, plain: true, adopted: true }] : []),
    { label: "Staff (full-time equivalent)", get: (y) => y.fte, plain: true },
    { label: "Income", get: (y) => y.totalIncome },
    { label: "Expenses", get: (y) => y.totalExpenses },
    ...(space ? [
      { label: "Included · Rent after free months", get: (y) => space.years[y.index]?.rent },
      { label: "Included · Other space costs", get: (y) => space.years[y.index]?.extras },
      { label: "Included · Pre-opening rent and work", get: (y) => y.index === 0 ? y.preRent + y.requiredWorkNet : null },
    ] : []),
    // With answers still missing, the bottom line is income less only the costs entered so far, and says so.
    { label: plan.missing?.length ? "Income less the costs entered so far" : "Surplus or (deficit)", get: (y) => y.net, strong: true },
    ...(anyAdopted ? [{ label: "In the adopted budget", get: (y) => adoptedFor(y)?.net, adopted: true }] : []),
    ...(space ? [
      { label: "Change in cash", get: (y) => y.cashChange, strong: true },
      { label: "Cash change since startup", get: (y) => y.cumulativeCash },
    ] : [{ label: "Running total", get: (y) => y.cumulative }]),
  ];
  const cell = { px: 1.5, py: 0.9, textAlign: "right", whiteSpace: "nowrap", fontSize: 14, borderBottom: "1px solid #F0F0F0" };
  const notes = [
    !locked ? "Type the students you expect each year; the largest number is when you are full. Blank years after that stay full." : null,
    plan.fullIn ? `Full in ${plan.fullIn}.` : null,
    plan.breaksEvenIn && !plan.missing?.length ? `First year with a surplus: ${plan.breaksEvenIn}.` : null,
    !space && plan.lowestCumulative < 0 ? `At its lowest the running total is ${money(plan.lowestCumulative)}: plan startup fundraising or a loan to cover it.` : null,
    space ? `The ${money(plan.years[0].deposit)} deposit ties up cash without adding to expenses. Cash change shows the movement over the year, before starting cash or financing.` : null,
    space && plan.lowestCumulativeCash < 0 ? `Allow for a cumulative cash shortfall of ${money(-plan.lowestCumulativeCash)} at its lowest year-end point.` : null,
    !space && (plan.years?.[0]?.prePayroll || plan.years?.[0]?.preRent) ? `The first year counts ${money(plan.years[0].prePayroll + plan.years[0].preRent)} of pay and rent before opening.` : null,
  ].filter(Boolean);
  const loan = plan.loan?.answered ? plan.loan : null;

  return (
    <Panel title="Your first five years"
      intro={space ? `Working projection with ${space.address}. Space costs reflect the applied lease terms and expected increases. Ratified budgets are shown separately when available.`
        : "What your answers add up to, year by year, in today's dollars. It changes as you answer."}
      action={space ? null : (
        <Box sx={{ display: "flex", gap: 1, alignItems: "center", flexWrap: "wrap", justifyContent: "flex-end" }}>
          {sheet.url ? <a href={sheet.url} target="_blank" rel="noopener noreferrer" style={{ fontSize: 14, fontWeight: 600, color: "#007E77" }}>Open the Google Sheet</a> : null}
          <Button small variant={sheet.url ? "light" : undefined} disabled={sheet.busy} onClick={onSheet}>
            <Typography variant="bodySmall" bold light={!sheet.url}>{sheet.busy ? "Working…" : sheet.url ? "Update the sheet" : "Make a Google Sheet"}</Typography>
          </Button>
        </Box>
      )}>
      <Stack spacing={1.5}>
        {plan.missing?.length ? (
          <Alert severity="warning">These numbers aren&apos;t finished. Still needed: {plan.missing.join("; ")}. Until then the bottom line is not a surplus: it leaves those costs out.</Alert>
        ) : null}
        <Box sx={{ display: "flex", gap: 1.5, flexWrap: "wrap", alignItems: "center", pt: 1 }}>
          {locked ? (
            <Typography variant="bodySmall">
              {[answers.kind, ages.map(short).join(", ")].filter(Boolean).join(" · ") || "School type and ages not set"}
            </Typography>
          ) : (
            <>
              <TextField select size="small" label="School type" value={answers.kind ?? ""} sx={{ width: 150 }}
                onChange={(e) => update({ kind: e.target.value })}>
                {(kindQ?.options || ["Independent", "Charter"]).map((o) => <MenuItem key={o} value={o}>{o}</MenuItem>)}
              </TextField>
              <TextField select size="small" label="Ages" value={ages} sx={{ minWidth: 240, maxWidth: 520, flex: 1 }}
                SelectProps={{ multiple: true, renderValue: (v) => v.map(short).join(", ") }}
                onChange={(e) => { const v = e.target.value; const list = typeof v === "string" ? v.split(",") : v; update({ program: ageOptions.filter((o) => list.includes(o)).join("; ") || null }); }}>
                {ageOptions.map((o) => (
                  <MenuItem key={o} value={o} dense>
                    <Checkbox size="small" checked={ages.includes(o)} sx={{ py: 0 }} />
                    <ListItemText primary={o} primaryTypographyProps={{ fontSize: 14 }} />
                  </MenuItem>
                ))}
              </TextField>
            </>
          )}
        </Box>
        <Box sx={{ overflowX: "auto" }}>
          <Box component="table" sx={{ borderCollapse: "collapse", width: "100%", minWidth: 560 }}>
            <thead>
              <tr>
                <Box component="th" sx={{ ...cell, textAlign: "left" }} />
                {ys.map((y) => (
                  <Box component="th" key={y.index} sx={{ ...cell, fontWeight: 700, color: "#3A3A3A" }}>
                    {y.index === 0 && !locked ? (
                      <TextField select size="small" variant="standard" value={firstOk ? first : ""} aria-label="First school year"
                        SelectProps={{ displayEmpty: true, renderValue: (v) => (v ? fiscalLabel(v) : "First year?") }}
                        sx={{ "& .MuiSelect-select": { fontWeight: 700, fontSize: 14, color: firstOk ? "#3A3A3A" : "#007E77" } }}
                        onChange={(e) => update({ firstYear: Number(e.target.value) })}>
                        {yearChoices.sort((a, b) => a - b).map((n) => <MenuItem key={n} value={n}>{fiscalLabel(n)}</MenuItem>)}
                      </TextField>
                    ) : head(y)}
                  </Box>
                ))}
              </tr>
            </thead>
            <tbody>
              {rows.map((r, n) => (
                <tr key={n}>
                  <Box component="td" sx={{ ...cell, textAlign: "left", fontWeight: r.strong ? 700 : 500, color: r.adopted ? "#6B6B6B" : "#1F1F1F", fontStyle: r.adopted ? "italic" : "normal", pl: r.adopted ? 3 : 1.5 }}>{r.label}</Box>
                  {ys.map((y) => {
                    const v = r.get(y);
                    if (r.students && !locked) {
                      return (
                        <Box component="td" key={y.index} sx={{ ...cell, py: 0.5 }}>
                          <TextField size="small" type="number" variant="standard" value={byYear[y.index] ?? ""} placeholder={v ? String(v) : "0"}
                            inputProps={{ min: 0, "aria-label": `Students in ${head(y)}`, style: { textAlign: "right", fontSize: 14 } }} sx={{ width: 64 }}
                            onChange={(e) => setStudents(y.index, e.target.value)} />
                        </Box>
                      );
                    }
                    const text = v === undefined || v === null ? "" : r.plain ? v.toLocaleString("en-US") : money(v);
                    return <Box component="td" key={y.index} sx={{ ...cell, fontWeight: r.strong ? 700 : 400, color: r.adopted ? "#6B6B6B" : r.plain ? undefined : red(v), fontStyle: r.adopted ? "italic" : "normal" }}>{text}</Box>;
                  })}
                </tr>
              ))}
            </tbody>
          </Box>
        </Box>
        {notes.length ? <Typography variant="bodySmall">{notes.join(" ")}</Typography> : null}
        {plan.checks?.length ? <Alert severity="warning">{plan.checks.join(" ")}</Alert> : null}
        {loan ? (
          <Typography variant="bodySmall" style={{ color: loan.meets ? undefined : "#C2410C" }}>
            Wildflower loan: {loan.lowIncome}% of your students are low income (it needs at least a third) and {loan.lowToMiddle}% low to middle income (at least two thirds){loan.meets ? "." : ". Not there yet."}
          </Typography>
        ) : null}
        {space ? <Typography variant="bodySmall" lightened>Use this view for the current projection. Google Sheets export is unavailable while property terms are applied.</Typography> : null}
        {!space && sheet.note ? <Typography variant="bodySmall" lightened>{sheet.note}</Typography> : null}
      </Stack>
    </Panel>
  );
}

/** Where the answers stand in Field Guide, and the step that settles them. */
function FieldGuideStatus({ fg, onDecide, space }) {
  if (!fg || !fg.connected) return null;
  if (fg.message) return <Alert severity="warning">{fg.message}</Alert>;
  if (!fg.linked) {
    return <Typography variant="bodySmall" lightened>Your underlying school answers are saved in MyWildflower. Once your school is linked to its record in Field Guide, they are kept there too.</Typography>;
  }
  if (!fg.saved) return null;
  if (!fg.toDecide) return <Typography variant="bodySmall" lightened>Your school answers in Field Guide are decided.{space ? " The property terms apply only to your working plan." : ""}</Typography>;
  return (
    <Panel title={`${fg.toDecide} ${fg.toDecide === 1 ? "answer is" : "answers are"} still being worked out`}
      intro={space ? "Marking your underlying school answers decided in Field Guide leaves these property terms in the working plan. The board ratifies the plan separately."
        : "Your answers are kept in Field Guide, Wildflower's record of schools. When you have settled them, usually at the end of your Planning Advice Process, mark them decided. Your board ratifies them later."}
      action={<Button small onClick={onDecide}><Typography variant="bodySmall" bold light>{space ? "Mark school answers decided" : "Mark decided"}</Typography></Button>}>
      {null}
    </Panel>
  );
}

export async function getServerSideProps({ locale }) {
  return { props: { ...(await serverSideTranslations(locale, ["common"])) } };
}

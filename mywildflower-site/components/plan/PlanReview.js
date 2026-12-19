import { useState } from "react";
import { Alert, Box, Button, Dialog, DialogActions, DialogContent, DialogTitle, Stack, Typography } from "@mui/material";
import { money, planApi } from "@lib/plan";
import Question from "./ProfileQuestion";
import { Action, Details, Note } from "./AssumptionsFields";
import { PlanSection } from "./PlanSection";

const mapped = new Set(("calendarType program capacity firstYear enrollmentByYear programDetails staffTeacherLeaders staffAssistants " +
  "salaryTL1 salaryTL2 salaryAssistant hourlyRate mixFull mixModerate mixReduced mixVoucher subsidyPerStudent " +
  "tuitionFull tuitionModerate tuitionReduced feeBefore careBefore feeAfter careAfter feeSummer careSummer " +
  "sqftRent rentPerSqft rentMonthsBefore payrollTaxPct otherCostPerStudent startupCosts").split(" "));

function show(v, q) {
  if (Array.isArray(v)) return v.map(x => show(x)).join(Array.isArray(v[0]) ? "\n" : " · ");
  if (v == null || v === "") return "—";
  if (q?.type === "money") return money(Number(v));
  if (q?.type === "percent") return v + "%";
  return String(v);
}
const line = { whiteSpace: "pre-wrap", overflowWrap: "anywhere", fontSize: 14 };

function History({ schoolId, questions }) {
  const [rows, setRows] = useState(null);
  const [past, setPast] = useState(null);
  const [error, setError] = useState("");
  async function open(id) {
    try {
      setError("");
      const data = await planApi.history(schoolId, id);
      if (!id) setRows(data);
      else setPast(data);
    } catch (e) { setError(e.message); }
  }
  return <>
    {!rows && <Action onClick={() => open()}>Show earlier main plans</Action>}
    {rows?.length === 0 && <Note>No earlier answers have been archived.</Note>}
    {rows?.map(row => <Action key={row.id} onClick={() => open(row.id)}>{new Date(row.savedAt).toLocaleString()}</Action>)}
    {error && <Alert severity="error">{error}</Alert>}
    <Dialog open={!!past} onClose={() => setPast(null)} fullWidth>
      <DialogTitle>Earlier answers · {past && new Date(past.savedAt).toLocaleDateString()}</DialogTitle>
      <DialogContent>
        {questions.filter(q => past?.answers[q.id] != null).map(q => <Box key={q.id} sx={{ mb: 1.5 }}>
          <strong>{q.label}</strong><Box sx={line}>{show(past.answers[q.id], q)}</Box>
        </Box>)}
      </DialogContent>
      <DialogActions><Button onClick={() => setPast(null)}>Close</Button></DialogActions>
    </Dialog>
  </>;
}

export function Journey({ result, schoolId, answers, step, onAnswers, openSection, onSection, disabled, decide }) {
  const fg = result.fieldGuide;
  const kind = String(answers.kind || "Independent").toLowerCase();
  const sections = result.sections.map(s => ({ ...s, questions: s.questions.filter(q =>
    !mapped.has(q.id) && (!q.only || q.only === kind)) })).filter(s => s.questions.length);
  const all = result.sections.flatMap(s => s.questions);
  return <PlanSection id="journey" title="School details and Startup Journey" summary="School type, research and milestones" openSection={openSection} onSection={onSection}>
    <Stack spacing={1.5}>
      {sections.map(s => <Box component="details" key={s.key} open={s.key === step || s.key === "enrollment" && !step}>
        <Box component="summary" sx={{ cursor: "pointer", fontWeight: 600, color: "#006862", mb: 1 }}>{s.title}</Box>
        <Box component="fieldset" disabled={disabled} sx={{ p: 0, m: 0, border: 0, display: "grid", minWidth: 0, gap: 2,
          gridTemplateColumns: { xs: "minmax(0,1fr)", md: "repeat(2,minmax(0,1fr))" } }}>
          {s.questions.map(q => <Box key={q.id} sx={{ gridColumn: q.type === "table" ? "1/-1" : "auto", minWidth: 0, overflowX: "auto" }}>
            <Question q={q} value={answers[q.id]} fact={fg?.facts?.[q.id]}
              onChange={v => onAnswers({ [q.id]: v === "" || v == null ? null : v })} />
          </Box>)}
        </Box>
      </Box>)}
      {fg?.available && fg.toDecide > 0 && <Box>
        <Note>At the end of Planning Advice, settle all shared working answers together. This keeps board ratification separate.</Note>
        <Action disabled={!decide} onClick={decide}>Mark {fg.toDecide} working answers decided</Action>
      </Box>}
      <History schoolId={schoolId} questions={all} />
    </Stack>
  </PlanSection>;
}

export function MainReview({ original, result, saving, error, close, confirm }) {
  const fg = result.fieldGuide;
  const questions = result.sections.flatMap(s => s.questions);
  const comparison = [
    ["Year 1 enrollment", r => r.plan.years[0].students],
    ["Year 1 lowest monthly cash", r => money(r.cash.years[0].low)],
    ["Year 5 cash flow", r => money(r.cash.years[4].cashChange)],
  ];
  return <Dialog open onClose={saving ? undefined : close} aria-labelledby="review-plan" fullWidth maxWidth="sm">
    <DialogTitle id="review-plan">Review your main plan</DialogTitle>
    <DialogContent>
      <Stack spacing={1.75}>
        <Note>This saves the school’s working plan. Existing annual drafts, ratified versions, property selection and contracts stay as they are.</Note>
        {comparison.map(([label, read]) => <Box key={label} sx={{ display: "flex", flexWrap: "wrap", justifyContent: "space-between", gap: 1 }}>
          <Typography variant="body2">{label}</Typography>
          <strong>{original.hasMain && read(original) !== read(result) && <>{read(original)} → </>}{read(result)}</strong>
        </Box>)}
        {result.plan.missing.length > 0 && <Alert severity="warning">Still missing {result.plan.missing.join(", ")}.</Alert>}
        {result.plan.checks.length > 0 && <Details title="Things to check" summary={result.plan.checks.length}>
          {result.plan.checks.map((check, i) => <Note key={i} warning>{check}</Note>)}
        </Details>}
        {result.changes.length > 0 ? <>
          <Note warning={!fg?.available}>{fg?.available
            ? "These school answers will be shared with Field Guide as working facts. Review the estimates before continuing."
            : "Field Guide is unavailable or unlinked. These answers will stay here until you review them again after reconnecting."}</Note>
          <Details title="Review school answers" summary={result.changes.length}>
            {result.changes.map(c => {
              const q = questions.find(item => item.id === c.key);
              return <Box key={c.key} sx={line}>
                <strong>{c.label}</strong>
                <Box sx={{ color: "#596765" }}>Previously {show(c.before, q)}</Box>
                <Box>Proposed {show(c.after, q)}</Box>
              </Box>;
            })}
          </Details>
        </> : <Note>No school answers will be sent to Field Guide.</Note>}
        {error && <Alert severity="error">{error}</Alert>}
      </Stack>
    </DialogContent>
    <DialogActions>
      <Button disabled={saving} onClick={close}>Keep editing</Button>
      <Button disabled={saving} variant="contained" onClick={confirm}>{saving ? "Saving…" : "Set as main plan"}</Button>
    </DialogActions>
  </Dialog>;
}

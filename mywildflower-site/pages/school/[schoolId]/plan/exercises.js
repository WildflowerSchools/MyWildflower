// The Budget Planning Exercises: Wildflower's questions about enrollment, schedule and staffing, pay, revenue
// and space, answered once. Answers save as you type; the first draft of the annual plan is made from them.
import { useCallback, useEffect, useRef, useState } from "react";
import { useRouter } from "next/router";
import { serverSideTranslations } from "next-i18next/serverSideTranslations";
import { Alert, Box, Chip, MenuItem, Skeleton, TextField } from "@mui/material";
import { Stack, Typography, Button } from "@ui";
import useSchool from "@hooks/useSchool";
import useAuth from "@lib/utils/useAuth";
import { planApi, money } from "@lib/plan";
import { PlanFrame, Panel } from "@components/plan/PlanParts";

export default function Exercises() {
  const router = useRouter();
  const { schoolId } = router.query;
  useAuth("/login");
  const { data: school } = useSchool(schoolId);
  const schoolName = school?.data?.attributes?.name;
  const [d, setD] = useState(null);
  const [answers, setAnswers] = useState({});
  const [section, setSection] = useState("enrollment");
  const [saving, setSaving] = useState("");
  const [error, setError] = useState(null);
  const timer = useRef(null);

  const load = useCallback(async () => {
    if (!schoolId) return;
    try { const r = await planApi.exercises(schoolId); setD(r); setAnswers(r.answers || {}); } catch (e) { setError(e.message); }
  }, [schoolId]);
  useEffect(() => { load(); }, [load]);
  useEffect(() => () => clearTimeout(timer.current), []);

  const set = (id, value) => {
    const next = { ...answers, [id]: value };
    setAnswers(next);
    setSaving("Changes not saved yet…");
    clearTimeout(timer.current);
    timer.current = setTimeout(async () => {
      setSaving("Saving…");
      try { const r = await planApi.saveExercises(schoolId, { answers: next, schoolName }); setD((x) => ({ ...x, preview: r.preview, indoorSquareFeet: r.indoorSquareFeet })); setSaving("Saved"); }
      catch (e) { setSaving(""); setError(`Not saved: ${e.message}`); }
    }, 900);
  };

  const draft = async () => {
    try {
      const first = Number(answers.firstYear);
      const v = await planApi.create({ schoolKey: schoolId, schoolName, from: "exercises", fiscalYear: Number.isInteger(first) && first > 2000 ? first : undefined });
      router.push(`/school/${schoolId}/plan/${v.id}`);
    } catch (e) { setError(e.message); }
  };

  if (!d) return <PlanFrame schoolId={schoolId} tab="/exercises">{error ? <Alert severity="error">{error}</Alert> : <Skeleton height={300} />}</PlanFrame>;
  const kind = String(answers.kind || "").toLowerCase() === "charter" ? "charter" : "independent";
  const s = d.sections.find((x) => x.key === section) || d.sections[0];
  const p = d.preview;

  return (
    <PlanFrame schoolId={schoolId} tab="/exercises">
      {error ? <Alert severity="error" onClose={() => setError(null)}>{error}</Alert> : null}
      <Box sx={{ display: "flex", gap: 1, flexWrap: "wrap", alignItems: "center" }}>
        {d.sections.map((x) => <Chip key={x.key} label={x.title} clickable color={x.key === section ? "primary" : "default"} variant={x.key === section ? "filled" : "outlined"} onClick={() => setSection(x.key)} />)}
        <Box sx={{ ml: "auto" }}><Typography variant="bodySmall" lightened>{saving}</Typography></Box>
      </Box>
      <Panel title={s.title} intro={s.intro}>
        <Stack spacing={2.5}>
          {s.questions.filter((q) => !q.only || q.only === kind).map((q) => <Question key={q.id} q={q} value={answers[q.id]} onChange={(v) => set(q.id, v)} />)}
          {s.key === "facilities" && d.indoorSquareFeet ? <Typography variant="bodySmall">You need about {d.indoorSquareFeet.toLocaleString("en-US")} square feet indoors, counting a quarter more for space licensing doesn't count.</Typography> : null}
        </Stack>
      </Panel>
      <Panel title="Your first year, from these answers" action={<Button small onClick={draft}><Typography variant="bodySmall" bold light>Make my first draft plan</Typography></Button>}>
        <Typography variant="bodyRegular">
          {p.students} students · income {money(p.totalIncome)} · expenses {money(p.totalExpenses)} · net <b style={{ color: p.net < 0 ? "#C2410C" : "#007E77" }}>{money(p.net)}</b>
        </Typography>
        <Box sx={{ mt: 1 }}><Typography variant="bodySmall" lightened>The draft opens in the plan, where you can change anything and check staffing against your state's ratios.</Typography></Box>
      </Panel>
    </PlanFrame>
  );
}

function Question({ q, value, onChange }) {
  const label = <Typography variant="bodyRegular" bold>{q.label}</Typography>;
  const help = q.help ? <Typography variant="bodySmall" lightened>{q.help}</Typography> : null;
  let field;
  if (q.type === "choice") {
    field = <TextField select size="small" value={value ?? ""} onChange={(e) => onChange(e.target.value)} sx={{ maxWidth: 480 }}>{q.options.map((o) => <MenuItem key={o} value={o}>{o}</MenuItem>)}</TextField>;
  } else if (q.type === "years") {
    const v = Array.isArray(value) ? value : [];
    field = (
      <Box sx={{ display: "flex", gap: 1, flexWrap: "wrap" }}>
        {[0, 1, 2, 3, 4, 5, 6].map((i) => (
          <TextField key={i} size="small" type="number" label={`Year ${i + 1}`} value={v[i] ?? ""} sx={{ width: 100 }}
            onChange={(e) => { const n = [...v]; n[i] = e.target.value === "" ? null : Number(e.target.value); onChange(n); }} />
        ))}
      </Box>
    );
  } else if (q.type === "table") {
    const rows = Array.isArray(value) ? value : [];
    const count = Math.max(q.rows || 3, rows.length);
    field = (
      <Stack spacing={1}>
        {Array.from({ length: count }).map((_, r) => (
          <Box key={r} sx={{ display: "flex", gap: 1, flexWrap: "wrap" }}>
            {q.columns.map((c, ci) => (
              <TextField key={c} size="small" label={c} value={rows[r]?.[ci] ?? ""} sx={{ width: ci === 0 ? 220 : 150 }}
                onChange={(e) => { const n = Array.from({ length: count }, (_, i) => [...(rows[i] || [])]); n[r][ci] = e.target.value; onChange(n); }} />
            ))}
          </Box>
        ))}
      </Stack>
    );
  } else if (q.type === "longtext") {
    field = <TextField multiline minRows={2} size="small" fullWidth value={value ?? ""} onChange={(e) => onChange(e.target.value)} />;
  } else if (q.type === "text") {
    field = <TextField size="small" value={value ?? ""} onChange={(e) => onChange(e.target.value)} sx={{ maxWidth: 480 }} fullWidth />;
  } else {
    field = (
      <TextField size="small" type="number" value={value ?? ""} sx={{ width: 180 }}
        InputProps={{ startAdornment: q.type === "money" ? <Box component="span" sx={{ mr: 0.5 }}>$</Box> : undefined, endAdornment: q.type === "percent" ? <Box component="span" sx={{ ml: 0.5 }}>%</Box> : undefined }}
        onChange={(e) => onChange(e.target.value === "" ? null : Number(e.target.value))} />
    );
  }
  return <Stack spacing={0.75}>{label}{help}{field}</Stack>;
}

export async function getServerSideProps({ locale }) {
  return { props: { ...(await serverSideTranslations(locale, ["common"])) } };
}

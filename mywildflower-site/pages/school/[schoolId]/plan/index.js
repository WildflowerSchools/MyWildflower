// A school's annual plans: each school year's versions (drafts are scenarios), what the board approved, and
// where to start a new one: from the planning exercises, from scratch, or as a copy of another.
import { useCallback, useEffect, useState } from "react";
import { useRouter } from "next/router";
import { serverSideTranslations } from "next-i18next/serverSideTranslations";
import { Alert, Box, Checkbox, Chip, MenuItem, Skeleton, TextField } from "@mui/material";
import { Typography, Button, Link } from "@ui";
import useSchool from "@hooks/useSchool";
import useAuth from "@lib/utils/useAuth";
import { planApi, STATUS, fiscalLabel, money, ratioColor, ratioLabel } from "@lib/plan";
import { PlanFrame, Panel } from "@components/plan/PlanParts";

export default function Plans() {
  const router = useRouter();
  const { schoolId } = router.query;
  useAuth("/login");
  const { data: school } = useSchool(schoolId);
  const schoolName = school?.data?.attributes?.name;
  const [data, setData] = useState(null);
  const [error, setError] = useState(null);
  const [year, setYear] = useState(null);
  const [picked, setPicked] = useState([]);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    if (!schoolId) return;
    try {
      const d = await planApi.list(schoolId);
      setData(d);
      setYear((y) => y ?? d.currentFiscalYear + (new Date().getMonth() < 6 ? 1 : 0));
    } catch (e) { setError(e.message); }
  }, [schoolId]);
  useEffect(() => { load(); }, [load]);

  const create = async (from) => {
    setBusy(true); setError(null);
    try {
      const v = await planApi.create({ schoolKey: schoolId, schoolName, fiscalYear: year, from });
      router.push(`/school/${schoolId}/plan/${v.id}`);
    } catch (e) { setError(e.message); setBusy(false); }
  };

  const years = data ? Array.from(new Set(data.versions.map((v) => v.fiscalYear))).sort((a, b) => b - a) : [];
  const yearChoices = data ? Array.from(new Set([data.currentFiscalYear - 1, data.currentFiscalYear, data.currentFiscalYear + 1, data.currentFiscalYear + 2, ...years])).sort() : [];
  const toggle = (id) => setPicked((p) => (p.includes(id) ? p.filter((x) => x !== id) : p.length >= 4 ? p : [...p, id]));

  return (
    <PlanFrame schoolId={schoolId} tab="/">
      {error ? <Alert severity="error" onClose={() => setError(null)}>{error}</Alert> : null}
      <Panel title="Start a plan" intro="Most schools start from the planning exercises: answer the questions once and MyWildflower makes your first draft. Your work saves as you go.">
        <Box sx={{ display: "flex", gap: 1.5, flexWrap: "wrap", alignItems: "center" }}>
          <TextField select size="small" label="School year" value={year ?? ""} onChange={(e) => setYear(Number(e.target.value))} sx={{ width: 160 }}>
            {yearChoices.map((y) => <MenuItem key={y} value={y}>{fiscalLabel(y)}</MenuItem>)}
          </TextField>
          {data?.exercisesStarted ? (
            <Button small disabled={busy} onClick={() => create("exercises")}><Typography variant="bodySmall" bold light>Draft from my planning exercises</Typography></Button>
          ) : (
            <Link href={`/school/${schoolId}/plan/exercises`}><Button small><Typography variant="bodySmall" bold light>Start the planning exercises</Typography></Button></Link>
          )}
          <Button small variant="light" disabled={busy} onClick={() => create("blank")}><Typography variant="bodySmall" bold>Start from scratch</Typography></Button>
        </Box>
      </Panel>

      {!data ? <Skeleton height={160} /> : !data.versions.length ? (
        <Typography variant="bodyRegular" lightened>No plans yet.</Typography>
      ) : years.map((fy) => (
        <Panel key={fy} title={`${fiscalLabel(fy)} school year`}
          action={picked.length >= 2 ? <Link href={`/school/${schoolId}/plan/compare?ids=${picked.join(",")}`}><Button small variant="light"><Typography variant="bodySmall" bold>Compare {picked.length}</Typography></Button></Link> : null}>
          {data.versions.filter((v) => v.fiscalYear === fy).map((v) => (
            <Box key={v.id} sx={{ display: "flex", gap: 1.5, alignItems: "center", py: 1, borderTop: "1px solid #F0F0F0", flexWrap: "wrap" }}>
              <Checkbox size="small" checked={picked.includes(v.id)} onChange={() => toggle(v.id)} inputProps={{ "aria-label": `Compare ${v.name}` }} />
              <Box sx={{ flex: "1 1 220px" }}>
                <Link href={`/school/${schoolId}/plan/${v.id}`}><Typography variant="bodyRegular" bold highlight>{v.name}</Typography></Link>
                <Typography variant="bodySmall" lightened>
                  {v.summary.students} students · net {money(v.summary.net)} · {v.summary.fte} staff (full-time equivalent)
                  {v.revises ? " · a revision" : v.copiedFrom ? " · a scenario" : ""}
                </Typography>
              </Box>
              <Chip size="small" color={ratioColor(v.summary.ratios)} variant="outlined" label={ratioLabel(v.summary.ratios)} />
              {v.tuitionStatus !== "draft" && v.tuitionStatus !== v.status ? <Chip size="small" color={STATUS[v.tuitionStatus].color} label={`Tuition: ${STATUS[v.tuitionStatus].label.toLowerCase()}`} /> : null}
              <Chip size="small" color={STATUS[v.status].color} label={v.status === "approved" && v.approvedOn ? `Approved ${v.approvedOn}` : STATUS[v.status].label} />
            </Box>
          ))}
        </Panel>
      ))}
      {data && data.versions.length > 1 ? <Typography variant="bodySmall" lightened>Tick two to four versions to compare them side by side.</Typography> : null}
    </PlanFrame>
  );
}

export async function getServerSideProps({ locale }) {
  return { props: { ...(await serverSideTranslations(locale, ["common"])) } };
}

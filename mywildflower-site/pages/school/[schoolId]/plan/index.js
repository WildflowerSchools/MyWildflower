// A school's annual plans: each school year's versions (drafts are scenarios), what the board approved, and
// where to start a new one: from the startup plan, from an adopted plan, or from scratch.
import { useEffect, useState } from "react";
import { useRouter } from "next/router";
import { serverSideTranslations } from "next-i18next/serverSideTranslations";
import { Alert, Box, Checkbox, Chip, MenuItem, Skeleton, TextField } from "@mui/material";
import { Stack, Typography, Button, Link } from "@ui";
import useSchool from "@hooks/useSchool";
import useAuth from "@lib/utils/useAuth";
import { planApi, STATUS, money, ratioColor, ratioLabel } from "@lib/plan";
import { PlanFrame, Panel } from "@components/plan/PlanParts";

export default function Plans() {
  const router = useRouter();
  const { schoolId, year: selected } = router.query;
  useAuth("/login");
  const { data: school } = useSchool(schoolId);
  const schoolName = school?.data?.attributes?.name;
  const [data, setData] = useState(null);
  const [error, setError] = useState(null);
  const [year, setYear] = useState(null);
  const [picked, setPicked] = useState([]);
  const [busy, setBusy] = useState(false);
  const [fromAdopted, setFromAdopted] = useState(null);

  useEffect(() => {
    if (!schoolId) return;
    let current = true;
    setData(null); setError(null); setFromAdopted(null); setPicked([]);
    planApi.list(schoolId).then(d => {
      if (!current) return;
      setData(d);
      const suggested = Math.max(d.firstYear ?? d.currentFiscalYear, d.currentFiscalYear);
      setYear(Number.isInteger(+selected) && selected >= 2000 && selected <= 2100 ? +selected : suggested);
    }).catch(e => { if (current) setError(e.message); });
    return () => { current = false; };
  }, [schoolId, selected]);

  const create = async (from) => {
    setBusy(true); setError(null);
    try {
      const v = await planApi.create({ schoolKey: schoolId, schoolName, fiscalYear: year, from, expectedUpdatedAt: data.sourceUpdatedAt, revision: data.versions.find(v => v.id === from)?.revision });
      router.push(`/school/${schoolId}/plan/${v.id}`);
    } catch (e) { setError(e.message); setBusy(false); }
  };

  const years = data ? Array.from(new Set(data.versions.map((v) => v.fiscalYear))).sort((a, b) => b - a) : [];
  const outlookYears = data?.firstYear ? Array.from({ length: 5 }, (_, n) => data.firstYear + n) : [];
  const yearChoices = data ? Array.from(new Set([data.currentFiscalYear - 1, data.currentFiscalYear, data.currentFiscalYear + 1, data.currentFiscalYear + 2, ...outlookYears, ...(year ? [year] : []), ...years])).sort() : [];
  // Most recent ratification first.
  const adoptedPlans = data ? [...data.versions].filter((v) => v.status === "approved").sort((a, b) => b.fiscalYear - a.fiscalYear) : [];
  const toggle = (id) => setPicked((p) => (p.includes(id) ? p.filter((x) => x !== id) : p.length >= 4 ? p : [...p, id]));

  return (
    <PlanFrame schoolId={schoolId} tab="plans">
      {error ? <Alert severity="error" onClose={() => setError(null)}>{error}</Alert> : null}
      {data?.canChange ? <Panel title="Start an annual plan" intro="Choose a fiscal year and a starting point. When the year is in your saved outlook, the draft keeps a copy of the assumptions and projections.">
        <Stack spacing={2}>
          <TextField select size="small" label="Year starting in" value={year ?? ""} onChange={(e) => setYear(Number(e.target.value))} sx={{ width: 160 }}>
            {yearChoices.map((y) => <MenuItem key={y} value={y}>{y}</MenuItem>)}
          </TextField>
          <Box sx={{ display: "grid", gridTemplateColumns: { xs: "1fr", md: "repeat(3, 1fr)" }, gap: 1.5 }}>
            <Start title="From the five-year plan" text="Use the saved projection for this year, including staffing, tuition and rent.">
              {outlookYears.includes(year) ? (
                <Button small disabled={busy} onClick={() => create("exercises")}><Typography variant="bodySmall" bold light>Use this year’s projection</Typography></Button>
              ) : (
                <Link href={`/school/${schoolId}/profile`}><Typography variant="bodySmall" bold>Save a five-year plan that includes this year</Typography></Link>
              )}
            </Start>
            <Start title="From an adopted plan" text="Copy the annual lines and review the amounts and dates for this year.">
              {adoptedPlans.length ? (
                <Stack spacing={1}>
                  <TextField select size="small" label="Adopted plan" value={fromAdopted ?? adoptedPlans[0].id} onChange={(e) => setFromAdopted(e.target.value)}>
                    {adoptedPlans.map((v) => <MenuItem key={v.id} value={v.id}>{v.fiscalLabel}: {v.name}</MenuItem>)}
                  </TextField>
                  <Button small disabled={busy} onClick={() => create(fromAdopted ?? adoptedPlans[0].id)}><Typography variant="bodySmall" bold light>Start from this plan</Typography></Button>
                </Stack>
              ) : (
                <Typography variant="bodySmall" lightened>No adopted plans yet.</Typography>
              )}
            </Start>
            <Start title="From scratch" text="A blank plan, for a year that is very different.">
              <Button small variant="light" disabled={busy} onClick={() => create("blank")}><Typography variant="bodySmall" bold>Start from scratch</Typography></Button>
            </Start>
          </Box>
        </Stack>
      </Panel> : null}

      {!data ? <Skeleton height={160} /> : !data.versions.length ? (
        <Typography variant="bodyRegular" lightened>No plans yet.</Typography>
      ) : years.map((fy) => (
        <Panel key={fy} title={`Fiscal year starting in ${fy}`}
          action={picked.length >= 2 ? <Link href={`/school/${schoolId}/plan/compare?ids=${picked.join(",")}`}><Button small variant="light"><Typography variant="bodySmall" bold>Compare {picked.length}</Typography></Button></Link> : null}>
          {data.versions.filter((v) => v.fiscalYear === fy).map((v) => (
            <Box key={v.id} sx={{ display: "flex", gap: 1.5, alignItems: "center", py: 1, borderTop: "1px solid #F0F0F0", flexWrap: "wrap" }}>
              <Checkbox disabled={picked.length >= 4 && !picked.includes(v.id)} size="small" checked={picked.includes(v.id)} onChange={() => toggle(v.id)} inputProps={{ "aria-label": `Compare ${v.name}` }} />
              <Box sx={{ flex: "1 1 220px" }}>
                <Link href={`/school/${schoolId}/plan/${v.id}`}><Typography variant="bodyRegular" bold highlight>{v.name}</Typography></Link>
                <Typography variant="bodySmall" lightened>
                  {v.summary.students} students · net {money(v.summary.net)} · {v.summary.fte} staff (full-time equivalent)
                  {v.wholePlan ? " · complete plan" : v.status !== "draft" || v.tuitionStatus !== "draft" ? " · earlier decision or proposal" : ""}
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

const Start = ({ title, text, children }) => (
  <Box sx={{ border: "1px solid #E5E5E5", borderRadius: 2, p: 2, display: "flex", flexDirection: "column", gap: 1, minWidth: 0 }}>
    <Typography variant="bodyRegular" bold>{title}</Typography>
    <Typography variant="bodySmall" lightened>{text}</Typography>
    <Box sx={{ mt: "auto", pt: 0.5 }}>{children}</Box>
  </Box>
);

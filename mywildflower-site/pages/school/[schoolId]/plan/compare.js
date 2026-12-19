// Two to four versions of a school's annual plan side by side: enrollment, tuition, staffing and ratios, and
// every budget line, so the school can choose the scenario to take to its board.
import { useEffect, useState } from "react";
import { useRouter } from "next/router";
import { serverSideTranslations } from "next-i18next/serverSideTranslations";
import { Alert, Box, Chip, Skeleton, Table, TableBody, TableCell, TableHead, TableRow } from "@mui/material";
import { Typography, Link } from "@ui";
import useAuth from "@lib/utils/useAuth";
import { planApi, STATUS, money, ratioColor, ratioLabel } from "@lib/plan";
import { PlanFrame, Panel } from "@components/plan/PlanParts";

export default function Compare() {
  const router = useRouter();
  const { schoolId, ids } = router.query;
  useAuth("/login");
  const [d, setD] = useState(null);
  const [error, setError] = useState(null);
  useEffect(() => {
    let current = true;
    setD(null); setError(null);
    if (!ids || !schoolId) return;
    planApi.compare(String(ids).split(",")).then((data) => {
      if (!current) return;
      if (data.versions.some((v) => v.schoolKey !== schoolId)) setError("Choose versions from this school.");
      else setD(data);
    }).catch((e) => { if (current) setError(e.message); });
    return () => { current = false; };
  }, [ids, schoolId]);

  if (!ids) {
    return (
      <PlanFrame schoolId={schoolId} tab="plans">
        <Typography variant="bodyRegular">In <Link href={`/school/${schoolId}/plan`}>Versions</Link>, select two to four plans, then choose Compare.</Typography>
      </PlanFrame>
    );
  }
  if (!d) return <PlanFrame schoolId={schoolId} tab="plans">{error ? <Alert severity="error">{error}</Alert> : <Skeleton height={300} />}</PlanFrame>;

  const vs = d.versions;
  const names = (list) => Array.from(new Set(vs.flatMap((v) => v.computed[list].map((l) => l.name))));
  const amount = (v, list, name) => v.computed[list].reduce((sum, l) => sum + (l.name === name ? l.amount : 0), 0);
  const rateLabel = (r) => [r.program, r.option].filter(Boolean).join(" · ") || "Tuition";
  const rates = Array.from(new Set(vs.flatMap((v) => v.inputs.tuition.rates.map(rateLabel))));
  const forecastYears = Array.from(new Set(vs.flatMap((v) => v.outlook?.years.map((y) => y.fiscalYear) ?? []))).sort();
  // "Highest projected net" is said only when it means something: one version is ahead, it is not a deficit, and
  // the checks found nothing to look at in it. A star used to reward whichever plan counted the most uncertain money.
  const top = Math.max(...vs.map((v) => v.summary.net));
  const leaders = vs.filter((v) => v.summary.net === top);
  const best = vs.length > 1 && leaders.length === 1 && top > 0 && !leaders[0].summary.warnings ? leaders[0].id : null;
  const row = (label, f, opts = {}) => (
    <TableRow key={opts.key ?? label}>
      <TableCell sx={{ fontWeight: opts.bold ? 700 : 400 }}>{label}</TableCell>
      {vs.map((v) => <TableCell key={v.id} align="right" sx={{ fontWeight: opts.bold ? 700 : 400 }}>{f(v)}</TableCell>)}
    </TableRow>
  );

  return (
    <PlanFrame schoolId={schoolId} tab="plans">
      <Panel title="Side by side">
        <Box sx={{ overflowX: "auto" }}>
          <Table size="small">
            <TableHead>
              <TableRow>
                <TableCell />
                {vs.map((v) => (
                  <TableCell key={v.id} align="right">
                    <Link href={`/school/${schoolId}/plan/${v.id}`}><Typography variant="bodySmall" bold highlight>{v.name}</Typography></Link>
                    <Typography variant="bodyMini" lightened>{v.fiscalLabel} · {STATUS[v.status].label}</Typography>
                  </TableCell>
                ))}
              </TableRow>
            </TableHead>
            <TableBody>
              {row("Students", (v) => `${v.summary.students}${v.summary.seats ? ` of ${v.summary.seats}` : ""}`)}
              {rates.map((label) => row(label, (v) => v.inputs.tuition.rates.filter((r) => rateLabel(r) === label).map((r) => money(r.annual)).join(", ") || "—", { key: `rate-${label}` }))}
              {row("Flexible tuition mix", (v) => `${v.inputs.tuition.mix.full} / ${v.inputs.tuition.mix.moderate} / ${v.inputs.tuition.mix.reduced}`)}
              {row("Staff (full-time equivalent)", (v) => v.summary.fte)}
              {row("Hours open", (v) => v.computed.coverage.hoursOpen)}
              {row("Ratios", (v) => <Chip size="small" color={ratioColor(v.summary.ratios)} variant="outlined" label={ratioLabel(v.summary.ratios)} />)}
              <TableRow><TableCell colSpan={vs.length + 1}><Typography variant="bodySmall" bold>Income</Typography></TableCell></TableRow>
              {names("income").map((n) => row(n, (v) => money(amount(v, "income", n)), { key: `income-${n}` }))}
              {row("Total income", (v) => money(v.summary.totalIncome), { bold: true })}
              <TableRow><TableCell colSpan={vs.length + 1}><Typography variant="bodySmall" bold>Expenses</Typography></TableCell></TableRow>
              {names("expenses").map((n) => row(n, (v) => money(amount(v, "expenses", n)), { key: `expenses-${n}` }))}
              {row("Total expenses", (v) => money(v.summary.totalExpenses), { bold: true })}
              {row("Net", (v) => <span style={{ color: v.summary.net < 0 ? "#C2410C" : "#007E77" }}>{money(v.summary.net)}{v.id === best ? <span style={{ fontWeight: 400, color: "#6B6B6B" }}> · highest projected net</span> : null}</span>, { bold: true })}
              {row("Staff share of expenses", (v) => `${v.summary.personnelShare}%`)}
              {row("Per student: income", (v) => money(v.computed.perStudent.income))}
              {row("Per student: expenses", (v) => money(v.computed.perStudent.expenses))}
              {row("Things to look at", (v) => (v.summary.warnings ? <span style={{ color: "#C2410C" }}>{v.computed.warnings.join(" ")}</span> : "None found by the checks"))}
              {forecastYears.length ? <>
                <TableRow><TableCell colSpan={vs.length + 1}><Typography variant="bodySmall" bold>Five-year outlook · annual net</Typography></TableCell></TableRow>
                {forecastYears.map((fy) => row(`Year starting in ${fy}`, (v) => {
                  const year = v.outlook?.years.find((y) => y.fiscalYear === fy);
                  return year ? money(year.net) : "—";
                }))}
              </> : null}
            </TableBody>
          </Table>
        </Box>
      </Panel>
      <Typography variant="bodySmall" lightened>Open a version and choose Board review to see the full proposal.</Typography>
    </PlanFrame>
  );
}

export async function getServerSideProps({ locale }) {
  return { props: { ...(await serverSideTranslations(locale, ["common"])) } };
}

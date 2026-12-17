// Two to four versions of a school's annual plan side by side: enrollment, tuition, staffing and ratios, and
// every budget line, so the school can choose the scenario to take to its board.
import { useEffect, useState } from "react";
import { useRouter } from "next/router";
import { serverSideTranslations } from "next-i18next/serverSideTranslations";
import { Alert, Box, Chip, Skeleton, Table, TableBody, TableCell, TableHead, TableRow } from "@mui/material";
import { Typography, Link } from "@ui";
import useAuth from "@lib/utils/useAuth";
import { planApi, STATUS, money, ratioColor, ratioLabel, fiscalLabel } from "@lib/plan";
import { PlanFrame, Panel } from "@components/plan/PlanParts";

export default function Compare() {
  const router = useRouter();
  const { schoolId, ids } = router.query;
  useAuth("/login");
  const [d, setD] = useState(null);
  const [error, setError] = useState(null);
  useEffect(() => {
    if (!ids) return;
    planApi.compare(String(ids).split(",")).then(setD).catch((e) => setError(e.message));
  }, [ids]);

  if (!ids) {
    return (
      <PlanFrame schoolId={schoolId} tab="/compare">
        <Typography variant="bodyRegular">On <Link href={`/school/${schoolId}/plan`}>Plans and scenarios</Link>, tick two to four versions, then choose Compare.</Typography>
      </PlanFrame>
    );
  }
  if (!d) return <PlanFrame schoolId={schoolId} tab="/compare">{error ? <Alert severity="error">{error}</Alert> : <Skeleton height={300} />}</PlanFrame>;

  const vs = d.versions;
  const names = (list) => Array.from(new Set(vs.flatMap((v) => v.computed[list].map((l) => l.name))));
  const amount = (v, list, name) => v.computed[list].find((l) => l.name === name)?.amount ?? 0;
  // "Highest projected net" is said only when it means something: one version is ahead, it is not a deficit, and
  // the checks found nothing to look at in it. A star used to reward whichever plan counted the most uncertain money.
  const top = Math.max(...vs.map((v) => v.summary.net));
  const leaders = vs.filter((v) => v.summary.net === top);
  const best = vs.length > 1 && leaders.length === 1 && top > 0 && !leaders[0].summary.warnings ? leaders[0].id : null;
  const row = (label, f, opts = {}) => (
    <TableRow key={label}>
      <TableCell sx={{ fontWeight: opts.bold ? 700 : 400 }}>{label}</TableCell>
      {vs.map((v) => <TableCell key={v.id} align="right" sx={{ fontWeight: opts.bold ? 700 : 400 }}>{f(v)}</TableCell>)}
    </TableRow>
  );

  return (
    <PlanFrame schoolId={schoolId} tab="/compare">
      <Panel title="Side by side">
        <Box sx={{ overflowX: "auto" }}>
          <Table size="small">
            <TableHead>
              <TableRow>
                <TableCell />
                {vs.map((v) => (
                  <TableCell key={v.id} align="right">
                    <Link href={`/school/${schoolId}/plan/${v.id}`}><Typography variant="bodySmall" bold highlight>{v.name}</Typography></Link>
                    <Typography variant="bodyMini" lightened>{fiscalLabel(v.fiscalYear)} · {STATUS[v.status].label}</Typography>
                  </TableCell>
                ))}
              </TableRow>
            </TableHead>
            <TableBody>
              {row("Students", (v) => `${v.summary.students}${v.summary.seats ? ` of ${v.summary.seats}` : ""}`)}
              {row("Tuition (first rate)", (v) => money(v.inputs.tuition.rates[0]?.annual ?? 0))}
              {row("Flexible tuition mix", (v) => `${v.inputs.tuition.mix.full} / ${v.inputs.tuition.mix.moderate} / ${v.inputs.tuition.mix.reduced}`)}
              {row("Staff (full-time equivalent)", (v) => v.summary.fte)}
              {row("Hours open", (v) => v.computed.coverage.hoursOpen)}
              {row("Ratios", (v) => <Chip size="small" color={ratioColor(v.summary.ratios)} variant="outlined" label={ratioLabel(v.summary.ratios)} />)}
              <TableRow><TableCell colSpan={vs.length + 1}><Typography variant="bodySmall" bold>Income</Typography></TableCell></TableRow>
              {names("income").map((n) => row(n, (v) => money(amount(v, "income", n))))}
              {row("Total income", (v) => money(v.summary.totalIncome), { bold: true })}
              <TableRow><TableCell colSpan={vs.length + 1}><Typography variant="bodySmall" bold>Expenses</Typography></TableCell></TableRow>
              {names("expenses").map((n) => row(n, (v) => money(amount(v, "expenses", n))))}
              {row("Total expenses", (v) => money(v.summary.totalExpenses), { bold: true })}
              {row("Net", (v) => <span style={{ color: v.summary.net < 0 ? "#C2410C" : "#007E77" }}>{money(v.summary.net)}{v.id === best ? <span style={{ fontWeight: 400, color: "#6B6B6B" }}> · highest projected net</span> : null}</span>, { bold: true })}
              {row("Staff share of expenses", (v) => `${v.summary.personnelShare}%`)}
              {row("Per student: income", (v) => money(v.computed.perStudent.income))}
              {row("Per student: expenses", (v) => money(v.computed.perStudent.expenses))}
              {row("Things to look at", (v) => (v.summary.warnings ? <span style={{ color: "#C2410C" }}>{v.computed.warnings.join(" ")}</span> : "None found by the checks"))}
            </TableBody>
          </Table>
        </Box>
      </Panel>
      <Typography variant="bodySmall" lightened>Open the scenario you choose and send it to your board from its Approval part.</Typography>
    </PlanFrame>
  );
}

export async function getServerSideProps({ locale }) {
  return { props: { ...(await serverSideTranslations(locale, ["common"])) } };
}

import { useEffect, useState } from "react";
import { Box, Stack, Typography, Link } from "@mui/material";
import { financeApi } from "@lib/finance";
import { money } from "@lib/plan";
import { Action, Details, Note } from "./AssumptionsFields";
import { CashCheck } from "./CashPath";
import { Panel } from "./PlanParts";

const table = {
  width: "100%", borderCollapse: "collapse", fontVariantNumeric: "tabular-nums", fontSize: 14,
  "& td, & th": { p: 1.1, textAlign: "right", whiteSpace: "nowrap", borderBottom: "1px solid #E9EEEE" },
  "& tr > :first-child": { position: "sticky", left: 0, bgcolor: "white", textAlign: "left",
    whiteSpace: "normal", minWidth: 126, maxWidth: 216, fontWeight: 500 },
  "& tr:last-child > *": { border: 0 },
};

export function FiveYears({ plan, cash, adopted, vision }) {
  const [expanded, setExpanded] = useState(false);
  const original = y => adopted.find(a => a.fiscalYear === y.fiscalYear)?.plan?.totals;
  const compare = plan.years.some(original);
  const openingKnown = vision.cash.openingCash != null;
  function row(title, get, format = money, emphasized = false) {
    return <Box component="tr" sx={emphasized ? { "& > *": { bgcolor: "#EBF7F5 !important", fontWeight: "600 !important" } } : {}}>
      <th scope="row">{title}</th>
      {plan.years.map((y, i) => {
        const value = get(y, cash.years[i]);
        return <Box key={y.label} component="td" sx={{ color: value < 0 ? "#953C14" : "inherit" }}>
          {value == null ? "—" : format(value)}
        </Box>;
      })}
    </Box>;
  }
  return <Panel title="Your path over five years"
    action={<Action aria-expanded={expanded} onClick={() => setExpanded(!expanded)}>{expanded ? "Show totals" : "Show breakdown"}</Action>}>
    <Box sx={{ overflowX: "auto" }} tabIndex={0} role="region" aria-label="Five-year estimates">
      <Box component="table" sx={table}>
        <thead><tr><th scope="col">School year</th>{plan.years.map(y => <th scope="col" key={y.label}>{y.label}</th>)}</tr></thead>
        <tbody>
          {row("Children enrolled", y => y.students, String)}
          {compare && row("Ratified enrollment", y => original(y)?.students, String)}
          {expanded && row("Planned places", y => y.seats, String)}
          {expanded && row("Family tuition", y => y.tuition)}
          {expanded && row("Public funding", y => y.publicFunding)}
          {expanded && row("Fees and other income", y => y.fees + y.otherIncome)}
          {row("Total income", y => y.totalIncome)}
          {expanded && row("Staff and employer costs", y => y.personnel)}
          {expanded && row("Space", y => y.facility)}
          {expanded && row("Other costs", y => y.otherExpenses - (y.membership || 0) - (y.interest || 0))}
          {expanded && row("Wildflower membership", y => y.membership)}
          {expanded && row("Loan interest", y => y.interest)}
          {expanded && row("Before opening", y => y.startup)}
          {row("Total expenses", y => y.totalExpenses)}
          {row("Income less expenses", y => y.net)}
          {compare && row("Ratified income less expenses", y => original(y)?.net)}
          {expanded && row("Loan received, less fees", y => (y.draw || 0) - (y.loanFee || 0))}
          {expanded && row("Principal repaid", y => y.principal)}
          {expanded && row("Deposit paid", y => y.deposit)}
          {expanded && row("Payment timing", (y, c) => c.cashChange - y.net - (y.draw || 0) + (y.loanFee || 0) + (y.principal || 0) + y.deposit)}
          {row("Annual change in cash", (_, c) => c.cashChange, money, true)}
          {row("Lowest month-end cash", (_, c) => c.low)}
          {row("Ending cash", (_, c) => c.closing)}
          {cash.tentative && row("Ending cash without borrowing", (_, c) => c.months[11].withoutLoan)}
        </tbody>
      </Box>
    </Box>
    {cash.tentative && <Note warning>The loan is still tentative. Compare balances without its proceeds, fees or repayments.</Note>}
    {!openingKnown && <Note>Cash starts at $0 until you enter the opening balance.</Note>}
    {!!plan.missing.length && <Note warning>Estimates still need {plan.missing.join(", ")}.</Note>}
    {!!plan.checks.length && <Details title="Review the assumptions" summary={plan.checks.length}>
      {plan.checks.map((check, index) => <Note key={index} warning>{check}</Note>)}
    </Details>}
  </Panel>;
}

export function PlanGuide({ plan, vision, cash, onSection, live, schoolId, baseline }) {
  const goal = plan.years[4];
  const flow = cash.years[4].cashChange;
  const [finance, setFinance] = useState(null);
  useEffect(() => {
    let current = true;
    if (live) financeApi.summary(schoolId).then(r => {
      if (current) setFinance(r);
    }, () => { if (current) setFinance({}); });
    return () => { current = false; };
  }, [schoolId, live]);
  const qb = finance?.quickbooks;
  return <Stack spacing={1.5}>
    <Box sx={{ bgcolor: "#F1F9F8", color: "#144540", border: "1px solid #D3E9E7", p: 2.25, borderRadius: 2 }}>
      <Typography variant="subtitle1" component="h2" fontWeight={600}>Steady state vision (Year 5)</Typography>
      <Typography variant="body2" sx={{ mt: .75 }}>{goal.students} children enrolled across {goal.seats} planned places in {goal.label}.</Typography>
      <Typography variant="body2" sx={{ mt: 1 }}>
        {plan.missing.length ? "Cash flow is incomplete until you add " + plan.missing.join(", ") + "." :
          flow === 0 ? "The plan breaks even on cash." :
            <>The plan runs a {flow > 0 ? "positive" : "negative"} cash flow of <strong>{money(Math.abs(flow))}</strong> that year.</>}
      </Typography>
    </Box>
    {baseline && <Box aria-live="polite" sx={{ px: 1 }}>
      <Typography variant="subtitle2" component="h3" fontWeight={600}>Compared with {baseline.hasMain ? "the main plan" : "starting estimates"}</Typography>
      {[[0,"First-year low","low"], [4,"Year 5 cash flow","cashChange"]].map(([index, label, key]) => {
        const delta = cash.years[index][key] - baseline.cash.years[index][key];
        return <Note key={key} warning={delta < 0}>{label} · {Math.abs(delta) < .005 ? "unchanged" : money(Math.abs(delta)) + (delta < 0 ? " lower" : " higher")}</Note>;
      })}
    </Box>}
    <CashCheck cash={cash} onSection={onSection} />
    <Details title="Starting assumptions">
      <Note>Amounts start in {vision.firstYear} dollars. Each year, full tuition changes by {vision.tuitionGrowth}%, pay by {vision.wageGrowth}% and estimated rent by {vision.rentGrowth}%.</Note>
      <Note>For missing amounts we start with sample pay of $45,000 for one lead and $27,000 for one assistant, 20% employer costs and $28 per square foot in yearly base rent. Replace these examples with local figures.</Note>
      <Note>Check the starting estimates against local tuition, pay, lease terms and licensing rules. Applied property terms take precedence over rent estimates.</Note>
      <Action onClick={() => onSection("journey")}>School type and journey answers</Action>
    </Details>
    {live && <Details title="What we’re learning">
      {!finance ? <Note>Checking Finance…</Note> : qb?.cash && qb?.asOf ?
        <Note>Finance reports {money(qb.cash.total)} in cash as of {String(qb.asOf).slice(0, 10)}. Review restricted money and pending payments before using this as your available balance.</Note> :
        <Note>There’s no verified cash balance here yet. Check Finance for the latest books.</Note>}
      <Link href={`/school/${schoolId}/finance`}>Review actuals and the live forecast</Link>
      <Link href={`/school/${schoolId}/families`}>Check enrollment with Families</Link>
    </Details>}
  </Stack>;
}

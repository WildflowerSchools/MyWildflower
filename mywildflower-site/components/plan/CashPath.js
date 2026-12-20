import { Fragment, useEffect, useState } from "react";
import { Box, Button, MenuItem, Stack, TextField, Typography } from "@mui/material";
import { Action, Amount, DataTable, Details, Fields, Note, dollars } from "./AssumptionsFields";
import { PlanSection } from "./PlanSection";

const months = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];

// The sidebar and monthly view use the same projection returned by the server.
export function CashCheck({ cash, onSection }) {
  const insight = cash?.insights?.[0];
  if (!insight) return null;
  return <Box component="aside" sx={{ bgcolor: "#EFF7F5", borderRadius: 2, p: 2, overflowWrap: "anywhere" }}>
    <Typography component="h3" sx={{ fontWeight: 600, mb: 0.5 }}>{insight.title}</Typography>
    <Note>{insight.detail}</Note>
    {onSection && <Action onClick={() => onSection(insight.section)}>{insight.action} →</Action>}
  </Box>;
}

function Timing({ vision, cash, disabled, onChange }) {
  const values = vision.cash;
  const set = (key, value) => onChange({ cash: { ...values, [key]: value } });
  function field(key, label, clear, props = {}) {
    return <Amount label={label} value={values[key]} disabled={disabled} max={1e9}
      onChange={value => set(key, value)} onClear={() => set(key, clear)} {...props} />;
  }
  function month(key, label, suggested) {
    return <TextField select fullWidth label={label} size="small" value={values[key] ?? "suggested"}
      disabled={disabled} onChange={event => set(key, event.target.value === "suggested" ? null : event.target.value)}>
      {suggested && <MenuItem value="suggested">Suggested · {months[suggested - 1]}</MenuItem>}
      {months.map((name, i) => <MenuItem key={name} value={i + 1}>{name}</MenuItem>)}
    </TextField>;
  }
  return <Details title="Opening cash and payment dates" summary={values.openingCash === null ? "Check starting balance" : dollars(values.openingCash)}>
    <Fields>
      {field("openingCash", "Usable cash at the start ($)", null, { min: -1e9 })}
      {field("reserve", "Month-end reserve goal ($)", 0)}
    </Fields>
    <Note>Exclude restricted money and the proposed loan. Leave costs in the plan if they still need to be paid.</Note>
    <Fields>
      {month("fiscalStartMonth", "First fiscal month")}
      {month("serviceStartMonth", "First teaching month", cash.suggestedStart)}
      {field("serviceMonths", "Teaching months per year", null, { whole: true, min: 1, max: 12,
        hint: values.serviceMonths === null ? "Using " + cash.serviceMonths + " from the classroom calendar" : "Clear to use the classroom calendar" })}
      {field("publicLagMonths", "Months until public funds clear", 0, { whole: true, max: 12 })}
      {field("familyPrepayment", "First-year tuition paid up front ($)", 0)}
      {field("debitBeforeReceipts", "Monthly debit before receipts ($)", null, {
        hint: "Leave blank to check payroll, then payroll plus rent, before receipts. Enter 0 to skip." })}
    </Fields>
    {values.familyPrepayment > cash.years[0].prepayment && <Note warning>Only {dollars(cash.years[0].prepayment)} fits this year’s family tuition. Check the excess before relying on it.</Note>}
    <Note>Confirm the fiscal start with Finance. The school uses one collection calendar, suggested from the longest classroom year.
      Teaching months repeat annually, including across a fiscal boundary. Moving these dates redistributes the same annual tuition.
      If teaching is lost, revise the annual amount too.</Note>
    <Note>The first month includes startup costs, deposits, any loan draw and prepayment. The prepayment covers later bills once.
      Other costs are spread over the year. Payroll follows the pay months. Separate summer costs and fees fall outside the term when possible.
      A landlord reimbursement is estimated in the final month.</Note>
  </Details>;
}

function Breakdown({ row }) {
  const lines = [
    ["Opening cash", row.opening], ["Family tuition received", row.familyReceived],
    ["Public receipts", row.publicReceived], ["Other program fees", row.fees],
    ["Other income", row.otherIncome], ["Loan proceeds", row.draw], ["Landlord reimbursement", row.reimbursement],
    ["Payroll and benefits", -row.payroll], ["Space", -row.facility], ["Other costs", -row.other],
    ["Membership", -row.dues], ["Startup costs", -row.startup], ["Refundable deposit", -row.deposit],
    ["Work awaiting reimbursement", -row.work], ["Loan fee", -row.loanFee],
    ["Loan principal", -row.principal], ["Interest", -row.interest], ["Closing cash", row.closing],
  ];
  return <Box sx={{ bgcolor: "#F7FAF9", p: 1.5, borderRadius: 1 }}>
    <DataTable title={"Cash detail for " + row.label} labels={[row.label, "Cash effect"]}
      rows={lines.filter(([, amount], index) => amount || index === 0 || index === lines.length - 1)
        .map(([label, amount]) => [label, dollars(amount)])} />
    <Box sx={{ mt: 1 }}>
      <Note>Tuition earned {dollars(row.familyEarned)} · Advance left {dollars(row.advance)}</Note>
      <Note>Public funding earned {dollars(row.publicEarned)} · Awaiting payment {dollars(row.pending)}</Note>
      {row.debt > 0 && <Note>Loan balance {dollars(row.debt)}</Note>}
      {row.debitGap > 0 && <Note warning>Gap if {dollars(row.earlyDebit)} clears first · {dollars(row.debitGap)}</Note>}
    </Box>
  </Box>;
}

function Monthly({ year, reserve }) {
  const [selected, select] = useState(null);
  return <Stack spacing={1}>
    <Note>Choose a month to see its bills and receipts.</Note>
    <Box sx={{ overflowX: "auto", maxWidth: "100%" }} tabIndex={0} role="region" aria-label={"Monthly cash for " + year.label}>
      <Box component="table" sx={{
        width: "100%", borderCollapse: "collapse", fontVariantNumeric: "tabular-nums", fontSize: 14,
        "& > * > tr > :is(th, td)": { p: 0.75, borderBottom: "1px solid #E5E5E5", textAlign: "right", whiteSpace: "nowrap" },
        "& > * > tr > :first-child": { whiteSpace: "normal", textAlign: "left" },
      }}>
        <thead><tr>{["Month", "Cash in", "Cash out", "End cash"].map(title => <th key={title} scope="col">{title}</th>)}</tr></thead>
        <tbody>{year.months.map((m, i) => <Fragment key={m.label}>
          <tr>
            <th scope="row"><Button type="button" size="small" aria-expanded={selected === i}
              sx={{ color: "#006862", textTransform: "none", fontWeight: 600, p: 0.5, textAlign: "left", bgcolor: selected === i ? "#D9F1EE" : undefined }}
              onClick={() => select(selected === i ? null : i)}>{m.label}</Button></th>
            <td>{dollars(m.receipts)}</td><td>{dollars(m.payments)}</td>
            <td style={{ fontWeight: 600, color: m.closing < reserve ? "#8A390A" : "inherit" }}>
              {dollars(m.closing)}{m.closing < reserve ? " *" : ""}
            </td>
          </tr>
          {selected === i && <tr><td colSpan={4}><Breakdown row={m} /></td></tr>}
        </Fragment>)}</tbody>
      </Box>
    </Box>
    {year.firstTight && <Note warning>* Below the month-end goal of {dollars(reserve)}</Note>}
  </Stack>;
}

function CashChange({ year }) {
  const lines = [
    ["Income less expenses", year.net],
    ["Unconfirmed fundraising", -year.unconfirmedIncome],
    ["Change from public payment timing", year.claimTiming],
    ["Loan proceeds", year.draw],
    ["Loan fee", -year.loanFee],
    ["Principal paid", -year.principal],
    ["Refundable deposit", -year.deposit],
    ["Annual cash change", year.cashChange],
  ];
  return <Details title="From annual result to cash">
    <DataTable title="How the operating result becomes cash" labels={["Item", "Amount"]}
      rows={lines.filter(([, amount], index) => amount || index === 0 || index === lines.length - 1)
        .map(([label, amount]) => [label, dollars(amount)])} />
    {year.debt > 0 && <Note>Principal left at year end · {dollars(year.debt)}</Note>}
  </Details>;
}

function LateStart({ test }) {
  const risk = test.enrollment;
  if (!risk) return null;
  const { short, longer, combined, students } = risk;
  const example = combined || longer;
  const { low } = example;
  const trials = [
    ["One month", short],
    ...(longer.months.length > 1 ? [[longer.months.length + " months", longer]] : []),
    ...(combined ? [["Same start and public funds one month later", combined]] : []),
  ];
  return <Details title="What if one child starts late?" summary={example.firstNegative
    ? "Cash could go negative in " + example.firstNegative : example.gap ? dollars(example.gap) + " below goal" : "Reserve holds"}>
    <Stack spacing={1}>
      <Note>One of the {students} children expected in the first year starts later. We use average funding per child, hold costs fixed and assume no catch-up billing.</Note>
      <DataTable title="Compare later starts" labels={["Delay", "Lowest cash", "When", "Months below goal"]}
        rows={trials.map(([label,t]) => [label, dollars(t.low.closing), t.low.label, t.below])} />
      <Typography>{risk.prompt}</Typography>
      <Details title="See the calculation" summary={risk.rule}>
        <Note>For {example.months.join(", ")}, divide each month's tuition and public funding by {students}. Across these months the school earns {dollars(example.familyLoss)} less from families and {dollars(example.claimLoss)} less from public funding.</Note>
        <Note>In the last example, {low.label} starts from the planned month-end balance of {dollars(low.planned)}. Subtract {dollars(low.missed)} for missing receipts due by then and {dollars(low.waiting)} for the scheduled public payment pushed back a month. That leaves {dollars(low.closing)}.</Note>
        <Note>This tests monthly cash only. Update enrollment in the plan to recalculate staffing, membership fees and future years.</Note>
      </Details>
    </Stack>
  </Details>;
}

function CompareCash({ test }) {
  if (!test) return null;
  const { base, delayed } = test;
  const change = n => n === 0 ? "unchanged" : dollars(Math.abs(n)) + (n > 0 ? " higher" : " lower");
  return <Details title="Across the full plan" summary={test.severity}>
    <Stack spacing={1}>
      {test.tentative && <Note>These comparisons start without the proposed loan or its payments.</Note>}
      {test.openingCash === null && <Note warning>Enter opening cash to size the gap. For now the starting balance is $0.</Note>}
      <Typography>Lowest projected month-end balance · {dollars(base.low)} in {base.lowMonth}</Typography>
      {test.delayed.low !== base.low && <Note>With public funding one month late, the low would be {dollars(delayed.low)} in {delayed.lowMonth}. These two scenarios illustrate the range of possible timing effects.</Note>}
      {base.firstTight && <Note>Largest reserve gap · {dollars(base.shortfall)}. {test.following ? "Cash rises in " + test.rebuilding + " of the next " + test.following + " months after the low." : "The low comes at the end of the forecast."}</Note>}
      <LateStart test={test} />
      {test.options.length > 0 && <Details title="Compare possible responses" summary="Each option starts from the same plan">
        <Stack spacing={1.5}>
          {test.options.map(o => <Box key={o.title}>
            <Typography sx={{fontWeight:600}}>{o.title}</Typography>
            <Note>{o.detail}</Note>
            <Typography>Low of {dollars(o.low)} in {o.month} ({change(o.change)}). Months below goal · {o.monthsBelow}. Ending cash · {change(o.endChange)}.</Typography>
          </Box>)}
        </Stack>
      </Details>}
      <Details title="How we checked" summary={test.rule}>
        <Note>Start at {dollars(test.openingCash ?? 0)}. Add receipts and subtract payments each month. Compare each closing balance with {dollars(test.reserve)}. Public payments arrive {test.publicLagMonths} months after earning them in the plan and {test.publicLagMonths + 1} in the delay test.</Note>
        <Note>We check for negative cash first, then repeated or lasting gaps, then a single dip using at least half the reserve. A smaller dip counts as a quick recovery only with six rising months and no negative balance in the delay test. These checks use projections and cannot confirm a family or payer will pay.</Note>
      </Details>
    </Stack>
  </Details>;
}

export function CashPath({ vision, cash, onChange, disabled, openSection, onSection, standalone = false }) {
  // Changing the display year must never rebase a saved plan or replace historical amounts.
  const [selected, choose] = useState(null);
  const [today, setToday] = useState(null);
  useEffect(() => { setToday(new Date()); }, []);
  const current = today && vision?.cash
    ? today.getFullYear() - Number(today.getMonth() + 1 < vision.cash.fiscalStartMonth) : null;
  const currentIndex = current === null ? -1 : cash?.years?.findIndex(y => y.fiscalYear === current) ?? -1;
  const index = selected !== null && cash?.years?.[selected] ? selected : Math.max(0, currentIndex);
  const year = cash?.years?.[index] ?? cash?.years?.[0];
  if (!vision?.cash || !year) return null;
  const debit = year.months.find(m => m.debitGap > 0 || m.payrollRentGap > 0);
  const end = year.months[11];
  const content = <Stack spacing={1.5} sx={{ minWidth: 0 }}>
    <TextField select value={index} onChange={event => choose(event.target.value)} size="small" label="Fiscal year" sx={{ maxWidth: 300 }}>
      {cash.years.map((y, i) => <MenuItem key={i} value={i}>{y.months[0].label} – {y.months[11].label}</MenuItem>)}
    </TextField>
    {current && year.fiscalYear != null && year.fiscalYear < current && <Note>Earlier plan year · these estimates do not show current cash.</Note>}
    <Box aria-live="polite" sx={{ p: 1.5, borderRadius: 1, bgcolor: year.firstTight ? "#FFF6ED" : "#EFF7F5" }}>
      <Typography component="p" sx={{ fontWeight: 600 }}>Lowest month · {year.lowMonth} ends at {dollars(year.low)}</Typography>
      {year.firstTight && <Note warning>Below the goal for {year.monthsBelow === 1 ? "1 month" : year.monthsBelow + " months"}, starting in {year.firstTight}.
        {year.episodes > 1 && " Longest stretch below goal · " + year.longest + (year.longest === 1 ? " month." : " months.")}
        {" Largest gap to goal · " + dollars(year.shortfall) + "."}
        {year.firstNegative && " Cash turns negative in " + year.firstNegative + ". At the low point, " + dollars(year.negativeGap) + " would bring cash back to zero."}
        {year.recovered ? " Back at the goal through year end from " + year.recovered + "." : " Still below goal at year end."}</Note>}
      {vision.cash.openingCash === null && <Note warning>Opening cash is unknown. This estimate starts the first year at $0.</Note>}
      {cash.tentative && <Note warning>This draft includes an unconfirmed loan. Without it or the related payments, the low is {dollars(year.without.low)} in {year.without.lowMonth} and year end is {dollars(end.withoutLoan)}.</Note>}
      {debit?.payrollRentGap > 0 ? <Note warning>In {debit.label}, payroll of {dollars(debit.payroll)} fits. If base rent of {dollars(debit.baseRent)} also clears before receipts, cash falls short by {dollars(debit.payrollRentGap)}{cash.tentative ? " without the proposed loan" : ""}. Check both payment dates. This changes no expense.</Note> : debit && <Note warning>If {vision.cash.debitBeforeReceipts === null ? "payroll of " : "a debit of "}{dollars(debit.earlyDebit)} clears before receipts in {debit.label}, the gap is {dollars(debit.debitGap)}{cash.tentative ? " without the proposed loan" : ""}. Check the bank cutoff. This test adds no expense.</Note>}
    </Box>
    <CompareCash test={cash.comparison} />
    <Timing vision={vision} cash={cash} onChange={onChange} disabled={disabled} />
    <DataTable title="From opening to closing cash" labels={["Opening", "Annual change", "Year end"]}
      rows={[[dollars(year.opening), dollars(year.cashChange), dollars(year.closing)]]} />
    <CashChange year={year} />
    {year.months.some(m => m.publicReceived || m.publicEarned) &&
      <Note>Public funds still due at year end · {dollars(year.pending)}. If payments take one extra month, the low becomes {dollars(year.delayed.low)} in {year.delayed.lowMonth} and year end becomes {dollars(end.delayedClosing)}. Earned income stays the same.</Note>}
    <Monthly key={index} year={year} reserve={vision.cash.reserve} />
  </Stack>;
  if (standalone) return content;
  return <PlanSection id="cash" title="Monthly cash" summary={vision.cash.openingCash === null ? "Check opening cash · " + year.lowMonth + " estimate " + dollars(year.low) : year.lowMonth + " low · " + dollars(year.low)}
    openSection={openSection} onSection={onSection}>{content}</PlanSection>;
}

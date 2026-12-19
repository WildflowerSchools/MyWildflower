import { Box, Checkbox, FormControlLabel, Stack, TextField, Typography } from "@mui/material";
import { Action, Amount, DataTable, Details, Fields, Growth, Note, dollars, format, inputs } from "./AssumptionsFields";
import { Tuition } from "./AssumptionsTuition";
import { PlanSection } from "./PlanSection";

const people = { whole: true, max: 10000 };
const percent = { max: 100 };
const months = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];

function Choice({ label, options, value, onChange, disabled }) {
  return <TextField label={label} select size="small" fullWidth InputLabelProps={{ shrink: true }} SelectProps={{ native: true }}
    inputProps={{ "aria-label": label }} value={value} disabled={disabled} onChange={e => onChange(e.target.value)}>
    {options.map(([key, text]) => <option key={key} value={key}>{text}</option>)}
  </TextField>;
}

function Programs(props) {
  const { vision: v, first, last } = props;
  const field = inputs(props);
  const active = [
    ["early", "Before care", "Before", "beforeHours"],
    ["aftercare", "Aftercare", "After", "afterHours"],
    ["summer", "Summer", "Summer"],
  ].filter(([key]) => v.rooms.some(room => room[key]));
  return <Details title="Optional programs and coverage" summary={`${dollars(last.fees)} in Year 5 fees`}>
    <Note>Check the children per adult in each classroom. Review who can cover breaks, setup and absences. Check local requirements for each age group.</Note>
    <Fields>
      {field("hourlyRate", "Extra coverage ($/hour)")}
      <Note>Year 5 · {format(last.adultsNeeded)} adults needed during class · {format(last.coverageHours)} extra hours per year</Note>
    </Fields>
    {!active.length ? <Note>Select early care, aftercare or summer in a classroom to plan fees and coverage.</Note> : <>
      <Note>Who would attend at this price? Count each child once per program at full enrollment. Estimate annual fees per child, even if families pay monthly.</Note>
      {active.map(([key, name, suffix, hours]) => <Fields key={key}>
        {field("care" + suffix, name + " participants", people)}
        {field("fee" + suffix, name + " ($/child/year)")}
        {hours ? field(hours, name + " hours per day", { max: 12 }) : field("summerCost", "Extra summer costs ($/year)")}
      </Fields>)}
      <Note>Program fees · {dollars(first.fees)} in Year 1 · {dollars(last.fees)} in Year 5</Note>
    </>}
  </Details>;
}

// Show the target per person without putting staff rates in the shared annual summary.
const fifthYearPay = (salary, growth) => dollars(salary * (1 + growth / 100) ** 4);

function staffingSummary(v, year, answers) {
  const price = salary => fifthYearPay(salary, v.wageGrowth);
  const roles = [
    v.teacherLeaders && "1 at " + price(v.salaryTL1),
    v.teacherLeaders > 1 && (v.teacherLeaders - 1) + " at " + price(v.salaryTL2),
    v.assistants && v.assistants + " at " + price(v.salaryAssistant),
  ].filter(Boolean);
  // A dated staffing table can supersede the usual number of positions.
  const dated = answers.staffByYear?.some(row => String(row[5] ?? "").trim());
  const salaries = dated || answers.staffBeforeAfter > 0 ? dollars(year.wages) + " in wages" :
    [...roles, year.coverageHours > 0 && "extra coverage"].filter(Boolean).join(" + ") || "No staff";
  return salaries + " + " + v.payrollTaxPct + "% employer costs";
}

function Pay(props) {
  const { vision: v, first, last, onChange, onSection, disabled } = props;
  const field = inputs(props);
  const payHint = salary => ({ hint: fifthYearPay(salary, v.wageGrowth) + " per person in Year 5" });
  const updateCash = edits => onChange({ cash: { ...v.cash, ...edits } });
  return <Stack spacing={2}>
    <Typography sx={{ fontWeight: 600 }}>What pay do you want to protect?</Typography>
    <Fields>
      {field("teacherLeaders", "Teacher leaders", people)}
      {field("assistants", "Assistants", people)}
      {v.teacherLeaders > 0 && field("salaryTL1", "Teacher leader 1 · Year 1 ($/year)", payHint(v.salaryTL1))}
      {v.teacherLeaders > 1 && field("salaryTL2", "Additional leader · Year 1 ($/person/year)", payHint(v.salaryTL2))}
      {v.assistants > 0 && field("salaryAssistant", "Assistant · Year 1 ($/person/year)", payHint(v.salaryAssistant))}
      {field("payrollTaxPct", "Employer taxes and benefits (%)", percent)}
    </Fields>
    {props.answers.staffByYear?.some(row => row.slice(1).some(value => String(value ?? "").trim())) && <Box>
      <Note>Yearly staffing entries take priority over the counts above.</Note>
      <Action onClick={() => onSection("journey")}>Review staffing by year in School details</Action>
    </Box>}
    <Growth {...props} name="wageGrowth" label="pay" />
    <DataTable title="Annual pay and employer costs" labels={["Annual cost", "Year 1", "Year 5"]} rows={[
      ["Gross wages", dollars(first.wages), dollars(last.wages)],
      ["Employer costs", dollars(first.employerCosts), dollars(last.employerCosts)],
      ["Total pay and costs", dollars(first.personnel), dollars(last.personnel)],
    ]} />
    <Box>
      <Details title="Work months, pay and leave">
        <Note>These dates spread planned wages and employer costs across the school year. Check paid leave and replacement coverage separately. Changes here leave payroll untouched.</Note>
        <Fields>
          <Choice label="First pay month" options={[["", "Start of fiscal year"], ...months.map((m, i) => [i + 1, m])]}
            value={v.cash.payStartMonth ?? ""} disabled={disabled} onChange={m => updateCash({ payStartMonth: m ? Number(m) : null })} />
          <Amount label="Months paid per year" min={1} max={12} whole value={v.cash.payMonths} disabled={disabled}
            onChange={n => updateCash({ payMonths: n })} />
        </Fields>
        <Action onClick={() => onSection("cash")}>Review teaching months and monthly pay</Action>
      </Details>
      <Programs {...props} />
    </Box>
  </Stack>;
}

function Space(props) {
  const { vision: v, answers, first, last, facilityDraft: draft, onChange, disabled, schoolId } = props;
  const field = inputs(props);
  const area = v.indoor === "custom" ? v.sqftRent : answers.vision?.sqftRent ?? v.sqftRent;
  const seats = v.rooms.reduce((sum, room) => sum + room.seats, 0);
  const largest = Math.max(...v.rooms.map(r => r.seats));
  const share = last.fullRentShare;
  const monthly = area * v.rentPerSqft / 12;
  const baselineArea = Math.ceil(seats * Math.max(75, Number(answers.sqftIndoor || 0) * 1.25));
  const difference = (area - baselineArea) * v.rentPerSqft / 12;
  return <Stack spacing={2}>
    <Fields>
      <Choice label="How would children get outside?" value={v.outdoor} disabled={disabled} onChange={outdoor => onChange({ outdoor })}
        options={[["unsure", "Undecided"], ["onsite", "A yard"], ["shared", "Shared outdoor space"], ["nearby", "Walk to a park"]]} />
      <Choice label="What do you want room for indoors?" value={v.indoor} disabled={disabled}
        options={[["minimum", "Basic layout"], ["floor", "Shelves and floor work"], ["extra", "Extra movement"], ["custom", "Custom layout"]]}
        onChange={indoor => onChange({ indoor, sqftRent: indoor === "custom" ? area : null })} />
    </Fields>
    <Note>{format(area)} indoor sq ft · {dollars(monthly)} per month at {dollars(v.rentPerSqft)} per sq ft per year.
      {difference !== 0 && ` That’s ${dollars(Math.abs(difference))} ${difference > 0 ? "more" : "less"} each month than the basic layout.`}</Note>
    {draft ? <Note warning>Facilities supplies the rent and charges for this plan. Review how the layout fits {format(draft.sqft)} rented sq ft. Your estimate stays separate.</Note> : <>
      <Fields>
        <Amount label="Year 1 base rent ($/month)" disabled={disabled || !area} value={Math.round(monthly * 100) / 100}
          onChange={n => onChange({ rentPerSqft: n * 12 / area })} />
        <Box>
          <strong>{dollars(last.rent / 12)} per month in Year 5</strong>
          <Note>Base rent before utilities and fees</Note>
        </Box>
        {field("utilitiesPct", "Utilities and fees (% of base rent)", percent)}
        <Note>{dollars((last.facility - last.rent) / 12)} per month in Year 5</Note>
      </Fields>
      <Growth {...props} name="rentGrowth" label="rent" />
    </>}
    <Note warning={share > 13}>{share == null ? "Estimate operating costs to check rent." :
      `Year 5 base rent is ${format(share)}% of operating expenses at full enrollment, including interest and excluding loan principal.`}
      {share >= 19 ? " Near or above 20%, compare a less expensive site before committing." : share > 13 ? " Above 13%, review the lease and other costs." : ""}</Note>
    <Box>
      <Details title="Indoor and outdoor space">
        <Fields>
          <Amount label="Custom rented area (sq ft)" value={v.indoor === "custom" ? v.sqftRent : area} max={1000000} disabled={disabled}
            onChange={sqftRent => onChange({ sqftRent, indoor: "custom" })} />
          {field("rentPerSqft", "Estimated rent ($/sq ft/year)")}
        </Fields>
        <Note>{format(area / seats)} rented sq ft per planned place. Check usable classroom area, shared space, bathrooms and walls separately. Confirm licensing requirements locally.</Note>
        <Note>Check space for {seats} children outside together{v.rooms.length > 1 ? `, or ${largest} if rooms take turns` : ""}. Verify permission, access hours, route safety and fees. Outdoor space stays separate from indoor rent.</Note>
      </Details>
      <Details title="Rent timing and costs before opening">
        {!draft && <Fields>{field("rentMonthsBefore", "Months of rent before opening", { max: 24 })}</Fields>}
        <Note>Year 1 rent · {dollars(first.rent)}. Before opening · {dollars(first.preRent)} for the space and {draft ? dollars(first.deposit) : "a deposit to confirm in Facilities"}.</Note>
        {draft && <Note>{format(draft.monthsBeforeOpening)} months before opening · {dollars(first.requiredWorkNet)} for required work after landlord help.</Note>}
      </Details>
      <Action href={`/facilities?schoolKey=${encodeURIComponent(schoolId)}`} target="_blank" rel="noopener noreferrer">Compare spaces in Facilities</Action>
    </Box>
  </Stack>;
}

function Membership(props) {
  const { vision: v, onChange, plan, disabled, last, charter } = props;
  const setFee = (i, value) => onChange({ membershipByYear: v.membershipByYear.map((fee, index) => index === i ? value : fee) });
  const prior = (i, label) => <Amount label={label} value={v.priorRevenue[i]} disabled={disabled}
    onChange={n => onChange({ priorRevenue: v.priorRevenue.map((value, j) => i === j ? n : value) })} />;
  return <Details title="Wildflower membership fee" summary={`${dollars(last.membership)} in Year 5`}>
    {charter ? <Note>Enter the annual fee for each year with confirmed terms.</Note> : <>
      <Note>Estimates use the higher of the annual floor and 3% of revenue two years earlier. The first two years use the floor unless you add earlier revenue or enter startup terms below.</Note>
      <Fields>
        {inputs(props)("membershipFloor", "Annual membership floor ($)")}
        {prior(0, "Revenue two years before Year 1 ($)")}
        {prior(1, "Revenue one year before Year 1 ($)")}
      </Fields>
    </>}
    <DataTable title="Membership fees by year" labels={["Year", "Basis", "Annual fee"]} rows={plan.years.map((year, i) => [
      year.label, v.membershipByYear[i] != null ? "Entered fee" : charter ? "To confirm" : i < 2 && !v.priorRevenue[i] ? "Floor" :
        dollars(i < 2 ? v.priorRevenue[i] : plan.years[i - 2].totalIncome) + " revenue", dollars(year.membership),
    ])} />
    <Details title="Enter startup terms or confirmed fees">
      <Note>Enter a fixed amount to keep that year’s fee. Zero means no charge. Clear a field to restore the estimate.</Note>
      <Fields>{plan.years.map((year, i) => <Amount key={i} label={year.label + " fee ($/year)"} value={v.membershipByYear[i]}
        disabled={disabled} onChange={n => setFee(i, n)} onClear={() => setFee(i, null)} />)}</Fields>
    </Details>
  </Details>;
}

function Loan(props) {
  const { vision: v, onChange, disabled, first, last, plan } = props;
  const term = (key, label, settings) => <Amount value={v[key]} label={label} disabled={disabled}
    onChange={n => onChange({ [key]: n, loanConfirmed: false })} {...settings} />;
  return <Details title="Wildflower loan payments" summary={v.loanAmount ? `${dollars(last.principal + last.interest)} in Year 5` : "No borrowing"}>
    <Note>Borrowing brings in cash. Principal reduces debt and cash. Interest counts as an expense. Verify the terms and eligibility with the lender.</Note>
    {v.loanAmount === 0 && <Action disabled={disabled} onClick={() => onChange({ loanAmount: 100000, loanConfirmed: false })}>Try a $100,000 loan</Action>}
    <Fields>
      {term("loanAmount", "Loan amount ($)")}
      {term("loanRate", "Annual interest (%)", percent)}
      {term("loanYears", "Repayment term (years)", { whole: true, min: 1, max: 50 })}
      {term("loanGraceMonths", "Interest-only months", { whole: true, max: 599 })}
      {term("loanFeePct", "Upfront fee (%)", percent)}
    </Fields>
    {v.loanAmount > 0 && <>
      {v.loanGraceMonths >= v.loanYears * 12 && <Note warning>Allow at least one month to repay principal within the term.</Note>}
      <FormControlLabel control={<Checkbox disabled={disabled} checked={v.loanConfirmed}
        onChange={event => onChange({ loanConfirmed: event.target.checked })} />} label="The lender has confirmed this funding and these terms" />
      <Note warning={!v.loanConfirmed}>Year 1 · {dollars(first.draw - first.loanFee)} after a {dollars(first.loanFee)} fee.
        {!v.loanConfirmed && " This is a scenario. Check the cash forecast without the loan before committing."}</Note>
      {plan.loan?.answered && <Note warning={!plan.loan.meets}>Your projected tuition mix includes {format(plan.loan.lowIncome)}% low income and {format(plan.loan.lowToMiddle)}% low to middle income. Review both shares with the lender.</Note>}
      <DataTable title="Annual debt payments" labels={["Year", "Principal", "Interest", "Payment", "Balance"]} rows={plan.years.map(y =>
        [y.label, dollars(y.principal), dollars(y.interest), dollars(y.principal + y.interest), dollars(y.debtBalance)])} />
      <Action disabled={disabled} onClick={() => onChange({ loanAmount: 0, loanConfirmed: false })}>Remove borrowing from this draft</Action>
    </>}
  </Details>;
}

function Costs(props) {
  const { first } = props;
  const field = inputs(props);
  return <Stack spacing={2}>
    <Fields>
      {field("otherCostPerStudent", "Materials and supplies ($/child/year)")}
      {field("fixedOther", "Other running costs ($/year)")}
      {field("startupCosts", "Other costs before opening ($)")}
      <Note>Year 1 startup · {dollars(first.startup)} including rent, pay and required work. Enter those items only once.</Note>
    </Fields>
    <Box>
      <Membership {...props} />
      <Loan {...props} />
    </Box>
  </Stack>;
}

export function Assumptions(props) {
  const { plan, vision: v, answers, openSection, onSection } = props;
  const first = plan.years[0];
  const last = plan.years[4];
  const charter = String(answers.kind).toLowerCase() === "charter";
  const section = (id, title, summary, amount, Component) => <PlanSection id={id} title={title} openSection={openSection} onSection={onSection}
    summary={<>{summary} · <strong style={{ whiteSpace: "nowrap" }}>{dollars(amount)}</strong></>}>
    <Component {...props} first={first} last={last} charter={charter} />
  </PlanSection>;
  return <>
    {section("tuition", "Tuition and public funding", `${last.students} ${last.students === 1 ? "child" : "children"} enrolled · ${last.seats} planned places${last.seats ? " · " + Math.round(last.students * 100 / last.seats) + "% filled" : ""}`, last.tuition + last.publicFunding, Tuition)}
    {section("pay", "Pay and employer costs", staffingSummary(v, last, answers), last.personnel, Pay)}
    {section("space", "Rent and other space costs", `${dollars(props.facilityDraft?.years[4]?.baseMonthly ?? last.rent / 12)} monthly base rent plus charges`, last.facility, Space)}
    {section("costs", "Other costs", "Materials, overhead, membership and interest", last.otherExpenses, Costs)}
  </>;
}

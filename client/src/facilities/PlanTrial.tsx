import { tryInPlan, type Computed } from "@shared/facilities/calc";
import type { FacilitiesState } from "@shared/facilities/model";
import type { PlanningSummary } from "@shared/facilities/planning";
import { money, pct, Stat, Grid } from "./ui";

type Props = { s: FacilitiesState; c: Computed; planning: PlanningSummary | null };

function change(amount: number | null) {
  if (amount == null) return "Needs details";
  if (Math.abs(amount) < 0.5) return "No change";
  return `${money(Math.abs(amount))} ${amount > 0 ? "more" : "less"}`;
}

/** A read-only comparison. Opening costs and a full operating year are independent. */
export function PlanTrial({ s, c, planning }: Props) {
  const trial = tryInPlan(s, c);
  const lease = c.lease;
  if (!planning) return <p className="text-sm">A school plan is needed for this comparison. You can still try different lease terms here.</p>;
  if (!lease.hasRent) return <p className="text-sm">Enter the rentable area and base rent to compare this space with your plan.</p>;
  const link = <a className="font-semibold text-[#007E77] underline" target="_blank" rel="noopener noreferrer"
    href={`/school/${encodeURIComponent(planning.schoolKey)}/profile?step=facilities`}>Complete in Planning</a>;
  if (!trial) return <p className="text-sm">Add the planned space and rent per square foot first. {link}</p>;
  const trialTerms = Object.values(s.afford.counter).some(v => v != null);
  const unknown = s.spaces[lease.selectedIndex];
  const missing = [
    !lease.hasRequiredCost && "required work",
    unknown.deposit == null && "deposit",
    (s.afford.counter.monthsBeforeOpening ?? unknown.monthsBeforeOpening) == null && "months before opening",
  ].filter(Boolean);
  return <div className="space-y-3 text-sm">
    <p>{trialTerms ? "Using your trial terms" : unknown.rentOffered != null ? "Using the landlord’s offer" : "Using the asking rent"} for <strong>{lease.selectedName}</strong>. Your school plan stays unchanged.</p>
    <Grid cols={2}>
      <Stat label="Before opening" value={change(trial.upfrontChange)}
        source={lease.upfront == null ? "Confirm " + missing.join(", ") : `${money(lease.upfront)} needed for this space`} />
      <Stat label="First school year" value={change(trial.years[0].change)}
        source={trial.years[0].cost == null ? "Check when free rent starts" : `${money(trial.years[0].cost)} including extras`} />
    </Grid>
    {planning.rentBeforeOpening == null && <p>How many months of rent did you budget before opening? {link}</p>}
    {lease.untilReimbursed != null && lease.upfront != null && lease.untilReimbursed > lease.upfront &&
      <p>If the landlord reimburses work later, you may need <strong>{money(lease.untilReimbursed)}</strong> before opening.</p>}
    {lease.rentShare == null ? <p>Year 5 rent pressure needs a complete expense estimate.</p>
      : <p>Base rent would be <strong>{pct(lease.rentShare)}</strong> of Year 5 operating expenses at full enrollment.</p>}
    <details>
      <summary className="cursor-pointer font-semibold text-[#005651]">Compare five years of costs</summary>
      <div className="my-3 overflow-x-auto">
        <table className="w-full text-right text-sm">
          <thead><tr><th scope="col" className="text-left">Year</th><th scope="col">Planned rent</th><th scope="col">This space</th><th scope="col">Change</th></tr></thead>
          <tbody>{trial.years.map(y => <tr className="border-t" key={y.year}>
            <th scope="row" className="py-2 text-left">{y.year}{y.assumed ? "*" : ""}</th>
            <td>{money(y.planned)}</td><td>{money(y.cost)}</td><td>{change(y.change)}</td>
          </tr>)}</tbody>
        </table>
      </div>
      <div className="space-y-2 text-xs leading-relaxed text-[#525252]">
        {trial.years.some(y => y.assumed) && <p>* Assumes the same terms continue where lease dates are unknown or the lease ends.</p>}
        <p>Planned base rent rises 3% a year in this preview. This space includes rent after waivers, building charges, utilities and repairs.</p>
        <p>Before opening we replace planned rent with required work after landlord contributions, deposits and charges. Check for costs already included in other budget lines. Optional work is separate.</p>
        <p>This compares building costs only. Check your monthly cash forecast before committing.</p>
      </div>
    </details>
  </div>;
}

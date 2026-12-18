import type { PlanningSummary } from "@shared/facilities/planning";
import type { OurSchoolResult } from "@shared/facilities/calc";
import { Card, Grid, Stat, money } from "./ui";

type Props = { planning: PlanningSummary | null; schoolKey?: string; school?: OurSchoolResult };
const area = (value: number) => `${Math.ceil(value).toLocaleString("en-US")} sq ft`;
const date = (value: string) => new Date(value).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" });

export function PlanSummary({ planning: p, schoolKey, school }: Props) {
  const key = p?.schoolKey ?? schoolKey;
  const link = (step: string, label = "Complete in Planning") => key
    ? <a className="text-sm font-semibold text-[#007E77] underline underline-offset-2" target="_blank" rel="noopener noreferrer"
        title="Opens Planning in a new tab" href={`/school/${encodeURIComponent(key)}/profile?step=${step}`}>{label}</a>
    : "School access needed";
  if (!p) return <Card title="Your school plan">
    {key ? link("enrollment") : "Your school team can see plan details here. You can still review this search."}
  </Card>;

  const planned = p.capacity != null && p.capacity > 0;
  const target = school?.rentTargetMonthly;
  const missing = p.missing[0];
  const outdoorEstimate = school?.missing.outdoor && p.outdoorPerChild != null && p.outdoorPerChild > 0;
  const areaChanged = planned && school && p.plannedArea != null && p.plannedArea < school.rangeLow;
  return <Card title="What kind of space will work?" right={link("enrollment", "Open Planning")}>
    <p className="mb-3 text-sm text-[#525252]">
      {p.schoolName}{p.cityState && ` · ${p.cityState}`}
      {planned ? ` · ${p.capacity} planned places` : <> · {link("enrollment", "Add planned places")}</>}
      {p.openingDate && ` · Opening ${date(p.openingDate)}`}
    </p>
    <Grid>
      <Stat label="Indoor estimate" value={planned && school ? area(school.spaceNeeded) : link("enrollment")}
        source={planned && school ? `${area(school.rangeLow)} to ${area(school.rangeHigh)}` : undefined} />
      <Stat label="Outdoor space" value={!planned ? link("enrollment") : school?.outdoorRule === "Not required" ? "Not required"
        : !school || (school.missing.outdoor && !outdoorEstimate) ? "Check local rules" : area(school.outdoorNeeded)}
        source={outdoorEstimate && planned ? "Planning estimate · verify locally" : planned && school && !school.missing.outdoor && school.outdoorRule !== "Not required" ? "Everyone outside together" : undefined} />
      <Stat label="Monthly base rent target" value={target == null
        ? missing?.label === "Loan interest unavailable" ? "Needs interest costs" : link(missing?.step ?? "costs")
        : money(target)} source={target != null ? "Opening year · before extras" : missing?.label} />
    </Grid>
    {p.activeSpace && <p className="mt-2 text-sm">Your working plan uses <strong>{p.activeSpace.address}</strong>. {link("facilities", "Review in Planning")}</p>}
    {areaChanged && <p className="mt-2 text-sm">Planning budgets for {area(p.plannedArea!)}. Check whether that gives you enough room. {link("facilities", "Review space in Planning")}</p>}
    <details className="mt-4 text-sm">
      <summary className="cursor-pointer font-semibold text-[#005651]">Where these estimates come from</summary>
      <dl className="my-3 divide-y divide-[#EAEAEA]">
        {[
          ["School type", p.schoolType || link("enrollment")],
          ["Ages and places", p.rooms.length ? p.rooms.map(r => `${r.name} · ${r.places} places`).join(", ") : p.program || link("enrollment")],
          ["Child care license needed", p.licensed || link("startup")],
          ["First day", p.openingDate ? date(p.openingDate) : link("startup")],
          ["Rental area in Planning", p.plannedArea == null ? link("facilities") : area(p.plannedArea)],
          ["Monthly base rent in Planning", p.rentMonthly == null ? link("facilities") : money(p.rentMonthly)],
        ].map(([label, value]) => <div key={String(label)} className="flex flex-wrap justify-between gap-2 py-2">
          <dt className="text-[#525252]">{label}</dt><dd className="font-medium">{value}</dd>
        </div>)}
      </dl>
      <div className="space-y-2 leading-relaxed text-[#525252]">
        <p>Size assumes every planned place can be used at once. Check your local rules and any extra rooms before you tour.</p>
        {p.missing.length > 0 && <div>What the rent estimate still needs
          <ul className="list-inside list-disc">{p.missing.map(m => <li key={m.label}>
            {m.label === "Loan interest unavailable" ? "The startup plan doesn’t give a Year 5 interest amount for this loan yet." : link(m.step, m.label)}
          </li>)}</ul>
        </div>}
        <p>The starting target puts base rent at 13% of Year 5 expenses at full enrollment. The search target assumes 3% yearly increases in pay and rent. Each address adds its own recurring charges. Check opening cash separately.</p>
        {p.nonSpaceExpenses != null && <p>Year 5 operating expenses before building costs are {money(p.nonSpaceExpenses)}. This estimate assumes no separate loan interest. Principal payments affect cash only.</p>}
        <p className="text-xs">{p.updatedAt ? `Based on Planning saved in MyWildflower on ${date(p.updatedAt)}.` : "No saved startup plan yet."} Planning opens in a new tab. Refresh this page after saving.</p>
      </div>
    </details>
  </Card>;
}

// The search owns the shortlist. Opening a space is navigation, never a decision or a save.
import { useState, type ReactNode } from "react";
import { ArrowLeft, Building2, ChevronRight, Plus } from "lucide-react";
import { computeAll, lease } from "@shared/facilities/calc";
import type { FacilitiesState } from "@shared/facilities/model";
import { propertyId, propertyView } from "@shared/facilities/property";
import type { StepKey } from "@shared/facilities/steps";
import { Dialog, DialogContent, DialogDescription, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { After, Afford, Contacts, Lease, LocalRules, Loi, OurSchool, Reno, Search, Timeline, Visit, type StepProps } from "./steps";
import { Card, Grid, money, Note, num, NumField, pct, SelectField, Stat } from "./ui";
import { ListingFill } from "./dealFlow";
import { CheckIn, GettingStartedAdvice } from "./FacilitiesGuide";
import { BrokerBrief, ComparePriorities, PriorityEditor, priorityConcerns, priorityFit, prioritySummary } from "./Priorities";
import { PlanTrial } from "./PlanTrial";
import { PlanSummary } from "./PlanSummary";
import { StaffResponsibilities } from "./StaffResponsibilities";
import type { Project } from "./api";
import { CONTENT } from "@shared/facilities/content";

export type SearchStep = StepKey | "settings" | "compare" | "property";
export type Navigate = (step: SearchStep, index?: number) => void;
const primary = "inline-flex items-center gap-1 rounded-md bg-[#007E77] px-4 py-2 text-sm font-semibold text-white hover:bg-[#00645e] disabled:opacity-50";
const link = "inline-flex items-center gap-1 text-sm font-semibold text-[#007E77] hover:underline";
const field = "w-full min-w-0 rounded-md border border-[#d6d6d6] bg-white px-3 py-2 text-sm";
const stack = "min-w-0 space-y-4";
const split = "grid min-w-0 items-start gap-5 xl:grid-cols-[minmax(0,1fr)_18rem]";
const named = (s: FacilitiesState) => s.spaces.flatMap((sp, i) => sp.address.trim() ? [i] : []);
const sqft = (value: number | null) => value ? num(value) + " sq ft" : "To measure";
const monthly = (value: number | null) => value == null ? "To estimate" : money(value) + "/mo";
type Props = StepProps & { go: Navigate; project: Project; step: SearchStep };

function Reveal({ title, hint, initial = false, children }: { title: string; hint?: string; initial?: boolean; children: ReactNode }) {
  const [open, toggle] = useState(initial);
  return <div className="border-t border-[#e8edec] first:border-0">
    <button type="button" className="flex w-full items-center justify-between gap-3 py-4 text-left text-sm hover:text-[#007E77]" aria-expanded={open} onClick={() => toggle(!open)}>
      <span className="min-w-0"><b className="font-semibold">{title}</b>{hint && <span className="mt-1 block text-xs text-[#626262]">{hint}</span>}</span>
      <ChevronRight aria-hidden className={`h-4 w-4 shrink-0 transition-transform ${open ? "rotate-90" : ""}`} />
    </button>
    {open && <div className="min-w-0 pb-4">{children}</div>}
  </div>;
}

export function AddSpace({ s, canEdit, set, go }: StepProps & { go: Navigate }) {
  const [open, toggle] = useState(false);
  const [address, type] = useState("");
  const [area, setArea] = useState("");
  const [rent, setRent] = useState("");
  const i = s.spaces.findIndex(sp => !sp.address);
  if (!canEdit) return null;
  const duplicate = !!address.trim() && s.spaces.some(sp => sp.address.trim().toLowerCase() === address.trim().toLowerCase());
  const clear = () => { type(""); setArea(""); setRent(""); };
  return <Dialog open={open} onOpenChange={v => { toggle(v); if (!v) clear(); }}>
    <DialogTrigger asChild><button className={primary}><Plus className="h-4 w-4" aria-hidden />Add a space</button></DialogTrigger>
    <DialogContent className="max-h-[88vh] w-[94vw] overflow-y-auto rounded-xl">
      <DialogTitle>Add a space</DialogTitle>
      <DialogDescription>{i < 0 ? "This project has used all available spaces. Your saved work is safe." : "Start with the address. This saves to your MyWildflower project only."}</DialogDescription>
      {i >= 0 && <>
        <form className="space-y-4" onSubmit={e => {
          e.preventDefault();
          if (!address.trim() || duplicate || (rent && !area)) return;
          set([{path: `spaces.${i}.address`, value: address.trim()},
            ...(area ? [{path: `spaces.${i}.sqft`, value: Number(area)}] : []),
            ...(rent ? [{path: `spaces.${i}.askingRent`, value: Number(rent) * 12 / Number(area)}] : [])]);
          toggle(false); clear(); go("property", i);
        }}>
          <label className="block text-sm font-medium">Street address or building name
            <input autoFocus required maxLength={240} className={field} value={address} onChange={e => type(e.target.value)} /></label>
          {duplicate && <Note tone="warn">That address is already in Our search.</Note>}
          <details><summary className={link}>I know the size or rent</summary>
            <div className="mt-3 grid gap-3 text-sm sm:grid-cols-2">
              <label>Rentable area (sq ft)<input type="number" min="1" max="1000000" className={field} value={area} onChange={e => setArea(e.target.value)} /></label>
              <label>Monthly base rent ($)<input type="number" min="0" max="1000000" step=".01" className={field} value={rent} onChange={e => setRent(e.target.value)} /></label>
            </div>
            {rent && !area && <p className="mt-1 text-xs">Enter the area to convert rent to a yearly price per square foot.</p>}
          </details>
          <button className={primary} disabled={!address.trim() || duplicate || (!!rent && !area)}>Add to search</button>
        </form>
      </>}
    </DialogContent>
  </Dialog>;
}

function Brief(p: Props) {
  return <Reveal title="Prepare a search brief" hint="Draft a description for a broker or community contact.">
    <BrokerBrief s={p.s} targetRent={p.c.school.rentTargetMonthly} />
  </Reveal>;
}

export function StartSearch(p: Props) {
  const { s, c, project, step } = p;
  const school = project.schoolKey;
  return <div className={split}>
    <div className={stack}>
      {project.linked ? <PlanSummary school={c.school} planning={project.planning} schoolKey={school ?? undefined} /> :
        <Card title="What kind of space will work?" intro={project.sample ? "Practice project. These numbers only affect this example." : "These estimates stay in this project. Connect your school to use the numbers from Planning."}>
          <Grid><Stat label="Indoor space" value={sqft(c.school.spaceNeeded)} /><Stat label="Outdoor space" value={sqft(c.school.outdoorNeeded)} /><Stat label="Opening" value={s.prework1.openingDate || "To plan"} /></Grid>
          <Reveal title="Standalone estimates" initial={step === "school"}><OurSchool {...p} /></Reveal>
        </Card>}
      <section className="space-y-3" aria-label="Before you visit">
        <h2 className="text-xl font-semibold">Before you visit</h2>
        {school ? <StaffResponsibilities schoolKey={school} canEdit={p.canEdit} state={s} /> :
          !project.sample && <Note>{project.linked ? "The school team manages the Facility role in Staff." : "Connect your school to see the Facility holder and assign responsibilities in Staff."}</Note>}
        <div className="rounded-xl border border-[#e5e9e8] bg-white px-4 sm:px-5">
          <Reveal title="Must-haves and wish list" hint={prioritySummary(s)} initial={step === "prework2"}>
            <PriorityEditor s={s} />
          </Reveal>
          <Reveal title="Check the local rules" hint={s.prework2.licensing[4]?.answer || "Can we use a park? Which ages may share a room?"} initial={step === "prework2"}>
            <LocalRules {...p} />
            {project.linked && <details className="mt-3"><summary className={link}>Adjust the space and cost assumptions</summary><OurSchool {...p} /></details>}
          </Reveal>
          <Reveal title="People to call" hint="Find a lawyer and a contractor before making an offer."><Contacts {...p} /></Reveal>
          <Reveal title="Work back from opening" initial={step === "prework1"} hint={c.timeline.milestones[5]?.date ? `Aim to sign by ${c.timeline.milestones[5].date}` : "Check how long the search, permits and work may take."}><Timeline {...p} /></Reveal>
          <Brief {...p} />
        </div>
      </section>
    </div>
    <GettingStartedAdvice />
  </div>;
}

function RentAside({s,c,go}: Props) {
  const { rentTargetMonthly, rentShare } = c.school;
  return <aside className="rounded-xl border border-[#d5e9e6] bg-[#f5faf9] p-5 text-sm">
    <h3 className="font-semibold">Base rent to aim for</h3>
    <div className="my-2 text-2xl font-semibold text-[#006f69]">{monthly(rentTargetMonthly)}</div>
    <p className="text-[#475856]">{rentTargetMonthly == null ? "Complete the school budget to estimate a rent target." : "At 13% of Year 5 operating expenses with every place filled."}</p>
    {rentShare != null && <p className="mt-3">Your plan uses <b>{pct(rentShare)}</b>. {rentShare >= .18 ? "Review rent before committing." : rentShare > .13 ? "Look for room to negotiate." : ""}</p>}
    <button className={link+" mt-3"} onClick={()=>go("school")}>Review the plan</button>
  </aside>;
}

function risk(s: FacilitiesState, i: number) {
  const sp = s.spaces[i];
  const issues = [];
  if (sp.personalGuarantee === "Yes") issues.push("Personal guarantee requested");
  if (sp.zoning === "No") issues.push("School use prohibited");
  if (sp.zoning === "Needs a hearing") issues.push("Zoning hearing needed");
  if (sp.licensingOk === "No") issues.push("Licensing concern");
  if (s.prework2.licensing[4]?.answer === "Required on site" && (["None","Nearby park"].includes(sp.outdoorAccess) || sp.outdoorSqft===0)) issues.push("On-site outdoor space required");
  return issues;
}

export function SearchList(p: Props & { requested?: StepKey }) {
  const {s,c,go,requested} = p;
  const indices = named(s);
  const next = s.spaces.findIndex(sp => !sp.address);
  return <div className={split}>
    <div className={stack}>
      <Card title="Spaces we’re considering">
        {requested && <p className="pb-3 text-sm">Choose the address for this step.</p>}
        {!indices.length && <p className="py-2 text-sm">Save an address to check the space against your plan. You can start before your research is complete.</p>}
        <div className="divide-y">{indices.map(i => {
          const sp=s.spaces[i], view=propertyView(s,i), offer=lease(view,c.school);
          const flags=[...risk(s,i), ...priorityConcerns(s,i)];
          return <button key={propertyId(s,i)} type="button" className="flex w-full items-center gap-3 py-4 text-left hover:bg-[#f7faf9]" onClick={()=>go(requested ?? "property",i)}>
            <span className="hidden rounded-lg bg-[#e7f4f1] p-3 sm:block"><Building2 className="h-6 w-6 text-[#007e77]" aria-hidden /></span>
            <span className="min-w-0 flex-1"><b className="break-words font-semibold">{sp.address}</b>
              <span className="mt-1 block text-xs text-[#666]">{[sp.priorUse, sqft(sp.sqft), priorityFit(s,i)].filter(Boolean).join(" · ")}</span>
              {flags.length > 0 && <span className="block text-sm font-semibold text-amber-900">{flags.join(" · ")}</span>}</span>
            <span className="text-right text-sm font-semibold">{monthly(offer?.monthlyTotal ?? null)}<span className="block text-xs font-normal text-[#666]">{offer.monthlyTotal != null ? trial(view) ? "Proposed terms" : "With charges" : "Check costs"}</span></span>
            <ChevronRight className="h-4 w-4 shrink-0" aria-hidden />
          </button>;
        })}</div>
        {p.canEdit && next >= 0 && <ListingFill key={next} s={s} i={next} on="search" creating />}
      </Card>
      {indices.length >= 2 && <><CheckIn s={s} moment="shortlist" indices={indices} /><button className={link} onClick={()=>go("compare")}>Compare spaces side by side</button></>}
      <div className="rounded-xl border border-[#e5e9e8] bg-white px-5"><Brief {...p} /></div>
    </div>
    <RentAside {...p} />
  </div>;
}


const details = { search: Search, visit: Visit, reno: Reno, afford: Afford, loi: Loi, lease: Lease, after: After };
type Detail = keyof typeof details;
const asShare = (share: number | null) => share == null ? "Needs a plan and rent" : pct(share) + (share >= .18 ? " · High" : share > .13 ? " · Review" : "");
const cash = (amount: number | null) => amount == null ? "To estimate" : money(amount);
const trial = (s: FacilitiesState) => Object.values(s.afford.counter).some(value => value != null);

// Keep the next few questions here. The detailed editors use the same paths.
export function Property(p: Props & {index: number}) {
  const {s,c,index:i,go,step} = p;
  const sp=s.spaces[i], site=c.spaces[i], L=c.lease;
  const View=step in details ? details[step as Detail] : null;
  const issues=[...risk(s,i), ...priorityConcerns(s,i)];
  const base=L.hasRent ? L.used.rent * L.used.sqft / 12 : null;
  const open = (key: Detail,title: string) => <button className={link+" my-2"} onClick={()=>go(key,i)}>{title} <ChevronRight aria-hidden className="h-4 w-4" /></button>;
  const moment = step === "loi" ? "offer" : step === "lease" ? "lease" : step === "after" ? "opening" : null;
  return <>
    <header>
      <button className={link} onClick={()=>View ? go("property",i) : go("search")}><ArrowLeft aria-hidden className="h-4 w-4" /> {View ? "Space overview" : "Back to our search"}</button>
      <h2 className="mt-1 break-words text-2xl font-semibold">{sp.address}</h2>
    </header>
    {View ? <>
      {moment && <CheckIn s={s} moment={moment} indices={[i]} />}
      <View {...p} />
    </> : <div className={split}>
      <div className={stack}>
        <Card title={trial(s) ? "With your proposed terms" : "What this space could cost"}>
          <Grid cols={3}>
            <Stat label="Monthly cost with charges" value={monthly(L.monthlyTotal)} source={base!=null && L.monthlyTotal!=null ? `${money(base)} rent + ${money(L.monthlyTotal-base)} extras` : undefined} />
            <Stat label="Base rent share in Year 5" value={asShare(L.rentShare)} />
            <Stat label="Cash before reimbursement" value={cash(L.untilReimbursed)} />
          </Grid>
          {issues.length > 0 && <div className="mt-3"><Note tone="warn">{issues.join(" · ")}</Note></div>}
        </Card>
        <div className="rounded-xl border border-[#e5e9e8] bg-white px-5">
          <Reveal title="The listing" hint={[sqft(sp.sqft),sp.leaseType,sp.zoning ? "School use · "+sp.zoning : ""].filter(Boolean).join(" · ")} initial={!sp.sqft || sp.askingRent == null}>
            <Grid>
              <NumField path={`spaces.${i}.sqft`} value={sp.sqft} label="Rentable area (sq ft)" />
              <NumField path={`spaces.${i}.askingRent`} value={sp.askingRent} kind="money" label="Yearly base rent per sq ft" />
              <SelectField path={`spaces.${i}.leaseType`} value={sp.leaseType} options={CONTENT.search.options.leaseType} label="Lease type" />
              <SelectField path={`spaces.${i}.zoning`} value={sp.zoning} options={CONTENT.search.options.zoning} label="Does zoning allow a school?" />
            </Grid>
            {site.screen && <p className="my-2 text-sm">{site.screen.why}</p>}
            {open("search","Review listing and zoning")}
          </Reveal>
          <Reveal title="Will it work for our children?" hint={priorityFit(s,i) || "Check classrooms, outdoor play and licensing"}>
            <Grid>
              <NumField path={`spaces.${i}.classroomSqft`} value={sp.classroomSqft} label="Usable classroom area (sq ft)" />
              <SelectField path={`spaces.${i}.outdoorAccess`} value={sp.outdoorAccess} options={["On site","Nearby park","None","Don't know"]} label="Outdoor play" />
              <SelectField path={`spaces.${i}.licensingOk`} value={sp.licensingOk} options={CONTENT.visit.options.licensingOk} label="Does the licensor think it can work?" />
            </Grid>
            <p className="my-2 text-sm">{site.visit?.next}</p>
            {open("visit","Record our visit and priorities")}
          </Reveal>
          <Reveal title="Work before opening" hint={L.hasRequiredCost ? cash(L.summary.requiredReno) + " required, after landlord help" : "Estimate renovations and compare quotes"}>
            <p className="text-sm">Separate work needed to open from improvements that can wait. A landlord who reimburses you later may still leave you paying the contractor first.</p>
            <div className="flex flex-wrap gap-x-6">{open("reno","Estimate the work")}{open("visit","Compare contractor quotes")}</div>
          </Reveal>
          <Reveal title="Rent, extra charges and cash" hint={L.status || "Explore an offer or a different start date"}>
            <Grid>
              <NumField path={`spaces.${i}.rentOffered`} value={sp.rentOffered} label="Offer per sq ft per year" kind="money" placeholder={String(sp.askingRent ?? "")} />
              <NumField path={`spaces.${i}.monthsBeforeOpening`} value={sp.monthsBeforeOpening} label="Months leased before opening" />
              <NumField path={`spaces.${i}.deposit`} value={sp.deposit} kind="money" label="Deposit ($)" />
              <NumField path={`spaces.${i}.freeMonths`} value={sp.freeMonths} label="Months of free base rent" />
            </Grid>
            {base!=null && L.monthlyTotal!=null && <p className="my-2 text-sm">Each month includes {money(base)} in rent, {money((L.used.nnn+L.used.cam)*L.used.sqft/12)} in building charges, {money(L.used.utilities/12)} for utilities and {money(s.afford.repairs/12)} for repairs. Replace estimates with the owner’s terms as you learn them.</p>}
            <p className="my-2 text-sm">{L.message}</p>
            {open("afford","See every lease year and try other terms")}
          </Reveal>
          {p.project.planning && <Reveal title="Try in plan" hint={p.project.planning.activeSpace?.projectId === p.project.id && p.project.planning.activeSpace?.propertyId === propertyId(s, i) ? "In your working plan · review the terms" : "Compare costs and review the impact before applying."}>
            <PlanTrial s={s} c={c} planning={p.project.planning} />
          </Reveal>}
          <Reveal title="Offer and lease" hint={`${c.leaseChecklist.dealBreakersOpen} essential lease terms still to resolve`}>
            <p className="text-sm">Check in with facilities support before sending or signing an offer. Have your lawyer review the lease before board ratification.</p>
            <div className="flex flex-wrap gap-x-6">{open("loi","Letter of intent and negotiations")}{open("lease","Review the lease")}</div>
          </Reveal>
          <Reveal title="After we sign" hint={c.after.renewalDeadline ? `Renewal notice due ${c.after.renewalDeadline}` : "Permits, opening and renewal dates"}>
            {open("after","Track opening and renewal")}
          </Reveal>
        </div>
      </div>
      <RentAside {...p} />
    </div>}
  </>;
}

export function Comparison(p: Props) {
  const {s,go}=p;
  const indices=named(s);
  const [picks,choose]=useState<string[]>([]);
  if (indices.length < 2) return <Card title="Compare spaces">
    <p className="mb-3 text-sm">Add at least two spaces to compare costs and see how each meets your needs.</p>
    <button className={link} onClick={()=>go("search")}>Go to Our search</button>
  </Card>;
  const available = (n: number) => indices.find(i=>propertyId(s,i) === picks[n]);
  const first=available(0) ?? indices[0];
  const second=available(1);
  const pair=[first,second != null && second !== first ? second : indices.find(i=>i !== first)!];
  return <>
    <div className="grid gap-4 md:grid-cols-2">
      {pair.map((i,col)=>{
        const view=propertyView(s,i), sp=view.spaces[i], result=computeAll(view), L=result.lease;
        const issues=[...risk(s,i), ...priorityConcerns(s,i)];
        return <section className="min-w-0 rounded-xl border border-[#e5e9e8] bg-white p-5" key={col}>
          <select value={propertyId(s,i)} className={field+" font-semibold"} aria-label={`Space ${col+1}`}
            onChange={e=>choose(pair.map((idx,k)=>col===k?e.target.value:propertyId(s,idx)))}>
            {indices.map(n=><option key={n} disabled={n===pair[1-col]} value={propertyId(s,n)}>{s.spaces[n].address}</option>)}
          </select>
          <h3 className="mt-4 font-semibold">{trial(view) ? "Proposed terms" : "Current estimate"}</h3>
          <dl className="mb-3 divide-y text-sm">{[
            ["Rentable area", sqft(sp.sqft)],
            ["Monthly cost with charges", monthly(L.monthlyTotal)],
            ["Base rent share in Year 5", asShare(L.rentShare)],
            ["Cash before reimbursement", cash(L.untilReimbursed)],
            ["Cash after reimbursement", cash(L.upfront)],
            ["School use allowed", sp.zoning || "Check zoning"],
            ["Outdoor play", sp.outdoorAccess || "To check"],
            ["Personal guarantee", sp.personalGuarantee || "To check"],
          ].map(([label,value])=><div className="flex flex-wrap justify-between gap-x-3 py-2" key={label}><dt className="text-[#666]">{label}</dt><dd className="font-medium">{value}</dd></div>)}</dl>
          {issues.length > 0 && <Note tone="warn">{issues.join(" · ")}</Note>}
          <button className={link+" mt-3"} onClick={()=>go("property",i)}>Open {sp.address}</button>
        </section>;
      })}
    </div>
    <ComparePriorities s={s} indices={pair} />
    <CheckIn s={s} indices={pair} moment="shortlist" />
  </>;
}

export function Details(p: Props) {
  return <div className="rounded-xl border border-[#e5e9e8] bg-white px-5">
    <Reveal title="Timeline and milestones"><Timeline {...p} /></Reveal>
    <Reveal title="Contacts"><Contacts {...p} /></Reveal>
    <Brief {...p} />
    <Reveal title="Space and cost assumptions"><OurSchool {...p} /></Reveal>
  </div>;
}

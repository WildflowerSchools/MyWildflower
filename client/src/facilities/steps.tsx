// The toolkit's steps, one screen each, following Amy's tabs. Inputs bind to state paths; every
// number and result shown comes from computeAll (@shared/facilities/calc), never from this file.
import { useState } from "react";
import { LICENSING_BLANK, type Computed } from "@shared/facilities/calc";
import { CONTENT } from "@shared/facilities/content";
import { usDate } from "@shared/facilities/dates";
import { MAX_SPACES, type FacilitiesState } from "@shared/facilities/model";
import { DocReviews, LoiLetter, QuestionBox } from "./deal";
import { CityGuideCard, CityGuideSummary, OtherSchoolsCard, ShareTermsCard } from "./round2";
import { CdfiCheck, DraftEmails, LeaseCalendar, LicensingFromGuide, LocalFundingCard, QuoteReader, ZoningFirstRead } from "./helpers";
import { AgreedTerms, AskForNote, ListingFill, Tracker } from "./dealFlow";
import { AiTag, Badge, Card, Grid, Label, Linkify, Note, NumField, SelectField, Stat, TabLink, TextField, money, num, pct, toneOf } from "./ui";
import { aiFieldName, aiMarks } from "@shared/facilities/aiMarks";
import { STEPS, tab, type StepKey } from "@shared/facilities/steps";

export interface StepProps { s: FacilitiesState; c: Computed; canEdit: boolean; set: (c: any) => void; removeRow: (list: string, i: number) => void }
const C: any = CONTENT;

// The tabs, their order and their numbers live in @shared/facilities/steps, so the server and the copy agree.
export { STEPS, type StepKey };

function Intro({ sec }: { sec: any }) {
  return (
    <div className="space-y-1 text-sm leading-relaxed text-[#294844]">
      <p>{sec.whatFor}</p>
      <p className="text-[#566c66]">{sec.whatToDo}</p>
    </div>
  );
}

const th = "px-2 py-2 text-left text-xs font-semibold uppercase tracking-wide text-[#566c66]";
const td = "px-2 py-1.5 align-top text-sm";
function Table({ head, children }: { head: string[]; children: React.ReactNode }) {
  return (
    <div className="overflow-x-auto">
      <table className="w-full min-w-[640px] border-collapse">
        <thead><tr className="border-b border-[#cbdad4]">{head.map((h) => <th key={h} className={th}>{h}</th>)}</tr></thead>
        <tbody className="divide-y divide-[#eef2ee]">{children}</tbody>
      </table>
    </div>
  );
}

// ---------- Start here ----------
export function StartHere({ s }: StepProps) {
  const sh = C.startHere;
  return (
    <div className="space-y-5">
      <Card title={sh.title} intro={<Intro sec={sh} />}><p className="text-sm text-[#566c66]">{sh.intro}</p></Card>
      <AiToConfirm s={s} />
      <Card title="The steps">
        <ol className="space-y-3">{sh.steps.map((x: any) => <li key={x.n} className="flex gap-3 text-sm"><span className="mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-[#137070] text-xs font-bold text-white">{x.n}</span><span><strong>{x.step}.</strong> {x.what}</span></li>)}</ol>
      </Card>
      <div className="grid gap-5 lg:grid-cols-2">
        <Card title="Ground rules"><ul className="list-disc space-y-2 pl-5 text-sm">{sh.groundRules.map((r: string) => <li key={r}>{r}</li>)}</ul></Card>
        <Card title="Check in with Wildflower facilities support"><ul className="space-y-3 text-sm">{sh.checkIns.map((x: any) => <li key={x.when}><strong>{x.when}.</strong> {x.what}</li>)}</ul></Card>
      </div>
      <Card title="What to look for in a space"><ul className="space-y-2 text-sm">{sh.factors.map((f: any) => <li key={f.n}><strong>{f.factor}</strong> {f.what}</li>)}</ul></Card>
      <Card title="Words you'll hear"><dl className="grid gap-3 text-sm sm:grid-cols-2">{sh.glossary.map((g: any) => <div key={g.term}><dt className="font-semibold">{g.term}</dt><dd className="text-[#566c66]">{g.meaning}</dd></div>)}</dl></Card>
    </div>
  );
}

/** Every value the AI filled in, so the team can check them in one place. Hidden until there is one. */
function AiToConfirm({ s }: { s: FacilitiesState }) {
  const marks = aiMarks(s);
  if (!marks.length) return null;
  const open = marks.filter((m) => !m.confirmed).length;
  const at = (path: string) => path.split(".").reduce<any>((o, p) => (o == null ? undefined : o[p]), s);
  return (
    <Card title="Values filled in by AI" right={<Badge tone={open ? "warn" : "good"}>{open ? `${open} to confirm` : "All confirmed"}</Badge>}
      intro="AI read these from your documents. AI can be wrong: check each one against its source, then tick it. Typing over a value makes it yours.">
      <ul className="divide-y divide-[#eef2ee]">
        {marks.map((m) => {
          const f = aiFieldName(m.path), v = at(m.path);
          return (
            <li key={m.path} className="py-2.5 text-sm">
              <div className="flex flex-wrap items-baseline justify-between gap-2"><span><strong>{f.label}</strong>: {v === null || v === undefined || v === "" ? "–" : String(v)}</span><TabLink to={f.step}>{tab(f.step)}</TabLink></div>
              <AiTag path={m.path} />
            </li>
          );
        })}
      </ul>
    </Card>
  );
}

// ---------- Prework 1 ----------
export function Prework1({ s, c }: StepProps) {
  const p = s.prework1, o = C.prework1.options;
  return (
    <div className="space-y-5">
      <Card title="Our school" intro={<Intro sec={C.prework1} />}>
        <Grid>
          <TextField path="prework1.schoolName" value={p.schoolName} label="School name" />
          <TextField path="prework1.cityState" value={p.cityState} label="City and state" />
          <SelectField path="prework1.program" value={p.program} options={o.program} label="Program" />
          <SelectField path="prework1.schoolType" value={p.schoolType} options={o.schoolType} label="School type" />
          <SelectField path="prework1.licensed" value={p.licensed} options={o.licensed} label="Licensed program?" help={C.prework1.licensedNote} />
          <TextField path="prework1.openingDate" value={p.openingDate} type="date" label="Opening date" help="Your timeline works back from this date." />
          <TextField path="prework1.facilitiesContact" value={p.facilitiesContact} label="Wildflower facilities contact" />
        </Grid>
      </Card>
      <Card title="Roles" intro={C.prework1.rolesIntro}>
        {/* One box per role, full width, so the boxes are wide enough to read and grow as you type. */}
        <div className="space-y-4">
          {p.roles.map((r, i) => (
            <div key={i} className="rounded-lg border border-[#eef2ee] p-3">
              <div className="grid gap-3 md:grid-cols-3">
                <TextField path={`prework1.roles.${i}.role`} value={r.role} label="Role" multiline />
                <TextField path={`prework1.roles.${i}.who`} value={r.who} label="Who" multiline />
                <TextField path={`prework1.roles.${i}.adviceFrom`} value={r.adviceFrom} label="Advice from" multiline />
              </div>
              {r.bigPicture || r.year0 || r.onceOpen ? (
                <dl className="mt-3 grid gap-3 text-sm md:grid-cols-3">
                  {([["Big picture", r.bigPicture], ["Year 0", r.year0], ["Once open", r.onceOpen]] as const).map(([k, v]) => v ? <div key={k}><dt className="text-xs font-semibold uppercase tracking-wide text-[#566c66]">{k}</dt><dd className="mt-0.5 leading-relaxed text-[#294844]">{v}</dd></div> : null)}
                </dl>
              ) : null}
            </div>
          ))}
        </div>
      </Card>
      <Card title="Your team" intro={C.prework1.teamIntro}>
        <Table head={["Role", "Name", "Contact", "Status", "Notes"]}>
          {p.team.map((t, i) => (
            <tr key={i}>
              <td className={`${td} text-xs`}>{t.role}</td>
              <td className={td}><TextField path={`prework1.team.${i}.name`} value={t.name} /></td>
              <td className={td}><TextField path={`prework1.team.${i}.contact`} value={t.contact} /></td>
              <td className={td}><SelectField path={`prework1.team.${i}.status`} value={t.status} options={o.teamStatus} /></td>
              <td className={td}><TextField path={`prework1.team.${i}.notes`} value={t.notes} /></td>
            </tr>
          ))}
        </Table>
      </Card>
    </div>
  );
}

// ---------- Timeline ----------
export function Timeline({ s, c }: StepProps) {
  const p = s.prework1, o = C.prework1.options;
  return (
    <div className="space-y-5">
      <Card title="Timeline" intro={C.prework1.timelineIntro}>
        <div className="mb-4 max-w-xs"><TextField path="prework1.openingDate" value={p.openingDate} type="date" label="Opening date" help={C.prework1.openingNote} /></div>
        {!p.openingDate ? <Note tone="warn">Enter your opening date above to see dates.</Note> : null}
        <Table head={["Milestone", "Weeks before opening", "Date", "Status", "Who", "Notes"]}>
          {p.milestones.map((m, i) => {
            const r = c.timeline.milestones[i];
            return (
              <tr key={i} className={r.overdue ? "bg-[#fbe4e1]" : ""}>
                <td className={`${td} font-medium`}>{C.prework1.milestones[i].name}</td>
                <td className={td}>{r.weeks}</td>
                <td className={`${td} whitespace-nowrap`}>{usDate(r.date)}{r.overdue ? <span className="ml-2"><Badge tone="bad">Overdue</Badge></span> : null}</td>
                <td className={td}><SelectField path={`prework1.milestones.${i}.status`} value={m.status} options={o.milestoneStatus} /></td>
                <td className={td}><TextField path={`prework1.milestones.${i}.who`} value={m.who} /></td>
                <td className={td}><TextField path={`prework1.milestones.${i}.notes`} value={m.notes} multiline /></td>
              </tr>
            );
          })}
        </Table>
      </Card>
      {p.schoolType === "Charter" ? (
        <Card title="Charter milestones">
          <Table head={["Milestone", "Weeks before opening", "Date", "Status", "Who", "Notes"]}>
            {p.charterMilestones.map((m, i) => (
              <tr key={i} className={c.timeline.charter[i]?.overdue ? "bg-[#fbe4e1]" : ""}>
                <td className={`${td} font-medium`}>{C.prework1.charterMilestones[i]?.name ?? "Other"}</td>
                <td className={td}><NumField path={`prework1.charterMilestones.${i}.weeks`} value={m.weeks} /></td>
                <td className={`${td} whitespace-nowrap`}>{usDate(c.timeline.charter[i]?.date ?? "")}</td>
                <td className={td}><SelectField path={`prework1.charterMilestones.${i}.status`} value={m.status} options={o.milestoneStatus} /></td>
                <td className={td}><TextField path={`prework1.charterMilestones.${i}.who`} value={m.who} /></td>
                <td className={td}><TextField path={`prework1.charterMilestones.${i}.notes`} value={m.notes} multiline /></td>
              </tr>
            ))}
          </Table>
        </Card>
      ) : null}
    </div>
  );
}

// ---------- Prework 2 ----------
export function Prework2({ s, c, set, canEdit, removeRow }: StepProps) {
  const P = C.prework2;
  return (
    <div className="space-y-5">
      <Card title="Licensing rules in your state" intro={<Intro sec={P} />}>
        <div className="mb-4 space-y-2 text-sm">
          <div className="flex flex-wrap gap-3">{P.links.map((l: any, k: number) => <a key={k} className="text-[#137070] underline" href={l.url} target="_blank" rel="noreferrer">{l.label}</a>)}</div>
          <details className="rounded-lg border border-[#cbdad4] p-3"><summary className="cursor-pointer font-semibold">What to say when you call the licensing office</summary><p className="mt-2 text-[#566c66]">{P.licensingCall}</p></details>
          <p className="text-[#566c66]">{P.connectNote}</p>
        </div>
        <LicensingFromGuide s={s} />
        <Table head={["Topic", "Question", "Answer", "Notes"]}>
          {s.prework2.licensing.map((l, i) => (
            <tr key={i}>
              <td className={`${td} font-medium`}>{P.licensing[i].topic}</td>
              <td className={`${td} text-xs text-[#566c66]`}>{P.licensing[i].question}</td>
              <td className={`${td} w-48`}>{i === 4 ? <SelectField path={`prework2.licensing.${i}.answer`} value={l.answer} options={P.outdoorOptions} /> : <TextField path={`prework2.licensing.${i}.answer`} value={l.answer} placeholder={[0, 3, 5].includes(i) ? "number" : ""} />}</td>
              <td className={td}><TextField path={`prework2.licensing.${i}.notes`} value={l.notes} multiline /></td>
            </tr>
          ))}
        </Table>
        <p className="mt-3 text-xs text-[#566c66]">{P.staffingNote}</p>
      </Card>
      <CityGuideCard s={s} />
      <Card title="Must-haves and nice-to-haves" intro={P.requirementsIntro}>
        <Table head={["Space or feature", "Kind", "Sq ft", "Notes", ""]}>
          {s.prework2.requirements.map((r, i) => (
            <tr key={i}>
              <td className={td}><TextField path={`prework2.requirements.${i}.name`} value={r.name} /></td>
              <td className={`${td} w-40`}><SelectField path={`prework2.requirements.${i}.kind`} value={r.kind} options={["Must have", "Nice to have"]} /></td>
              <td className={`${td} w-24`}><NumField path={`prework2.requirements.${i}.sqft`} value={r.sqft} /></td>
              <td className={td}><TextField path={`prework2.requirements.${i}.notes`} value={r.notes} multiline /></td>
              <td className={td}>{canEdit ? <button className="text-xs text-[#8a2a1f] hover:underline" onClick={() => removeRow("prework2.requirements", i)}>Remove</button> : null}</td>
            </tr>
          ))}
        </Table>
        {canEdit ? <button className="mt-3 text-sm font-semibold text-[#137070] hover:underline" onClick={() => set({ path: `prework2.requirements.${s.prework2.requirements.length}`, value: { name: "", kind: "Must have", sqft: null, notes: "" } })}>+ Add a row</button> : null}
        <div className="mt-4"><Grid><Stat label="Must-haves, sq ft" value={num(c.prework2.mustHaveSqft)} /><Stat label="Nice-to-haves, sq ft" value={num(c.prework2.niceSqft)} /></Grid></div>
      </Card>
    </div>
  );
}

// ---------- Our school ----------
const ASSUMPTIONS: [keyof FacilitiesState["school"], string, "num" | "pct" | "money"][] = [
  ["guidelinePct", "38", "pct"], ["closePts", "39", "pct"], ["yearlyIncrease", "40", "pct"], ["sqftPerChild", "41", "num"], ["bathrooms", "43", "num"], ["sqftPerBathroom", "44", "num"],
  ["wallsPct", "45", "pct"], ["rangeLowPct", "46", "pct"], ["rangeHighPct", "47", "pct"], ["monthsLicensing", "50", "num"], ["monthsConstruction", "51", "num"], ["monthsDesign", "52", "num"],
  ["monthsLoiToLease", "53", "num"], ["monthsSearch", "54", "num"], ["nnnPct", "64", "pct"], ["modGrossPct", "65", "pct"], ["grossPct", "66", "pct"], ["utilitiesPerSqft", "67", "money"],
];
export function OurSchool({ s, c }: StepProps) {
  const t = s.school, o = c.school, N = C.ourSchool.notes;
  return (
    <div className="space-y-5">
      <Card title="Enrollment and revenue" intro={<Intro sec={C.ourSchool} />}>
        <fieldset>
          <legend className="mb-1 text-xs font-semibold uppercase tracking-wide text-[#566c66]">Children enrolled</legend>
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-5">{t.children.map((k, i) => <NumField key={i} path={`school.children.${i}`} value={k} label={`Year ${i + 1}`} />)}</div>
          <span className="mt-1 block text-xs leading-snug text-[#566c66]">{N.children}</span>
        </fieldset>
        <div className="mt-4"><Grid>
          <NumField path="school.tuition" value={t.tuition} kind="money" label="Average tuition per child, year 1" help={N.tuition} />
          <NumField path="school.otherRevenue" value={t.otherRevenue} kind="money" label="Other reliable revenue per year" help={N.otherRevenue} />
          <NumField path="school.classrooms" value={t.classrooms} label="Classrooms" />
        </Grid></div>
      </Card>
      <Card title="What you need">
        <Grid cols={4}>
          <Stat big label="Space needed, sq ft" value={num(o.spaceNeeded)} help={N.spaceNeeded} />
          <Stat label="Range that works" value={`${num(o.rangeLow)} to ${num(o.rangeHigh)}`} help={N.range} />
          <Stat label="With nice-to-haves" value={num(o.withNice)} help={N.withNice} />
          <Stat label="Child-size toilets" value={o.missing.toilets ? <span className="text-sm">{LICENSING_BLANK}</span> : o.toilets} help={N.toilets} />
          <Stat label="Outdoor play, sq ft" value={o.missing.outdoor ? <span className="text-sm">{LICENSING_BLANK}</span> : num(o.outdoorNeeded)} help={N.outdoor} />
          <Stat big label="Guideline for space, year 3" value={`${money(o.guidelineYear3Monthly)}/mo`} help={`${money(o.guidelineYear3)} a year. ${N.guideline}`} />
        </Grid>
      </Card>
      <Card title="Revenue by year">
        <Table head={["", ...o.children.map((_, i) => `Yr ${i + 1}`)]}>
          <tr><td className={`${td} font-medium`}>Children</td>{o.children.map((k, i) => <td key={i} className={td}>{k}</td>)}</tr>
          <tr><td className={`${td} font-medium`}>Tuition revenue</td>{o.tuitionRevenue.map((k, i) => <td key={i} className={td}>{money(k)}</td>)}</tr>
          <tr><td className={`${td} font-medium`}>Total revenue</td>{o.totalRevenue.map((k, i) => <td key={i} className={`${td} font-semibold`}>{money(k)}</td>)}</tr>
        </Table>
      </Card>
      <Card title="Assumptions">
        <details><summary className="cursor-pointer text-sm font-semibold text-[#137070]">Wildflower's defaults (change only if you have better numbers)</summary>
          <div className="mt-4"><Grid cols={3}>{ASSUMPTIONS.map(([k, row, kind]) => <NumField key={k} path={`school.${k}`} value={t[k] as number} kind={kind} label={C.ourSchool.assumptionLabels[row]} help={C.ourSchool.assumptionNotes?.[row]} />)}</Grid></div>
        </details>
      </Card>
    </div>
  );
}

// ---------- spaces ----------
function useSpaces(s: FacilitiesState) {
  const filled = s.spaces.map((sp, i) => ({ sp, i })).filter((x) => x.sp.address);
  const next = s.spaces.findIndex((sp) => !sp.address);
  return { filled, next };
}

export function Search({ s, c, set, canEdit }: StepProps) {
  const H = C.search.help, O = C.search.options;
  const { filled, next } = useSpaces(s);
  const [adding, setAdding] = useState("");
  return (
    <div className="space-y-5">
      <Card title="Search and screen" intro={<Intro sec={C.search} />}>
        <Note tone="warn"><Linkify text={`${C.search.cdfiWarning} ${C.search.cdfiUrl}`} /></Note>
        <details className="mt-3 rounded-lg border border-[#cbdad4] p-3 text-sm"><summary className="cursor-pointer font-semibold">What to say when you call the zoning office</summary><p className="mt-2 text-[#566c66]">{C.search.zoningCall}</p></details>
      </Card>
      <CityGuideSummary s={s} />
      {filled.map(({ sp, i }) => {
        const r = c.spaces[i].screen!;
        return (
          <Card key={i} title={`Space ${i + 1}`} right={<Badge>{r.result}</Badge>}>
            <Grid cols={4}>
              <TextField path={`spaces.${i}.address`} value={sp.address} label="Address or name" />
              <TextField path={`spaces.${i}.link`} value={sp.link} type="url" label="Listing link" help={H["Listing link"]} />
              <SelectField path={`spaces.${i}.cdfi`} value={sp.cdfi} options={O.cdfi} label="In a CDFI investment area?" help={H["In a CDFI investment area?"]} />
              <TextField path={`spaces.${i}.priorUse`} value={sp.priorUse} label="What it was used for before" />
              <NumField path={`spaces.${i}.sqft`} value={sp.sqft} label="Rentable sq ft" help={H["Rentable sq ft"]} />
              <SelectField path={`spaces.${i}.leaseType`} value={sp.leaseType} options={O.leaseType} label="Lease type" help={H["Lease type"]} />
              <NumField path={`spaces.${i}.askingRent`} value={sp.askingRent} kind="money" label="Asking rent per sq ft per year" />
              <SelectField path={`spaces.${i}.zoning`} value={sp.zoning} options={O.zoning} label="Zoning: is a school already allowed?" help={H["Zoning: is a school already allowed here?"]} />
            </Grid>
            <div className="mt-2"><CdfiCheck address={sp.address} /></div>
            <ZoningFirstRead s={s} i={i} />
            <div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
              <Stat label="Size" value={r.size || "–"} />
              <Stat label="Costs on top of rent" value={r.extra === null ? "–" : `${money(r.extra, 2)}/sq ft`} />
              <Stat label="Rough monthly, year 1" value={money(r.monthly)} />
              <Stat label="% of revenue, year 3" value={pct(r.pctY3)} />
              <Stat label="Asking rent that fits by year 3" value={money(r.fitRent, 2)} help="A first look: base rent only, before repairs, with the cost at the guideline in year 3." />
            </div>
            <div className="mt-3"><Note tone={toneOf(r.result)}>{r.why}</Note></div>
            <ListingFill s={s} i={i} on="search" />
          </Card>
        );
      })}
      {canEdit && next >= 0 ? (
        <Card title={filled.length ? "Add another space" : "Add your first space"}>
          <div className="flex gap-2">
            <input className="flex-1 rounded-md border border-[#cbdad4] px-3 py-2 text-sm" placeholder="Address or name of the space" value={adding} onChange={(e) => setAdding(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter" && adding.trim()) { set({ path: `spaces.${next}.address`, value: adding.trim() }); setAdding(""); } }} />
            <button className="rounded-md bg-[#137070] px-4 py-2 text-sm font-semibold text-white disabled:opacity-50" disabled={!adding.trim()} onClick={() => { set({ path: `spaces.${next}.address`, value: adding.trim() }); setAdding(""); }}>Add</button>
          </div>
          <p className="mt-2 text-xs text-[#566c66]">Up to {MAX_SPACES} spaces. Keep at least three in play.</p>
          <ListingFill key={next} s={s} i={next} on="search" creating />
        </Card>
      ) : null}
    </div>
  );
}

function NoSpaces() { return <Note tone="warn">Add spaces on <TabLink to="search">{tab("search")}</TabLink> first.</Note>; }

/** Where a renovation number came from: the estimator, or the contractor quotes entered on Visit and check. */
function renoSource(v: { quotesCount: number; niceQuotesCount: number; reno: { required: number; nice: number } }, which: "required" | "nice") {
  const n = which === "required" ? v.quotesCount : v.niceQuotesCount;
  if (n > 0) return `Average of ${n} contractor quote${n === 1 ? "" : "s"}`;
  if (which === "nice" && v.quotesCount > 0) return "Not in the contractor quotes";
  return v.reno.required === 0 && v.reno.nice === 0 ? "Estimate (nothing entered yet)" : "Estimate";
}

export function Visit({ s, c }: StepProps) {
  const H = C.visit.help, O = C.visit.options;
  const { filled } = useSpaces(s);
  return (
    <div className="space-y-5">
      <Card title="Visit and check" intro={<Intro sec={C.visit} />}>
        <Note>{C.visit.sunlightNote}</Note>
        <div className="mt-3 grid gap-3 text-sm sm:grid-cols-2">
          <details className="rounded-lg border border-[#cbdad4] p-3"><summary className="cursor-pointer font-semibold">Questions for the building department</summary><p className="mt-2 text-[#566c66]">{C.visit.buildingCall}</p></details>
          <details className="rounded-lg border border-[#cbdad4] p-3"><summary className="cursor-pointer font-semibold">Questions for the licensing office</summary><p className="mt-2 text-[#566c66]">{C.visit.licensingCall}</p></details>
        </div>
      </Card>
      <CityGuideSummary s={s} />
      {!filled.length ? <NoSpaces /> : null}
      {filled.map(({ sp, i }) => {
        const r = c.spaces[i].visit!;
        return (
          <Card key={i} title={`Space ${i + 1}: ${sp.address}`} right={<Badge>{r.result}</Badge>}>
            <h4 className="mb-2 text-sm font-semibold">The 10 checks</h4>
            <div className="grid gap-2 sm:grid-cols-2">
              {C.visit.checks.map((ck: any, k: number) => (
                <div key={k} className="flex items-center justify-between gap-3 rounded-md border border-[#eef2ee] px-3 py-1.5">
                  <span className="text-sm" title={ck.help}>{ck.label}</span>
                  <div className="w-36 shrink-0"><SelectField path={`spaces.${i}.checks.${k}`} value={sp.checks[k]} options={O.check} /></div>
                </div>
              ))}
            </div>
            <div className="mt-4"><Grid cols={3}>
              <SelectField path={`spaces.${i}.mustHaves`} value={sp.mustHaves} options={O.mustHaves} label="Meets our must-haves?" help={C.visit.mustHaveHelp} />
              <SelectField path={`spaces.${i}.zoningLetter`} value={sp.zoningLetter} options={O.zoningLetter} label="Zoning in writing?" help={H["Do you have zoning in writing?"]} />
              <TextField path={`spaces.${i}.cityWork`} value={sp.cityWork} label="Work the city requires" help={H["What work does the city require?"]} />
              <SelectField path={`spaces.${i}.licensingOk`} value={sp.licensingOk} options={O.licensingOk} label="Licensing office says it can work?" help={H["Has the licensing office said the space can work?"]} />
              <NumField path={`spaces.${i}.classroomSqft`} value={sp.classroomSqft} label="Classroom sq ft in this space" help={H["Classroom square feet in this space"]} />
              <NumField path={`spaces.${i}.outdoorSqft`} value={sp.outdoorSqft} label="Outdoor play sq ft here" help={H["Outdoor play square feet at this space"]} />
            </Grid></div>
            <h4 className="mb-2 mt-5 text-sm font-semibold">Contractor quotes</h4>
            <p className="mb-2 text-sm text-[#566c66]">No contractor quotes yet? <TabLink to="reno">Estimate renovation costs</TabLink> on the next tab. Replace the estimate with at least two quotes. Sunlight requires two for a renovation loan.</p>
            <div className="grid gap-3 sm:grid-cols-3">
              {sp.quotes.map((q, k) => (
                <div key={k} className="space-y-2 rounded-lg border border-[#eef2ee] p-3">
                  <div className="text-xs font-semibold text-[#566c66]">Contractor {k + 1}</div>
                  <NumField path={`spaces.${i}.quotes.${k}.required`} value={q.required} kind="money" label="Required to open" />
                  <NumField path={`spaces.${i}.quotes.${k}.nice`} value={q.nice} kind="money" label="Nice to have" />
                </div>
              ))}
            </div>
            <QuoteReader s={s} i={i} />
            <DraftEmails s={s} c={c} i={i} />
            <div className="mt-3"><TextField path={`spaces.${i}.visitNotes`} value={sp.visitNotes} multiline label="Visit notes" /></div>
            <div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
              <Stat label="Quotes received" value={r.quotesCount} />
              <Stat label="Required renovations" value={money(r.requiredEst)} source={renoSource(r, "required")} />
              <Stat label="Nice-to-have renovations" value={money(r.niceEst)} source={renoSource(r, "nice")} />
              <Stat label="Children it can be licensed for" value={r.licensedFor ?? "–"} />
              <Stat label="Zoning and licensing" value={<Badge>{r.approvals}</Badge>} />
            </div>
            <div className="mt-3"><Note tone={toneOf(r.result)}>{r.next}</Note></div>
          </Card>
        );
      })}
    </div>
  );
}

// ---------- Can we afford this space? ----------
const COUNTER: [keyof FacilitiesState["afford"]["counter"], string, "num" | "money" | "pct"][] = [
  ["sqft", "Rentable sq ft", "num"], ["rent", "Rent per sq ft per year, year 1 ($)", "money"], ["increase", "Rent increase each year", "pct"], ["nnn", "NNN per sq ft per year, year 1 ($)", "money"],
  ["cam", "CAM per sq ft per year, year 1 ($)", "money"], ["utilities", "Utilities per year ($)", "money"], ["freeMonths", "Free rent in the offer (months)", "num"], ["leaseYears", "Length of lease (years)", "num"], ["monthsBeforeOpening", "Months between rent start and opening", "num"],
];
export function Afford({ s, c }: StepProps) {
  const H = C.afford.help, SH = C.afford.summaryHelp, TH = C.afford.termHelp;
  const { filled } = useSpaces(s);
  const L = c.lease;
  const ownNumbers = Object.values(s.afford.counter).some((v) => v !== null);
  return (
    <div className="space-y-5">
      <Card title="Can we afford this space?" intro={<Intro sec={C.afford} />} />
      {!filled.length ? <NoSpaces /> : null}
      {filled.map(({ sp, i }) => {
        const r = c.spaces[i].offer!, v = c.spaces[i].visit!;
        return (
          <Card key={i} title={`Space ${i + 1}: ${sp.address}`} right={<Badge>{r.result}</Badge>}>
            <Grid cols={4}>
              <NumField path={`spaces.${i}.rentOffered`} value={sp.rentOffered} kind="money" label="Rent offered per sq ft, year 1" help={H["Rent offered per sq ft per year, year 1 ($)"]} placeholder={sp.askingRent === null ? "" : `asking ${sp.askingRent}`} />
              <NumField path={`spaces.${i}.rentIncrease`} value={sp.rentIncrease} kind="pct" label="Rent increase each year" help={H["Rent increase each year"]} />
              <NumField path={`spaces.${i}.nnn`} value={sp.nnn} kind="money" label="NNN per sq ft per year" help={H["NNN: taxes and insurance per sq ft per year ($)"]} />
              <NumField path={`spaces.${i}.cam`} value={sp.cam} kind="money" label="CAM per sq ft per year" help={H["CAM: shared upkeep per sq ft per year ($)"]} />
              <NumField path={`spaces.${i}.utilities`} value={sp.utilities} kind="money" label="Utilities per year" />
              <NumField path={`spaces.${i}.freeMonths`} value={sp.freeMonths} label="Free rent (months)" help={H["Free rent in the offer (months)"]} />
              <NumField path={`spaces.${i}.leaseYears`} value={sp.leaseYears} label="Lease length (years)" />
              <NumField path={`spaces.${i}.monthsBeforeOpening`} value={sp.monthsBeforeOpening} label="Months of rent before opening" help={H["Months between rent start and opening"]} />
              <SelectField path={`spaces.${i}.personalGuarantee`} value={sp.personalGuarantee} options={["Yes", "No", "Don't know"]} label="Personal guarantee required?" help={H["Personal guarantee required?"]} />
              <NumField path={`spaces.${i}.deposit`} value={sp.deposit} kind="money" label="Security deposit" />
              <NumField path={`spaces.${i}.ti`} value={sp.ti} kind="money" label="Landlord money toward renovations" help={H["Landlord money toward renovations ($)"]} />
              <NumField path={`spaces.${i}.ranking`} value={sp.ranking} label="Our ranking" />
            </Grid>
            <div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
              <Stat label="Monthly cost, year 1" value={money(r.monthlyY1)} />
              <Stat label="% of revenue, year 1" value={pct(r.pctY1)} />
              <Stat label="% of revenue, year 3" value={pct(r.pctY3)} />
              <Stat label="Starting rent that fits by year 3" value={money(r.fitRent, 2)} help="The year 1 base rent that puts the cost at the guideline in year 3, before repairs. The every-year table below adds repairs, so its number can be lower, and years 1 and 2 can still be above the guideline." />
              <Stat label="Required renovations, after landlord money" value={money(r.requiredReno)} source={renoSource(v, "required")} />
              <Stat label="All renovations, after landlord money" value={money(r.allReno)} source={v.quotesCount > 0 ? renoSource(v, "required") : "Estimate"} />
              <Stat label="NNN and CAM used" value={<>{money(r.nnn + r.cam, 2)}/sq ft{r.nnnCamEstimate.label ? <span className="block text-xs font-normal">{r.nnnCamEstimate.label}</span> : null}</>} help={H["NNN used ($ per sq ft)"]} />
            </div>
            <div className="mt-3"><TextField path={`spaces.${i}.offerNotes`} value={sp.offerNotes} multiline label="Notes on the offer" /></div>
            <div className="mt-3"><Note tone={toneOf(r.result)}>{r.next}</Note></div>
            <ListingFill s={s} i={i} on="afford" />
          </Card>
        );
      })}
      {filled.length ? (
        <Card title="Every year of the lease" right={L.status ? <Badge>{L.status}</Badge> : null}>
          <div className="mb-4 max-w-xs">
            <SelectField path="afford.selected" value={String(s.afford.selected)} options={filled.map(({ i }) => String(i + 1))} label="Space to look at" />
            <p className="mt-1 text-xs text-[#566c66]">{L.selectedName}</p>
          </div>
          {/* Lead with what to ask for; the what-if inputs are tucked away under "Try your own numbers". */}
          <AskForNote s={s} />
          <details className="mb-4 rounded-lg border border-[#cbdad4] p-3" open={ownNumbers || undefined}><summary className="cursor-pointer text-sm font-semibold">Try your own numbers{ownNumbers ? " (in use below)" : ""}</summary>
            <p className="mt-2 text-xs text-[#566c66]">Leave a box blank to use the landlord's number. The table below uses what you type here.</p>
            <div className="mt-3"><Grid cols={3}>{COUNTER.map(([k, label, kind]) => <NumField key={k} path={`afford.counter.${k}`} value={s.afford.counter[k]} kind={kind} label={label} help={TH[label]} placeholder={String(L.from[k] ?? "")} />)}</Grid></div>
          </details>
          <Note tone={toneOf(L.status)}>{ownNumbers ? <strong>With your own numbers: </strong> : null}{L.message}</Note>
          <div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <Stat label="Required renovations" value={money(L.summary.requiredReno)} help={SH["Required renovations, after landlord money ($)"]} source={c.spaces[L.selectedIndex]?.visit ? renoSource(c.spaces[L.selectedIndex].visit!, "required") : undefined} />
            <Stat label="Rent before opening" value={money(L.summary.rentBeforeOpening)} help={SH["Rent before opening ($)"]} />
            <Stat label="Cost of the space, year 3" value={money(L.summary.costY3)} />
            <Stat label="% of revenue, year 3" value={pct(L.summary.pctY3)} />
          </div>
          <div className="mt-4">
            <Table head={["Year", "Children", "Revenue", "Rent", "Free rent", "NNN", "CAM", "Utilities", "Repairs", "Total cost", "% of revenue", ""]}>
              {L.years.filter((y) => y.inLease).map((y) => (
                <tr key={y.year}>
                  <td className={td}>{y.year}</td><td className={td}>{y.children}</td><td className={td}>{money(y.revenue)}</td>
                  <td className={td}>{money(-y.rent)}</td><td className={td}>{y.free ? money(y.free) : "–"}</td><td className={td}>{money(-y.nnn)}</td><td className={td}>{money(-y.cam)}</td>
                  <td className={td}>{money(-y.utilities)}</td><td className={td}>{money(-y.repairs)}</td><td className={`${td} font-semibold`}>{money(y.total)}</td>
                  <td className={td}>{pct(y.pct)}</td><td className={td}><Badge tone={y.compare === "Over" ? "bad" : y.compare === "Tight" ? "warn" : "good"}>{y.compare}</Badge></td>
                </tr>
              ))}
            </Table>
          </div>
          <details className="mt-4"><summary className="cursor-pointer text-sm font-semibold text-[#137070]">Assumptions for this table</summary>
            <div className="mt-3"><Grid cols={3}>
              <NumField path="afford.nnnCamIncrease" value={s.afford.nnnCamIncrease} kind="pct" label="NNN and CAM increase each year" />
              <NumField path="afford.utilRepairsIncrease" value={s.afford.utilRepairsIncrease} kind="pct" label="Utilities and repairs increase each year" />
              <NumField path="afford.repairs" value={s.afford.repairs} kind="money" label="Repairs and maintenance, year 1" />
            </Grid></div>
          </details>
        </Card>
      ) : null}
      {/* The same question box as on Making an offer: questions here are about the offer, so they are kept with it. */}
      <QuestionBox step="loi" />
    </div>
  );
}

// ---------- Estimate renovation costs ----------
export function Reno({ s, c }: StepProps) {
  const { filled } = useSpaces(s);
  const [pick, setPick] = useState(filled[0]?.i ?? 0);
  const R = C.reno, r = c.spaces[pick].reno;
  return (
    <div className="space-y-5">
      <Card title="Estimate renovation costs" intro={<Intro sec={R} />}>
        {!filled.length ? <NoSpaces /> : (
          <>
            <div className="mb-4 max-w-sm"><Label label="Space">
              <select className="w-full rounded-md border border-[#cbdad4] px-2.5 py-1.5 text-sm" value={pick} onChange={(e) => setPick(Number(e.target.value))}>{filled.map(({ sp, i }) => <option key={i} value={i}>Space {i + 1}: {sp.address}</option>)}</select>
            </Label></div>
            <Table head={["Item", "Unit", "Low $ per unit", "High $ per unit", "Kind", "Amount for this space"]}>
              {s.reno.items.map((it, k) => (
                <tr key={k}>
                  <td className={td}><div className="font-medium">{it.item}</div><div className="text-xs text-[#566c66]">{it.help}</div></td>
                  <td className={`${td} text-xs`}>{it.unit}</td>
                  <td className={`${td} w-28`}><NumField path={`reno.items.${k}.low`} value={it.low} kind="money" /></td>
                  <td className={`${td} w-28`}><NumField path={`reno.items.${k}.high`} value={it.high} kind="money" /></td>
                  <td className={`${td} w-36`}><SelectField path={`reno.items.${k}.kind`} value={it.kind} options={["Required", "Nice to have"]} /></td>
                  <td className={`${td} w-32`}><NumField path={`spaces.${pick}.renoAmounts.${k}`} value={s.spaces[pick].renoAmounts[k]} /></td>
                </tr>
              ))}
            </Table>
            <div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
              <Stat label="Construction, low" value={money(r.low)} /><Stat label="Construction, high" value={money(r.high)} /><Stat label="Planning number" value={money(r.plan)} help={R.help["Construction, planning number"]} />
              <Stat label="Architect, permits, fees" value={money(r.soft)} /><Stat label="Extra for surprises" value={money(r.contingency)} help={R.help["Extra for surprises"]} />
              <Stat big label="Total estimate" value={money(r.total)} /><Stat label="Required to open" value={money(r.required)} /><Stat label="Nice to have" value={money(r.nice)} />
            </div>
            <div className="mt-4"><Grid><NumField path="reno.softPct" value={s.reno.softPct} kind="pct" label="Architect, permits and fees (% of construction)" /><NumField path="reno.contingencyPct" value={s.reno.contingencyPct} kind="pct" label="Extra for surprises (%)" /></Grid></div>
          </>
        )}
      </Card>
      <Card title="Paying for renovations" intro={R.fundingNote}>
        <Table head={["Source", "Status", "Notes"]}>
          {s.reno.funding.map((f, k) => (
            <tr key={k}><td className={td}><div className="font-medium">{R.funding[k].source}</div><div className="text-xs text-[#566c66]">{R.funding[k].help}</div></td>
              <td className={`${td} w-40`}><SelectField path={`reno.funding.${k}.status`} value={f.status} options={R.fundingStatus} /></td>
              <td className={td}><TextField path={`reno.funding.${k}.notes`} value={f.notes} multiline /></td></tr>
          ))}
        </Table>
      </Card>
      <LocalFundingCard s={s} />
    </div>
  );
}

// ---------- Making an offer (LOI) ----------
export function Loi({ s, c }: StepProps) {
  const L = c.loi, T = C.loi;
  return (
    <div className="space-y-5">
      <Card title="Making an offer" intro={<Intro sec={T} />} right={L.status ? <Badge>{L.status}</Badge> : null}>
        {L.space ? <p className="mb-3 text-sm">For <strong>{L.space}</strong>, the space picked on <TabLink to="afford">{tab("afford")}</TabLink>.</p> : null}
        <Note tone="good"><strong>The one thing to push on:</strong> {L.push}</Note>
        <div className="mt-3 flex flex-wrap gap-4 text-sm"><a className="font-semibold text-[#137070] underline" href={T.sampleLoiUrl} target="_blank" rel="noreferrer">Open the sample letter of intent</a></div>
        <p className="mt-3 text-sm text-[#566c66]">{T.involveNote}</p>
        <div className="mt-3"><Note tone="warn">{T.lawyerNote}</Note></div>
      </Card>
      <LoiLetter s={s} c={c} />
      <DocReviews kind="school_loi" s={s} c={c} />
      <Card title="Your offer" intro="The toolkit fills in each term from your numbers. Type over any of them to use your own wording.">
        <Table head={["Term", "Your offer", "Why"]}>
          {T.terms.map((t: any) => {
            const auto = L.terms[t.term] ?? t.offer;
            const own = s.loi.overrides[t.term] ?? "";
            return (
              <tr key={t.term}>
                <td className={`${td} font-medium`}><div className="text-xs text-[#566c66]">{t.section}</div>{t.term}</td>
                <td className={`${td} w-72`}><TextField path={`loi.overrides.${t.term}`} value={own} placeholder={auto} />{L.notes[t.term] ? <div className="mt-1 text-xs text-[#566c66]">{L.notes[t.term]}</div> : null}</td>
                <td className={`${td} text-xs text-[#566c66]`}>{t.source}</td>
              </tr>
            );
          })}
        </Table>
      </Card>
      <div className="grid gap-5 lg:grid-cols-2">
        <Card title="How landlords see a new school"><ul className="list-disc space-y-2 pl-5 text-sm">{T.framing.map((f: string) => <li key={f}>{f}</li>)}</ul></Card>
        <Card title="Your credibility package" intro={T.brochureNote}>
          {s.loi.credibility.map((x, k) => (
            <div key={k} className="mb-2 grid grid-cols-[1fr_9rem] items-center gap-2"><span className="text-sm">{T.credibility[k]}</span><SelectField path={`loi.credibility.${k}.status`} value={x.status} options={T.credibilityStatus} /></div>
          ))}
        </Card>
      </div>
      <DocReviews kind="landlord_loi" s={s} c={c} />
      <QuestionBox step="loi" />
      <OtherSchoolsCard s={s} />
      <Tracker s={s} c={c} />
    </div>
  );
}

// ---------- Lease checklist ----------
export function Lease({ s, c }: StepProps) {
  const L = C.lease, r = c.leaseChecklist;
  return (
    <div className="space-y-5">
      <Card title="Lease checklist" intro={<Intro sec={L} />}>
        <div className="mb-4"><Note tone="warn">{L.lawyerNote}</Note></div>
        <div className="max-w-md"><TextField path="lease.deal" value={s.lease.deal} label="Which deal you're checking" /></div>
        <div className="mt-4 grid gap-3 sm:grid-cols-3">
          <Stat label="Deal-breakers not yet OK" value={<Badge tone={r.dealBreakersOpen ? "bad" : "good"}>{String(r.dealBreakersOpen)}</Badge>} />
          <Stat label="Must-negotiate problems" value={<Badge tone={r.mustNegotiateProblems ? "warn" : "good"}>{String(r.mustNegotiateProblems)}</Badge>} />
          <Stat label="Not checked yet" value={r.notChecked} />
        </div>
      </Card>
      <QuestionBox step="lease" />
      <OtherSchoolsCard s={s} />
      {L.items.map((it: any, k: number) => (
        <Card key={k} title={`${it.n}. ${it.term}`} right={<Badge tone={it.priority === "Deal-breaker" ? "bad" : it.priority === "Must negotiate" ? "warn" : "plain"}>{it.priority}</Badge>}>
          <div className="grid gap-4 text-sm lg:grid-cols-[1fr_16rem]">
            <div className="space-y-1.5"><p>{it.means}</p><p className="text-[#566c66]"><strong>Why it matters:</strong> {it.why}</p><p><strong>Ask for:</strong> {it.ask}</p><AgreedTerms s={s} n={it.n} /></div>
            <div className="space-y-2"><SelectField path={`lease.items.${k}.status`} value={s.lease.items[k].status} options={L.status} label="Status" /><TextField path={`lease.items.${k}.notes`} value={s.lease.items[k].notes} multiline label="Notes" /></div>
          </div>
        </Card>
      ))}
      {/* Check a draft lease: the checklist above, plus what it doesn't catch. Kept at the bottom, after the terms. */}
      <DocReviews kind="draft_lease" s={s} c={c} />
    </div>
  );
}

// ---------- After we sign ----------
const DATE_FIELDS = new Set(["Lease signed", "Lease start date", "Rent start date", "Next rent increase date", "Yearly extra-charges statement due", "Insurance certificate renewal date"]);
export function After({ s, c }: StepProps) {
  const A = C.after, r = c.after;
  const computedField: Record<string, string> = { "Lease end": usDate(r.leaseEnd) || "–", "Renewal notice deadline": usDate(r.renewalDeadline) || "–", "Days until the renewal deadline": r.daysToRenewal === null ? "–" : String(r.daysToRenewal) };
  return (
    <div className="space-y-5">
      <DocReviews kind="signed_lease" s={s} c={c} />
      <Card title="Key lease dates and numbers" intro={<Intro sec={A} />}>
        {r.renewalSoon ? <div className="mb-4"><Note tone="bad">The renewal notice deadline is {usDate(r.renewalDeadline)}, {r.daysToRenewal} days away. Decide now whether to renew, and check in with Wildflower facilities support.</Note></div> : null}
        <Grid cols={3}>
          {A.fields.map((f: any) => f.label in computedField
            ? <Stat key={f.label} label={f.label} value={computedField[f.label]} help={f.help} />
            : <TextField key={f.label} path={`after.fields.${f.label}`} value={s.after.fields[f.label] ?? ""} type={DATE_FIELDS.has(f.label) ? "date" : "text"} label={f.label} help={f.help} />)}
        </Grid>
        <LeaseCalendar s={s} c={c} />
      </Card>
      <Card title="Licensing questions" intro={A.licensingSource}>
        {(() => { let k = -1; return A.licensing.map((l: any, i: number) => {
          if (!l.question) return <h4 key={i} className="mb-2 mt-4 text-sm font-semibold">{l.topic}</h4>;
          k++; const idx = k;
          return <div key={i} className="mb-3 grid gap-2 lg:grid-cols-2"><p className="text-sm">{l.question}</p><TextField path={`after.licensing.${idx}.answer`} value={s.after.licensing[idx]?.answer ?? ""} multiline /></div>;
        }); })()}
      </Card>
      <Card title="Before opening: walk-through" intro={A.checklistIntro} right={<Badge tone="plain">{r.checklistDone} done</Badge>}>
        {A.checklist.map((it: any, k: number) => it.header
          ? <h4 key={k} className="mb-2 mt-5 text-sm font-semibold first:mt-0">{it.item}</h4>
          : <div key={k} className="mb-2 grid items-center gap-2 lg:grid-cols-[1fr_8rem_12rem_14rem]"><span className="text-sm">{it.item}</span>
              <SelectField path={`after.checklist.${k}.done`} value={s.after.checklist[k].done} options={A.checklistStatus} />
              <TextField path={`after.checklist.${k}.owner`} value={s.after.checklist[k].owner} placeholder="Who" />
              <TextField path={`after.checklist.${k}.notes`} value={s.after.checklist[k].notes} placeholder="Notes" /></div>)}
      </Card>
      <ShareTermsCard />
    </div>
  );
}

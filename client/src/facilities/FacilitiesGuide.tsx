import { useContext, useState } from "react";
import { BookOpen } from "lucide-react";
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { computeAll, type Computed } from "@shared/facilities/calc";
import { CONTENT as C } from "@shared/facilities/content";
import type { FacilitiesState } from "@shared/facilities/model";
import { priorityFit, priorityReview } from "@shared/facilities/priorities";
import { propertyId, propertyView } from "@shared/facilities/property";
import { responsibilities } from "@shared/facilities/responsibilities";
import type { StepKey } from "@shared/facilities/steps";
import { api, type Loi } from "./api";
import { Card, Note, ProjectCtx, TabLink, money, pct } from "./ui";

const sections: Record<StepKey, string> = {
  start: "Getting started", prework1: "Team and timeline", prework2: "Before you visit",
  school: "What kind of space will work?", search: "Our search", visit: "Visit checklist",
  reno: "Renovations", afford: "Costs and terms", loi: "Offer letter and negotiation",
  lease: "Lease review", after: "After signing",
};

const support = {
  shortlist: {
    name: "Shortlist", to: "search", when: "When two or three spaces look promising",
    ask: "Which costs or approvals could change our opening date? What should we ask each owner to cover?",
    prepare: "Bring the choices that fit your school best, including what you still need to check. Keep other options open while you negotiate.",
  },
  offer: {
    name: "Letter of intent", to: "loi", when: "Before sending or signing an offer",
    ask: "Which terms should we push for? Could anything in this letter bind us?",
    prepare: "Bring the latest draft, the owner’s requests and the terms you’re trying. Ask facilities support to join the negotiation and a lawyer to review the letter.",
  },
  lease: {
    name: "Lease", to: "lease", when: "After legal review and before board ratification",
    ask: "What changed since we negotiated? Is every promise in writing?",
    prepare: "Compare the draft lease, agreed terms and your lawyer’s comments. Resolve open issues before bringing the agreement to the board for ratification.",
  },
  opening: {
    name: "After opening", to: "after", when: "If rent gets tight, a notice arrives or you may move or grow",
    ask: "What do we need to do now, and which deadlines matter?",
    prepare: "Have the signed lease, dates and any notice handy. Contact facilities support promptly. Talk with your lawyer before answering a landlord notice.",
  },
} as const;
type Moment = keyof typeof support;

type Topic = { title: string; text: string; to: StepKey; list?: readonly string[] };
const firstCall: Topic = {
  title: "What to ask on the first call", to: "search",
  text: "Ask for a floor plan and the full monthly cost before you travel. Try these questions.",
  list: [
    "We’re opening a Montessori school. Has a school used this building before? Would the owner consider it?",
    "How much space can children use? Can you send a plan with exits, bathrooms and outdoor access?",
    "What does rent cover? How much were the extra charges last year? What work would the owner pay for?",
    "When could we start work, and when would we owe rent?",
  ],
};
const rentCheck = "Compare Year 5 base rent with operating expenses at full enrollment. Look more closely above 13%, especially as rent approaches 20%. Check cash at your planned enrollment separately, including the months before opening.";
const costlyLease: Topic = {
  title: "How to spot a costly lease", to: "afford",
  text: "Ask about taxes, insurance, shared upkeep, utilities and repairs. Find out who pays to make the space licensable. Ask the landlord to cover the roof, structure and major building systems.",
  list: ["For example, $2,000 in monthly rent plus $450 in taxes, insurance and shared upkeep costs $2,450 before utilities and repairs. Check whether the owner already included any of those charges.", rentCheck, "Never sign a personal guarantee. Bring a real estate lawyer and facilities support into negotiations before you send an offer."],
};

// Use the same questions and checklists as the workspace. Keep workbook directions out of the guide.
const groups: { name: string; topics: Topic[] }[] = [
  { name: "Ground rules", topics: [
    { title: "Where should we look?", to: "search", text: "Ask families, schools, churches and community centers about space. Try commercial listings such as LoopNet and Crexi. A tenant’s broker can find options, arrange visits and negotiate. Confirm who represents you and who pays the fee." },
    { title: "Who coordinates the search?", to: "prework1", text: "The Facility role holder coordinates the search. The person responsible for a decision seeks advice from people affected by it and people with expertise. One person can take several responsibilities.",
      list: responsibilities.map(r => `${r.label} — ${r.before} After opening · ${r.after} Advice from ${r.advice}.`) },
    { title: "How early should we start?", to: "prework1", text: "Work back from opening day. The starting timeline assumes light renovations. Check design, permit, inspection and licensing lead times. A change of use can add months. Line up a lawyer and contractor early." },
    { title: "Which buildings should we rule out?", to: "prework2", text: "Check which ages can learn together, staffing ratios, usable classroom area, bathrooms and outdoor access. Ask the licensor whether a park could count. Keep your school’s must-haves and wishes separate from local requirements. Verify suggested rules with the agency.",
      list: C.prework2.licensing.map(r => r.topic.startsWith("Charter") ? `For charter schools — ${r.question}` : r.question) },
    { title: "Why keep three spaces in play?", to: "search", text: "Alternatives give you bargaining power. Favor sites where school use is already permitted. Allow for growth without paying for more space than you can use. Review two or three promising options with facilities support." },
    firstCall, costlyLease,
  ] },
  { name: "Visits and renovations", topics: [
    { title: "What should we ask the city and lender?", to: "visit", text: "Get written zoning confirmation for this address. A hearing, variance or rezoning can delay opening or fail. Seek a land-use lawyer’s advice before pursuing one. Check the CDFI investment area map for each address if seeking community financing. With Sunlight, confirm written zoning and loan release conditions with the lender.",
      list: [C.search.zoningCall, C.visit.buildingCall, C.visit.licensingCall] },
    { title: "What should we look for on a visit?", to: "visit", text: "Bring a contractor. Measure each room and distinguish rentable area from the floor children can use. Ask the licensor to review the floor plan for this address.",
      list: C.visit.checks.map(r => `${r.label} — ${r.help}`) },
    { title: "How much work will we have to pay for?", to: "reno", text: "Ask at least two contractors to walk the same site and quote the same required work. Fund what you need to open first. Allow for design, permits, delays and unexpected costs. Have a lawyer review the construction contract before signing.",
      list: C.reno.items.map(r => `${r.item} — ${r.help}`) },
    { title: "Who could help pay for renovations?", to: "reno", text: "Ask when funds arrive. You may have to pay the contractor before anyone reimburses you.", list: C.reno.funding.map(r => `${r.source} — ${r.help}`) },
  ] },
  { name: "Making an offer", topics: [
    { title: "When should rent start?", to: "afford", text: "Ask for rent to start at opening or at least after licensing. Check whether other charges start when you get the keys. Explain how an early rent break makes regular payments more likely later. Wait for the landlord’s counteroffer before lowering your request." },
    { title: "How do we protect the teachers?", to: "loi", text: "Never sign a personal guarantee. It puts your savings and credit at risk. Request removal. If the owner wants more security, check the cash impact and refund terms of a larger deposit with a lawyer and facilities support." },
    { title: "What belongs in a letter of intent (LOI)?", to: "loi", text: "Resolve deal-breakers early. Even a short letter can bind you to a deposit, confidentiality or exclusivity. Ask a lawyer and facilities support to review before sending or signing.", list: C.loi.terms.map(t => t.term) },
    { title: "How do we explain the school to a landlord?", to: "loi", text: "Show how the school will cover rent and prepare the building. Request the current Wildflower landlord brochure. Use enrollment totals and protect family details.", list: C.loi.credibility },
  ] },
  { name: "Lease and opening", topics: [
    { title: "How do we know the lease matches?", to: "lease", text: "Check every promise against the draft. Confirm zoning and licensing or secure a lawyer-reviewed right to leave if approvals fall through. Have counsel review leases, subleases, church use agreements and license agreements. After board ratification, sign in the school’s legal name.",
      list: C.lease.items.map(r => `${r.term} — ${r.term === "Rent and yearly increases" ? rentCheck + " Ask for fixed increases of 3% or less." : r.means + " " + r.why + " " + r.ask}`) },
    { title: "What does the licensor need before we open?", to: "after", text: "Check who must sign each form and when to schedule inspections.", list: C.after.licensing.map(r => r.question).filter(Boolean) },
    ...C.after.checklist.filter(r => r.header).map(r => {
      const start = C.after.checklist.indexOf(r) + 1;
      const end = C.after.checklist.findIndex((item, i) => i >= start && item.header);
      return { title: r.item, text: "Walk through before opening. Give each unresolved item an owner.", to: "after" as const, list: C.after.checklist.slice(start, end < 0 ? undefined : end).map(item => item.item) };
    }),
  ] },
  { name: "When to check in with facilities support", topics: Object.values(support).map(m => ({ title: m.name, text: `${m.when}. ${m.prepare} ${m.ask}`, to: m.to })) },
  { name: "Glossary", topics: [
    ...C.startHere.glossary.map((r): Topic => ({
      title: r.term, text: r.meaning,
      to: r.term === "Zoning letter" ? "visit" : r.term.includes("renovations") || r.term === "Contingency" ? "reno" : "loi",
    })),
    { title: "CDFI", to: "search", text: "A community development financial institution is a mission lender. Some lenders check whether your address is in an eligible investment area. Confirm the actual conditions before counting on the loan." },
    { title: "Gross or modified gross lease", to: "afford", text: "Gross rent usually covers taxes, insurance and shared upkeep. Under a modified gross lease you may pay some costs separately. Ask for a written list of what you owe and how it can increase." },
    { title: "Rent abatement", to: "afford", text: "A break on base rent for an agreed period. Check when the break starts and which other charges you still owe." },
  ] },
];

const summary = "cursor-pointer py-2 font-semibold text-[#005651] hover:underline";
const button = "inline-flex items-center justify-center gap-2 rounded-lg border border-[#7AD1CC] bg-white px-3 py-2 text-sm font-semibold text-[#005651] hover:bg-[#E0F4F3]";

function Answer({ topic }: { topic: Topic }) {
  return <>
    <p>{topic.text}</p>
    {topic.list?.length ? <ul className="list-disc space-y-1 pl-5">{topic.list.map(line => <li key={line}>{line}</li>)}</ul> : null}
  </>;
}

function Guide({ goTo }: { goTo?: (key: StepKey) => void }) {
  const [query, setQuery] = useState("");
  const search = query.trim().toLowerCase();
  const matches = groups.map(group => ({
    ...group,
    topics: group.topics.flatMap(topic => {
      if ([group.name, topic.title, topic.text].some(t => t.toLowerCase().includes(search))) return [topic];
      const list = topic.list?.filter(item => item.toLowerCase().includes(search));
      return list?.length ? [{ ...topic, list }] : [];
    }),
  })).filter(group => group.topics.length);
  const count = matches.reduce((n, group) => n + group.topics.length, 0);
  return <>
    <div className="space-y-2">
      <DialogTitle className="pr-7 text-[#005651]">Facilities guide</DialogTitle>
      <DialogDescription>Choose a question or look up a lease term. Ask facilities support for advice at any point.</DialogDescription>
      <label className="block text-sm font-semibold">Search the guide
        <input type="search" value={query} onChange={e => setQuery(e.target.value)} placeholder="Try zoning, notice or NNN"
          className="mt-1 w-full rounded-md border border-[#C6C6C6] bg-white px-3 py-2 font-normal focus:ring-2 focus:ring-[#007E77]" />
      </label>
      <div role="status" className="text-sm text-[#6B6B6B]">{!count ? "No matching guidance. Try a shorter term." : search ? `${count} ${count === 1 ? "topic" : "topics"} found` : null}</div>
    </div>
    <div key={search} className="min-h-0 space-y-5 overflow-y-auto break-words pr-2 text-sm leading-relaxed" tabIndex={0} aria-label="Guide topics" role="region">
      {matches.map(group => <section key={group.name}>
        <h3 className="font-semibold text-[#6B6B6B]">{group.name}</h3>
        {group.topics.map(topic => <details key={topic.title} open={count === 1} className="border-b border-[#EAEAEA]">
          <summary className={summary}>{topic.title}</summary>
          <div className="space-y-2 pb-3">
            <Answer topic={topic} />
            {goTo && <DialogClose asChild><button type="button" className="font-semibold text-[#007E77] underline" onClick={() => goTo(topic.to)}>Open {sections[topic.to]}</button></DialogClose>}
          </div>
        </details>)}
      </section>)}
    </div>
  </>;
}

export function GuideButton({ goTo }: { goTo?: (key: StepKey) => void }) {
  const project = useContext(ProjectCtx);
  return <Dialog>
    <DialogTrigger asChild><button type="button" className={button}><BookOpen size={16} aria-hidden />Facilities guide</button></DialogTrigger>
    <DialogContent className="max-h-[90dvh] w-[94vw] max-w-2xl grid-rows-[auto_minmax(0,1fr)] overflow-hidden p-4 sm:p-6">
      <Guide goTo={goTo ?? project.goTo} />
    </DialogContent>
  </Dialog>;
}

export function GettingStartedAdvice() {
  return <div className="space-y-4">
    <Card title="When to check in" intro="Ask Wildflower facilities support for advice at any time. These four moments are especially useful.">
      {Object.values(support).map(m => <details key={m.name} className="border-t border-[#EAEAEA] py-1 text-sm leading-relaxed">
        <summary className={summary}>{m.name}<span className="block pl-4 font-normal text-[#515151]">{m.when}</span></summary>
        <div className="space-y-2 pb-2 pl-4"><p>{m.prepare}</p><p>{m.ask}</p><TabLink to={m.to}>Open {sections[m.to]}</TabLink></div>
      </details>)}
    </Card>
    <Card title="Finding a good fit" intro="Start where a school is already allowed. Keep three options in play so you have room to negotiate.">
      {[firstCall, costlyLease].map(topic => <details key={topic.title} className="border-t border-[#EAEAEA] text-sm leading-relaxed">
        <summary className={summary}>{topic.title}</summary>
        <div className="space-y-2 pb-3"><Answer topic={topic} /><TabLink to={topic.to}>Open {sections[topic.to]}</TabLink></div>
      </details>)}
    </Card>
  </div>;
}

type CheckInProps = { moment: Moment; s: FacilitiesState; indices: number[] };

function Fact({ label, value }: { label: string; value?: string | null }) {
  return <div className="grid gap-x-3 border-t border-[#EAEAEA] py-1 sm:grid-cols-2">
    <dt className="text-[#515151]">{label}</dt>
    <dd className="whitespace-pre-wrap font-medium">{value || "To check"}</dd>
  </div>;
}

function Dates({ s, c }: { s: FacilitiesState; c: Computed }) {
  const f = s.after.fields;
  return <>
    <dl>
      <Fact label="Lease starts" value={f["Lease start date"]} />
      <Fact label="Rent starts" value={f["Rent start date"]} />
      <Fact label="Next rent increase" value={f["Next rent increase date"]} />
      <Fact label="Estimated lease end" value={c.after.leaseEnd} />
      <Fact label="Estimated renewal notice deadline" value={c.after.renewalDeadline} />
      <Fact label="Right to leave early, and notice needed" value={f["Right to leave early, and notice needed"]} />
    </dl>
    {c.after.renewalSoon && <Note tone="warn">Check the renewal notice now. The estimated deadline {c.after.daysToRenewal != null && c.after.daysToRenewal < 0 ? "has passed" : "is less than a year away"}.</Note>}
    <p>Check all dates and notice instructions against the signed lease. If you received a notice, check its own deadline with your lawyer right away.</p>
  </>;
}

// Fetch the existing letter only when requested. Reading it never creates a
// version, uploads a document or changes the offer's status.
function SavedLetter({ project, site }: { project: string; site: string }) {
  const [letter, setLetter] = useState<Loi | null>();
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  async function read() {
    setBusy(true);
    setFailed(false);
    try {
      const deal = await api.deal(project, site);
      setLetter(deal.lois[0] ?? null);
    } catch {
      setFailed(true);
    } finally {
      setBusy(false);
    }
  }
  return <details>
    <summary className={summary}>Last saved letter of intent</summary>
    {letter ? <>
      <p className="mb-2 font-semibold">Version {letter.n} · {letter.status}</p>
      <p className="whitespace-pre-wrap">{letter.body}</p>
    </> : letter === null ? <p>No saved letter at this address yet.</p> : <>
      {failed && <p role="alert">Couldn’t load the letter. Try again or check the offer in this property.</p>}
      <button type="button" className={button} disabled={busy} onClick={read}>{busy ? "Loading…" : "Read the saved letter"}</button>
    </>}
  </details>;
}

function Negotiation({ s, c, lease }: { s: FacilitiesState; c: Computed; lease: boolean }) {
  const { id } = useContext(ProjectCtx);
  const site = propertyId(s, c.lease.selectedIndex);
  const { used } = c.lease;
  const space = s.spaces[c.lease.selectedIndex];
  return <>
    {lease ? <>
      <h4 className="font-semibold">Questions for your lawyer</h4>
      <p>{c.leaseChecklist.dealBreakersOpen} deal-breakers still open · {c.leaseChecklist.mustNegotiateProblems} problems to negotiate</p>
      <dl>{C.lease.items.map((item, j) => {
        const check = s.lease.items[j];
        if (check.status === "N/A" || (check.status === "OK" && !check.notes)) return null;
        return <Fact key={item.term} label={item.term} value={[check.status || "To check", check.notes].filter(Boolean).join(" · ")} />;
      })}</dl>
    </> : <>
      <h4 className="font-semibold">Terms you’re trying</h4>
      <dl>
        <Fact label="Base rent per square foot per year" value={s.afford.counter.rent != null || space.rentOffered != null || space.askingRent != null ? money(used.rent, 2) : null} />
        <Fact label="Months of free base rent" value={String(s.afford.counter.freeMonths ?? space.freeMonths ?? "")} />
        <Fact label="Owner’s deposit request" value={space.deposit != null ? money(space.deposit) : null} />
        <Fact label="Owner’s renovation contribution" value={space.ti != null ? money(space.ti) : null} />
        <Fact label="Personal guarantee requested" value={space.personalGuarantee} />
        {space.offerNotes && <Fact label="Offer notes" value={space.offerNotes} />}
      </dl>
      <details><summary className={summary}>Review suggested terms and your edits</summary>
        <p>Compare these terms with the latest letter. Separate edits to the letter may differ. Ask your lawyer about deposits, exclusivity and a way out if approvals fail.</p>
        <dl>{C.loi.terms.map(row => <Fact key={row.term} label={row.term}
          value={s.loi.overrides[row.term]?.trim() || c.loi.terms[row.term as keyof typeof c.loi.terms] || row.offer} />)}</dl>
      </details>
    </>}
    {id && <SavedLetter key={id + "/" + site} project={id} site={site} />}
    <details><summary className={summary}>Compare requests, replies and agreed terms</summary>
      {s.loi.tracker.some(row => row.asked || row.response || row.agreed)
        ? <dl>{s.loi.tracker.map((row, j) => (row.asked || row.response || row.agreed)
          ? <Fact key={C.loi.tracker[j]} label={C.loi.tracker[j]} value={`Asked · ${row.asked || "To check"}\nOwner · ${row.response || "To check"}\nAgreed · ${row.agreed || "To check"}`} />
          : null)}</dl>
        : <p>No negotiation terms recorded yet.</p>}
    </details>
  </>;
}

// Project the chosen property before calculating. In particular, a neighboring
// address must never inherit another space’s counteroffer or renovation plan.
function SpacePreview({ s: project, i, moment }: { s: FacilitiesState; i: number; moment: Moment }) {
  const s = propertyView(project, i);
  const c = computeAll(s);
  const space = s.spaces[i];
  const { visit } = c.spaces[i];
  const terms = c.lease;
  const priorities = priorityReview(s, i);
  const problems = C.visit.checks.filter((_, j) => space.checks[j] === "Problem").map(item => item.label);
  return <section className="space-y-2 rounded-lg border border-[#EAEAEA] bg-white p-3">
    <h3 className="text-base font-semibold text-[#005651]">{space.address}</h3>
    {moment === "opening" ? <Dates s={s} c={c} /> : <>
      {space.personalGuarantee === "Yes" && <Note tone="bad">The owner wants a personal guarantee. Never sign one. Ask for removal.</Note>}
      <dl>
        <Fact label={Object.values(s.afford.counter).some(x=>x!=null) ? "Estimated monthly cost with your proposed terms" : "Estimated monthly cost in Year 1"} value={terms?.monthlyTotal != null ? money(terms.monthlyTotal) : null} />
        <Fact label="Estimated cash needed before opening" value={terms?.upfront != null ? money(terms.upfront) : null} />
        {terms?.upfront != null && terms.untilReimbursed != null && terms.untilReimbursed > terms.upfront &&
          <Fact label="If you pay first and the owner reimburses you later" value={money(terms.untilReimbursed)} />}
        <Fact label="Year 5 base rent as a share of operating expenses at full enrollment" value={terms?.rentShare != null ? pct(terms.rentShare) : null} />
        <Fact label="In a CDFI investment area" value={space.cdfi} />
        <Fact label="School use permitted" value={space.zoning} />
        <Fact label="Written zoning confirmation" value={space.zoningLetter} />
        <Fact label="Licensor confirmed the space works" value={space.licensingOk} />
        <Fact label="Work required by the city" value={space.cityWork} />
        <Fact label="Children who may fit by classroom area alone" value={visit?.licensedFor == null ? null : String(visit.licensedFor)} />
      </dl>
      {visit?.hasRequiredCost && visit.quotesCount < 2 && <p>Get {visit.quotesCount === 1 ? "a second quote" : "two quotes"} for the same required work.</p>}
      {!visit?.hasRequiredCost && <p>Confirm the cost of work needed to open. Ask two contractors for comparable quotes.</p>}
      {problems.length > 0 && <p>Visit concerns · {problems.join(", ")}</p>}
      <p className="font-semibold">{priorityFit(s, i)}</p>
      {priorities && <p className="whitespace-pre-wrap">{priorities}</p>}
      {moment !== "shortlist" && <Negotiation s={s} c={c} lease={moment === "lease"} />}
    </>}
  </section>;
}

function Preview({ s, indices, moment }: CheckInProps) {
  const { when, ask, prepare, name } = support[moment];
  const shortlist = moment === "shortlist";
  const options = [...new Set(indices)].filter(i => s.spaces[i]?.address.trim());
  const [chosen, setChosen] = useState(() => options.length > 3 ? [] : options.map(i => propertyId(s, i)));
  const selected = shortlist ? options.filter(i => chosen.includes(propertyId(s, i))) : options.length === 1 ? options : [];
  return <>
    <DialogTitle className="pr-7 leading-tight text-[#005651]">{name} · Private preview</DialogTitle>
    <DialogDescription>Opening this preview sends nothing and leaves access unchanged. Review recipients, documents and permissions separately before sharing.</DialogDescription>
    <div className="min-h-0 space-y-3 overflow-y-auto break-words pr-2 text-sm leading-relaxed" role="region" aria-label="Check-in details" tabIndex={0}>
      <p><strong>{when}.</strong> {prepare}</p>
      <Note tone="good"><strong>Ask facilities support</strong><p>{ask}</p></Note>
      {shortlist && options.length > 0 && <fieldset>
        <legend className="font-semibold">Choose up to three spaces to review</legend>
        {options.map(i => {
          const id = propertyId(s, i);
          const checked = selected.includes(i);
          return <label key={id} className="flex items-start gap-2 py-1">
            <input type="checkbox" className="mt-1 accent-[#007E77]" checked={checked} disabled={!checked && selected.length >= 3}
              onChange={e => setChosen(e.target.checked ? [...chosen, id] : chosen.filter(key => key !== id))} />
            {s.spaces[i].address}
          </label>;
        })}
      </fieldset>}
      {!selected.length ? <p>{!options.length ? "Save a space in Our search to include its details." : shortlist ? "Choose a space to preview its details." : "Open one property to prepare for this check-in."}</p> :
        selected.map(i => <SpacePreview key={propertyId(s, i)} s={s} i={i} moment={moment} />)}
    </div>
  </>;
}

export function CheckIn(props: CheckInProps) {
  const { when, name } = support[props.moment];
  const { id } = useContext(ProjectCtx);
  return <Note tone="good">
    <div className="flex flex-wrap items-center justify-between gap-3">
      <div><p className="font-semibold">Check in with Wildflower facilities support</p><p>{when}</p></div>
      <Dialog>
        <DialogTrigger asChild><button type="button" className={button}>Preview check-in · {name}</button></DialogTrigger>
        <DialogContent className="max-h-[90dvh] w-[94vw] max-w-2xl grid-rows-[auto_auto_minmax(0,1fr)] overflow-hidden p-4 sm:p-6">
          <Preview key={id + "/" + props.moment} {...props} />
        </DialogContent>
      </Dialog>
    </div>
  </Note>;
}

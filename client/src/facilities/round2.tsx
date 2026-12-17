// The toolkit's second round: a licensing guide for the team's city (Prework 2), what other Wildflower schools got
// (steps 6 to 8), and facilities support's views on the guidance page (flagged answers, where schools get stuck,
// suggested playbook lessons, city guides to review).
import { useCallback, useContext, useEffect, useState } from "react";
import type { FacilitiesState } from "@shared/facilities/model";
import { stepLabel, tab } from "@shared/facilities/steps";
import { api, type CityGuideRow, type Flagged, type LessonRow, type OtherSchools, type StuckReport, type TermsStatus } from "./api";
import { useDeal } from "./deal";
import { AiTag, Badge, Card, EditCtx, GrowingText, Note, ProjectCtx, since, TabLink, useNow } from "./ui";
import { CONTENT } from "@shared/facilities/content";

const btn = "rounded-md bg-[#007E77] px-4 py-2 text-sm font-semibold text-[#FFFFFF] hover:bg-[#005651] disabled:opacity-50";
const btn2 = "rounded-md border border-[#EAEAEA] bg-white px-4 py-2 text-sm font-semibold text-[#007E77] hover:bg-[#F7F7F7] disabled:opacity-50";
const input = "rounded-md border border-[#EAEAEA] bg-[#fffbe8] px-2.5 py-1.5 text-sm text-[#1A1A1A] focus:outline-none focus:ring-2 focus:ring-[#007E77]/40";
const box = "w-full rounded-md border border-[#EAEAEA] bg-[#fffbe8] px-2.5 py-1.5 text-sm text-[#1A1A1A] focus:outline-none focus:ring-2 focus:ring-[#007E77]/40";
const when = (iso: string | null) => (iso ? new Date(iso).toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" }) : "");

/** "Minneapolis, MN" → ["Minneapolis", "MN"]. */
export function splitPlace(text: string): [string, string] {
  const t = (text ?? "").trim(), i = t.lastIndexOf(",");
  return i > 0 ? [t.slice(0, i).trim(), t.slice(i + 1).trim()] : [t, ""];
}

// ---------- a city's licensing guide ----------
export function CityGuideView({ g }: { g: CityGuideRow }) {
  const G = g.guide;
  if (!G) return null;
  const cite = (ids: number[]) => ids.filter((i) => G.sources[i]).map((i) => <a key={i} href={G.sources[i].url} target="_blank" rel="noreferrer" className="ml-1 align-super text-[10px] font-semibold text-[#007E77] underline" title={G.sources[i].title}>[{i + 1}]</a>);
  return (
    <div className="space-y-4 text-sm">
      <p>{G.summary}</p>
      {G.sections.map((s) => (
        <div key={s.title}><h4 className="font-semibold">{s.title}</h4>
          <ul className="mt-1 list-disc space-y-1 pl-5">{s.points.map((p, k) => <li key={k}>{p.text}{cite(p.sources)}</li>)}</ul></div>
      ))}
      {G.offices.length ? <div><h4 className="font-semibold">Who to call</h4>
        <ul className="mt-1 space-y-1">{G.offices.map((o) => <li key={o.name}><strong>{o.name}</strong>: {o.handles}{o.website ? <> · <a className="text-[#007E77] underline" href={o.website} target="_blank" rel="noreferrer">website</a></> : null}{o.phone ? ` · ${o.phone}` : ""}</li>)}</ul></div> : null}
      {G.steps.length ? <div><h4 className="font-semibold">In what order</h4><ol className="mt-1 list-decimal space-y-1 pl-5">{G.steps.map((s, k) => <li key={k}>{s}</li>)}</ol></div> : null}
      {G.askTheOffices.length ? <div><h4 className="font-semibold">Ask the offices</h4><ul className="mt-1 list-disc space-y-1 pl-5">{G.askTheOffices.map((s, k) => <li key={k}>{s}</li>)}</ul></div> : null}
      {G.sources.length ? <details><summary className="cursor-pointer font-semibold text-[#007E77]">Sources ({G.sources.length})</summary>
        <ol className="mt-1 list-decimal space-y-0.5 pl-5 text-xs">{G.sources.map((s, k) => <li key={k}><a className="underline" href={s.url} target="_blank" rel="noreferrer">{s.title || s.url}</a>{s.official ? "" : " (not a government site)"}</li>)}</ol></details> : null}
    </div>
  );
}

function GuideStatus({ g }: { g: CityGuideRow }) {
  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center gap-2"><strong className="text-sm">{g.city}, {g.stateName}</strong>
        <Badge tone={g.reviewStatus === "reviewed" ? "good" : "warn"}>{g.status}</Badge>
        {g.builtAt ? <span className="text-xs text-[#6B6B6B]">Made {when(g.builtAt)}{g.reviewedAt ? ` · reviewed ${when(g.reviewedAt)}` : ""}</span> : null}</div>
      <AiTag source="official city and state sources, read by AI" />
      {/* The guide's intro for schools: made with AI, can be wrong, confirm with the offices. (g.note is the shorter server note.) */}
      <Note tone="warn">{CONTENT.prework2.cityGuideIntro}</Note>
      {g.reviewNote ? <Note>From Wildflower: {g.reviewNote}</Note> : null}
    </div>
  );
}

export function CityGuideCard({ s }: { s: FacilitiesState }) {
  const P = useContext(ProjectCtx);
  const info = useDeal(P.id);
  const [c0, s0] = splitPlace(s.prework1.cityState);
  const [city, setCity] = useState(c0);
  const [state, setState] = useState(s0);
  const [g, setG] = useState<CityGuideRow | null | undefined>(undefined);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  // Checking on a running build: after three failed checks in a row, stop and say why.
  const [pollErr, setPollErr] = useState<string | null>(null);
  const look = useCallback(async (ci: string, st: string) => {
    if (!ci.trim() || !st.trim()) { setG(null); return; }
    try { setG(await api.findCityGuide(ci, st)); setErr(null); setPollErr(null); } catch (e: any) { setG(null); setErr(e.message); }
  }, []);
  useEffect(() => { void look(c0, s0); }, [c0, s0, look]);
  const polling = g?.buildStatus === "running" && !pollErr;
  useEffect(() => {
    if (!polling || !g) return;
    let misses = 0;
    const t = setInterval(() => {
      void api.cityGuideById(g.id).then((x) => { misses = 0; if (x) setG(x); }).catch((e: any) => {
        if (++misses >= 3) setPollErr(`MyWildflower couldn't check on the guide: ${e?.message ?? "no answer"}.`);
      });
    }, 5000);
    return () => clearInterval(t);
  }, [polling, g?.id]);
  const now = useNow(g?.buildStatus === "running");
  const build = async () => {
    setBusy(true); setErr(null); setPollErr(null);
    try { setG(await api.buildCityGuide(g?.city ?? city, g?.state ?? state)); } catch (e: any) { setErr(e.message); } finally { setBusy(false); }
  };
  const canBuild = !!info?.features.ai || !!info?.isStaff;
  const tryAgain = canBuild ? <button className={btn2} disabled={busy} onClick={build}>{busy ? "Starting…" : "Try again"}</button>
    : <p className="text-sm text-[#6B6B6B]">Ask Wildflower facilities support to make it again.</p>;
  return (
    <Card title="Licensing guide for your city" intro={<>Zoning, licensing and building rules vary by city. Enter your city and state: if Wildflower already has a guide for it, you'll see it here; if not, the toolkit can make one from your state's licensing rules and official city and state sources. Each city's guide is kept, so the next school there gets it too.<ExampleGuide city={city} state={state} /></>}>
      {err ? <div className="mb-3"><Note tone="bad">{err}</Note></div> : null}
      <div className="flex flex-wrap items-end gap-2">
        <label className="text-xs font-semibold text-[#6B6B6B]">City<br /><input className={input} value={city} onChange={(e) => setCity(e.target.value)} placeholder="Minneapolis" /></label>
        <label className="text-xs font-semibold text-[#6B6B6B]">State<br /><input className={`${input} w-28`} value={state} onChange={(e) => setState(e.target.value)} placeholder="MN" /></label>
        <button className={btn2} disabled={!city.trim() || !state.trim()} onClick={() => look(city, state)}>Look it up</button>
      </div>
      <div className="mt-4">
        {g === undefined ? null : g === null ? (
          canBuild ? <div className="flex flex-wrap items-center gap-3"><span className="text-sm text-[#6B6B6B]">No guide for this city yet.</span><button className={btn} disabled={busy || !city.trim() || !state.trim()} onClick={build}>{busy ? "Starting…" : "Make a guide for my city"}</button></div>
            : <p className="text-sm text-[#6B6B6B]">No guide for this city yet. Ask Wildflower facilities support for one.</p>
        ) : g.buildStatus === "running" && (g.stuck || pollErr) ? <div className="space-y-2"><Note tone="bad">{pollErr ?? `Making the guide for ${g.city}, ${g.stateName} is taking longer than it should (${since(g.buildStartedAt, now)} so far), so it has probably stopped.`}</Note>{tryAgain}</div>
          : g.buildStatus === "running" ? <Note tone="warn">Making the guide for {g.city}, {g.stateName} now{g.buildStartedAt ? ` (${since(g.buildStartedAt, now)} so far)` : ""}. It reads official sources, so it takes a minute or three; this fills in by itself.</Note>
            : g.buildStatus === "failed" && !g.guide ? <div className="space-y-2"><Note tone="bad">{g.buildError ?? "Making the guide didn't work."}</Note>{tryAgain}</div>
              : <div className="space-y-4">{g.buildStatus === "failed" ? <Note tone="bad">Making this guide again didn't work, so this is the earlier one. {g.buildError ?? ""}</Note> : null}<GuideStatus g={g} /><CityGuideView g={g} /></div>}
      </div>
    </Card>
  );
}

/** A kept guide to show as an example of what a city guide looks like. Shown only when Wildflower has it. */
const EXAMPLE_PLACE: [string, string] = ["Minneapolis", "MN"];
function ExampleGuide({ city, state }: { city: string; state: string }) {
  const [g, setG] = useState<CityGuideRow | null>(null);
  const [open, setOpen] = useState(false);
  useEffect(() => { api.findCityGuide(...EXAMPLE_PLACE).then((x) => setG(x?.guide ? x : null)).catch(() => setG(null)); }, []);
  const same = city.trim().toLowerCase() === EXAMPLE_PLACE[0].toLowerCase() && state.trim().toUpperCase() === EXAMPLE_PLACE[1];
  if (!g || same) return null;
  return (
    <div className="mt-2">
      <button type="button" className="font-semibold text-[#007E77] underline" onClick={() => setOpen(!open)}>{open ? "Hide the example" : `See an example: the guide for ${g.city}, ${g.state}`}</button>
      {open ? <div className="mt-3 space-y-4 rounded-lg border border-[#EAEAEA] p-4 text-[#1A1A1A]"><GuideStatus g={g} /><CityGuideView g={g} /></div> : null}
    </div>
  );
}

/** The project's city guide in short, for the tabs after Prework 2: open it here, or go to Prework 2 to make one. */
export function CityGuideSummary({ s }: { s: FacilitiesState }) {
  const [city, state] = splitPlace(s.prework1.cityState);
  const [g, setG] = useState<CityGuideRow | null | undefined>(undefined);
  useEffect(() => {
    if (!city || !state) { setG(null); return; }
    let live = true;
    api.findCityGuide(city, state).then((x) => { if (live) setG(x); }).catch(() => { if (live) setG(null); });
    return () => { live = false; };
  }, [city, state]);
  const place = city && state ? `${city}, ${state}` : "";
  const muted = "text-sm text-[#6B6B6B]";
  const body = !place ? <p className={muted}>Add your city and state on <TabLink to="prework1">Prework 1</TabLink> to see its zoning, licensing and building guide here.</p>
    : g === undefined ? <p className={muted}>Loading…</p>
      : g === null ? <p className={muted}>No guide for {place} yet. <TabLink to="prework2">Make one on Prework 2</TabLink>.</p>
        : g.buildStatus === "running" ? <p className={muted}>The guide for {place} is being made. It shows on <TabLink to="prework2">Prework 2</TabLink> when it's done.</p>
          : !g.guide ? <p className={muted}>Making the guide for {place} didn't work. <TabLink to="prework2">Try again on Prework 2</TabLink>.</p>
            : <details><summary className="cursor-pointer text-sm font-semibold text-[#007E77]">Open the guide: zoning, licensing and building rules for {place}</summary><div className="mt-3 space-y-4"><GuideStatus g={g} /><CityGuideView g={g} /></div></details>;
  return <Card title={place ? `Licensing guide for ${place}` : "Licensing guide for your city"} right={g?.guide ? <Badge tone={g.reviewStatus === "reviewed" ? "good" : "warn"}>{g.status}</Badge> : null}>{body}</Card>;
}

// ---------- what other Wildflower schools got ----------
const fmt = (v: number | null, unit: string) => (v === null ? "–" : unit.startsWith("$") ? `$${v.toLocaleString("en-US", { maximumFractionDigits: 2 })}` : unit === "%" ? `${v}%` : v.toLocaleString("en-US"));

export function OtherSchoolsCard({ s }: { s: FacilitiesState }) {
  const [, st] = splitPlace(s.prework1.cityState);
  const [o, setO] = useState<OtherSchools | null>(null);
  useEffect(() => { api.otherSchools(st.length === 2 ? st.toUpperCase() : "").then(setO).catch(() => setO(null)); }, [st]);
  if (!o) return null;
  return (
    <Card title="What other Wildflower schools got" intro={o.enough ? `From ${o.schools} Wildflower schools that chose to share their terms without names (${o.scope}). The range is the middle half of those schools. Your space, market and budget decide what fits you.` : undefined}>
      {!o.enough ? <p className="text-sm text-[#6B6B6B]">Not enough schools have shared their terms yet. Ranges show once at least {o.minSchools} have. Once your letter is Agreed or Signed, you can share yours on {tab("after")} (no names, no address).</p> : (
        <>
          <table className="w-full text-sm"><thead><tr className="text-left text-xs uppercase tracking-wide text-[#6B6B6B]"><th className="py-1">Term</th><th>Range</th><th>Middle</th><th>Schools</th></tr></thead>
            <tbody className="divide-y divide-[#F0F0F0]">{o.stats.map((x) => <tr key={x.label}><td className="py-1.5">{x.label} <span className="text-xs text-[#6B6B6B]">({x.unit})</span></td><td>{fmt(x.low, x.unit)} to {fmt(x.high, x.unit)}</td><td className="font-semibold">{fmt(x.median, x.unit)}</td><td className="text-[#6B6B6B]">{x.n}</td></tr>)}</tbody></table>
          {o.guarantee ? <p className="mt-2 text-sm">Personal guarantee: {o.guarantee.yes} of {o.guarantee.n} schools signed one. Wildflower's rule is never to sign one.</p> : null}
        </>
      )}
    </Card>
  );
}

export function ShareTermsCard() {
  const P = useContext(ProjectCtx);
  const { canEdit } = useContext(EditCtx);
  const [t, setT] = useState<TermsStatus | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  useEffect(() => { if (P.id) api.terms(P.id).then(setT).catch(() => setT(null)); }, [P.id]);
  if (!t || (!canEdit && !t.shared)) return null;
  const go = async (fn: () => Promise<TermsStatus>) => { setBusy(true); setErr(null); try { setT(await fn()); } catch (e: any) { setErr(e.message); } finally { setBusy(false); } };
  const p = t.preview;
  const rows: [string, string][] = p ? [
    ["State", p.state || "–"], ["Year", String(p.year)], ["Where the letter stands", p.stage], ["Lease type", p.leaseType || "–"], ["Size", p.sqft === null ? "–" : `${p.sqft.toLocaleString()} sq ft`],
    ["Base rent", p.rentPerSqft === null ? "–" : `$${p.rentPerSqft} per sq ft per year`], ["Yearly increase", p.increasePct === null ? "–" : `${p.increasePct}%`], ["Free rent", p.freeMonths === null ? "–" : `${p.freeMonths} months`],
    ["Length of lease", p.leaseYears === null ? "–" : `${p.leaseYears} years`], ["Landlord money for renovations", p.tiPerSqft === null ? "–" : `$${p.tiPerSqft} per sq ft`], ["NNN and CAM", p.costsPerSqft === null ? "–" : `$${p.costsPerSqft} per sq ft per year`],
    ["Security deposit", p.depositMonths === null ? "–" : `${p.depositMonths} months of rent`], ["Personal guarantee", p.personalGuarantee === null ? "–" : p.personalGuarantee ? "Yes" : "No"],
  ] : [];
  return (
    <Card title="Help the next school: share your terms" right={t.shared ? <Badge tone="good">Shared {when(t.sharedAt)}</Badge> : null}
      intro="Other Wildflower schools can see ranges of what schools got (rent, free rent, landlord money for renovations and so on), never one school's terms, and never a name or an address. Only an owner can share, and can take it back at any time.">
      {err ? <div className="mb-3"><Note tone="bad">{err}</Note></div> : null}
      {t.why ? <p className="text-sm text-[#6B6B6B]">{t.why}</p> : null}
      {p ? <><p className="text-sm font-semibold">Exactly what would be shared</p>
        <table className="mt-1 w-full text-sm"><tbody className="divide-y divide-[#F0F0F0]">{rows.map(([k, v]) => <tr key={k}><td className="py-1 text-[#6B6B6B]">{k}</td><td>{v}</td></tr>)}</tbody></table></> : null}
      <div className="mt-3 flex flex-wrap gap-2">
        {t.canShare ? <button className={btn} disabled={busy} onClick={() => go(() => api.shareTerms(P.id))}>{t.shared ? "Update what we share" : "Share our terms (no names)"}</button> : null}
        {t.shared && P.role === "owner" ? <button className={btn2} disabled={busy} onClick={() => { if (window.confirm("Take your school's terms back out? Other schools' ranges won't include them any more.")) void go(() => api.withdrawTerms(P.id)); }}>Take them back</button> : null}
      </div>
    </Card>
  );
}

// ---------- for facilities support (the guidance page) ----------
export function StuckCard() {
  const [r, setR] = useState<StuckReport | null>(null);
  const [days, setDays] = useState(90);
  useEffect(() => { api.stuck(days).then(setR).catch(() => setR(null)); }, [days]);
  if (!r) return null;
  return (
    <Card title="Where schools get stuck" intro="From every project's question box, shared with Wildflower or not. Counts only; a question is listed only when at least two different schools asked it."
      right={<select className="rounded-md border border-[#EAEAEA] px-2 py-1 text-xs" value={days} onChange={(e) => setDays(Number(e.target.value))}><option value={30}>Last 30 days</option><option value={90}>Last 90 days</option><option value={365}>Last year</option></select>}>
      <div className="grid grid-cols-2 gap-3 text-sm sm:grid-cols-4">
        <div><div className="text-2xl font-semibold">{r.asked}</div><div className="text-xs text-[#6B6B6B]">questions from {r.projects} projects</div></div>
        <div><div className="text-2xl font-semibold">{r.byStep.loi} / {r.byStep.lease}</div><div className="text-xs text-[#6B6B6B]">on the letter / on the lease</div></div>
        <div><div className="text-2xl font-semibold">{r.escalated}</div><div className="text-xs text-[#6B6B6B]">sent to you and their lawyer</div></div>
        <div><div className="text-2xl font-semibold">{r.flagged}</div><div className="text-xs text-[#6B6B6B]">answers flagged ({r.openFlags} open)</div></div>
      </div>
      {r.reasons.length ? <><h4 className="mt-4 text-sm font-semibold">Why answers sent schools to you</h4><ul className="mt-1 text-sm">{r.reasons.map((x) => <li key={x.reason} className="flex justify-between border-b border-[#F0F0F0] py-1"><span>{x.reason}</span><span className="text-[#6B6B6B]">{x.n}</span></li>)}</ul></> : null}
      {r.common.length ? <><h4 className="mt-4 text-sm font-semibold">Asked by more than one school</h4><ul className="mt-1 text-sm">{r.common.map((x) => <li key={x.question} className="flex justify-between gap-3 border-b border-[#F0F0F0] py-1"><span>{x.question}</span><span className="whitespace-nowrap text-[#6B6B6B]">{x.n} times, {x.projects} schools</span></li>)}</ul></> : null}
    </Card>
  );
}

export function FlaggedCard() {
  const [list, setList] = useState<Flagged[] | null>(null);
  const [notes, setNotes] = useState<Record<string, string>>({});
  const [err, setErr] = useState<string | null>(null);
  const load = () => api.flagged().then(setList).catch((e) => setErr(e.message));
  useEffect(() => { void load(); }, []);
  const mark = async (f: Flagged, handled: boolean) => { try { await api.handleFlag(f.id, handled, notes[f.id] ?? f.staffNote); await load(); } catch (e: any) { setErr(e.message); } };
  return (
    <Card title="Flagged answers" intro="Answers a school said weren't right, from every project (flagging sends the question and answer to you). Open ones first. A flag may also suggest a playbook lesson (above).">
      {err ? <div className="mb-3"><Note tone="bad">{err}</Note></div> : null}
      {list === null ? <p className="text-sm text-[#6B6B6B]">Loading…</p> : list.length === 0 ? <p className="text-sm text-[#6B6B6B]">No flagged answers.</p> : (
        <ul className="space-y-3">{list.map((f) => (
          <li key={f.id} className="rounded-lg border border-[#EAEAEA] p-3 text-sm">
            <div className="mb-1 flex flex-wrap items-center gap-2 text-xs text-[#6B6B6B]"><span className="font-semibold uppercase tracking-wide">{f.project} · {stepLabel(f.step === "loi" ? "loi" : "lease")}</span><span>flagged {when(f.flaggedAt ?? f.askedAt)}</span>{f.handled ? <Badge tone="good">Handled{f.handledBy ? ` by ${f.handledBy}` : ""}</Badge> : <Badge tone="warn">Open</Badge>}</div>
            <p className="font-semibold">{f.question}</p>
            <p className="mt-1 whitespace-pre-wrap">{f.answer}</p>
            <Note tone="bad">What the school said: {f.flagNote || "(no note)"}</Note>
            <div className="mt-2 flex flex-col gap-2 sm:flex-row sm:items-start">
              <div className="flex-1"><GrowingText className={box} minRows={1} value={notes[f.id] ?? f.staffNote} placeholder="Your note (what you did, for the record)" onChange={(e) => setNotes({ ...notes, [f.id]: e.target.value })} /></div>
              {f.handled ? <button className={btn2} onClick={() => mark(f, false)}>Open again</button> : <button className={btn} onClick={() => mark(f, true)}>Mark handled</button>}
            </div>
          </li>
        ))}</ul>
      )}
    </Card>
  );
}

export function LessonsCard() {
  const [list, setList] = useState<LessonRow[] | null>(null);
  const [edits, setEdits] = useState<Record<string, string>>({});
  const [err, setErr] = useState<string | null>(null);
  const load = () => api.lessons().then(setList).catch((e) => setErr(e.message));
  useEffect(() => { void load(); }, []);
  const decide = async (l: LessonRow, status: "approved" | "declined" | "suggested") => { try { await api.decideLesson(l.id, status, edits[l.id]); await load(); } catch (e: any) { setErr(e.message); } };
  const waiting = list?.filter((l) => l.status === "suggested") ?? [], approved = list?.filter((l) => l.status === "approved") ?? [], declined = list?.filter((l) => l.status === "declined") ?? [];
  return (
    <Card title="Suggested playbook lessons" intro="After each review, and when a school flags an answer, the AI may suggest a lesson for the playbook. Nothing changes until you approve it; you can reword it first. Approved lessons are followed by every review and answer from then on, next to the playbook above.">
      {err ? <div className="mb-3"><Note tone="bad">{err}</Note></div> : null}
      {list === null ? <p className="text-sm text-[#6B6B6B]">Loading…</p> : (
        <>
          {waiting.length === 0 ? <p className="text-sm text-[#6B6B6B]">No lessons waiting for you.</p> : <ul className="space-y-3">{waiting.map((l) => (
            <li key={l.id} className="rounded-lg border border-[#EAEAEA] p-3 text-sm">
              <p className="mb-1 text-xs text-[#6B6B6B]">{l.source} · {when(l.at)}</p>
              <div className="mb-1"><AiTag check="Approving it is your confirmation." /></div>
              <GrowingText className={box} minRows={2} value={edits[l.id] ?? l.lesson} onChange={(e) => setEdits({ ...edits, [l.id]: e.target.value })} />
              {l.why ? <p className="mt-1 text-xs text-[#6B6B6B]">Why: {l.why}</p> : null}
              <div className="mt-2 flex gap-2"><button className={btn} onClick={() => decide(l, "approved")}>Approve</button><button className={btn2} onClick={() => decide(l, "declined")}>Decline</button></div>
            </li>
          ))}</ul>}
          {approved.length ? <details className="mt-4 text-sm" open><summary className="cursor-pointer font-semibold text-[#007E77]">Approved lessons ({approved.length})</summary>
            <ul className="mt-2 divide-y divide-[#F0F0F0]">{approved.map((l) => <li key={l.id} className="flex items-start justify-between gap-3 py-1.5"><span>{l.lesson} <span className="text-xs text-[#6B6B6B]">· {l.decidedBy} · {when(l.decidedAt)}</span></span><button className="text-xs underline" onClick={() => decide(l, "declined")}>Remove</button></li>)}</ul></details> : null}
          {declined.length ? <details className="mt-2 text-sm"><summary className="cursor-pointer text-[#6B6B6B]">Declined ({declined.length})</summary>
            <ul className="mt-2 divide-y divide-[#F0F0F0]">{declined.map((l) => <li key={l.id} className="flex items-start justify-between gap-3 py-1.5"><span className="text-[#6B6B6B]">{l.lesson}</span><button className="text-xs underline" onClick={() => decide(l, "suggested")}>Reconsider</button></li>)}</ul></details> : null}
        </>
      )}
    </Card>
  );
}

export function CityGuidesCard() {
  const [list, setList] = useState<CityGuideRow[] | null>(null);
  const [open, setOpen] = useState<string | null>(null);
  const [notes, setNotes] = useState<Record<string, string>>({});
  const [err, setErr] = useState<string | null>(null);
  const [city, setCity] = useState(""); const [state, setState] = useState("");
  const load = () => api.cityGuides().then(setList).catch((e) => setErr(e.message));
  useEffect(() => { void load(); }, []);
  const anyRunning = !!list?.some((g) => g.buildStatus === "running" && !g.stuck);
  useEffect(() => { if (!anyRunning) return; const t = setInterval(() => { void load(); }, 6000); return () => clearInterval(t); }, [anyRunning]);
  const now = useNow(anyRunning);
  const act = async (fn: () => Promise<unknown>) => { setErr(null); try { await fn(); await load(); } catch (e: any) { setErr(e.message); } };
  return (
    <Card title="City licensing guides" intro="Guides schools made for their city, and any you make. Each reads 'Draft, not yet reviewed by Wildflower' until you mark it reviewed. Making a guide again replaces its text and makes it a draft again.">
      {err ? <div className="mb-3"><Note tone="bad">{err}</Note></div> : null}
      <div className="mb-4 flex flex-wrap items-end gap-2">
        <label className="text-xs font-semibold text-[#6B6B6B]">City<br /><input className={input} value={city} onChange={(e) => setCity(e.target.value)} /></label>
        <label className="text-xs font-semibold text-[#6B6B6B]">State<br /><input className={`${input} w-28`} value={state} onChange={(e) => setState(e.target.value)} /></label>
        <button className={btn2} disabled={!city.trim() || !state.trim()} onClick={() => act(async () => { await api.buildCityGuide(city, state); setCity(""); setState(""); })}>Make a guide</button>
      </div>
      {list === null ? <p className="text-sm text-[#6B6B6B]">Loading…</p> : list.length === 0 ? <p className="text-sm text-[#6B6B6B]">No city guides yet.</p> : (
        <ul className="divide-y divide-[#F0F0F0]">{list.map((g) => (
          <li key={g.id} className="py-2 text-sm">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="flex flex-wrap items-center gap-2"><strong>{g.city}, {g.state}</strong><Badge tone={g.buildStatus === "running" ? (g.stuck ? "bad" : "plain") : g.buildStatus === "failed" ? "bad" : g.reviewStatus === "reviewed" ? "good" : "warn"}>{g.buildStatus === "running" ? (g.stuck ? "Stuck" : "Being made") : g.buildStatus === "failed" ? "Failed" : g.reviewStatus === "reviewed" ? "Reviewed" : "Draft"}</Badge><span className="text-xs text-[#6B6B6B]">{g.buildStatus === "running" ? `started ${since(g.buildStartedAt, now)} ago` : when(g.builtAt)}</span></span>
              <span className="flex gap-3 text-xs">
                {g.guide ? <button className="underline" onClick={() => setOpen(open === g.id ? null : g.id)}>{open === g.id ? "Close" : "Read"}</button> : null}
                {g.buildStatus !== "running" || g.stuck ? <button className="underline" onClick={() => { if (window.confirm(`Make the ${g.city} guide again? Its text is replaced and it becomes a draft again.`)) void act(() => api.buildCityGuide(g.city, g.state, true)); }}>Make again</button> : null}
              </span>
            </div>
            {g.buildStatus === "failed" ? <p className="text-xs text-[#8a2a1f]">{g.buildError}</p> : null}
            {open === g.id && g.guide ? (
              <div className="mt-3 rounded-lg border border-[#EAEAEA] p-3">
                <CityGuideView g={g} />
                <div className="mt-4 border-t border-[#F0F0F0] pt-3">
                  <GrowingText className={box} minRows={1} value={notes[g.id] ?? g.reviewNote} placeholder="A note schools see with the guide (optional)" onChange={(e) => setNotes({ ...notes, [g.id]: e.target.value })} />
                  <div className="mt-2 flex gap-2">
                    {g.reviewStatus === "reviewed" ? <button className={btn2} onClick={() => act(() => api.reviewCityGuide(g.id, false, notes[g.id] ?? g.reviewNote))}>Back to draft</button>
                      : <button className={btn} onClick={() => act(() => api.reviewCityGuide(g.id, true, notes[g.id] ?? g.reviewNote))}>Mark reviewed</button>}
                    {g.reviewStatus === "reviewed" ? <button className={btn2} onClick={() => act(() => api.reviewCityGuide(g.id, true, notes[g.id] ?? g.reviewNote))}>Save the note</button> : null}
                  </div>
                </div>
              </div>
            ) : null}
          </li>
        ))}</ul>
      )}
    </Card>
  );
}

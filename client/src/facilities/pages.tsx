// School facilities searches and the materials schools send to support.
import { useEffect, useMemo, useState } from "react";
import { Link, useLocation, useRoute, useSearch } from "wouter";
import { CityGuidesCard, FlaggedCard, LessonsCard, StuckCard } from "./round2";
import { api, type SchoolWorkspace, type FacilitySchool, type Asked, type Guidance, type HistoryEntry, type ProjectSummary } from "./api";
import { AnswerView, SharedMaterials, UnlinkedDealHistory } from "./deal";
import { AiToConfirm } from "./steps";
import { AddSpace, SharedSearchProvider, BeforeSearch, SearchStart, useBeforeSearch } from "./SharedSearch";
import { Comparison, Details, Property, SearchList, StartSearch, type Navigate, type SearchStep } from "./SearchWorkspace";
import { GuideButton, GettingStartedAdvice } from "./FacilitiesGuide";
import { StaffResponsibilities } from "./StaffResponsibilities";
import { PlanSummary } from "./PlanSummary";
import { blankState } from "@shared/facilities/model";
import { withPlanning } from "@shared/facilities/planning";
import { propertyId, propertyIndex, propertyView, scopeChanges } from "@shared/facilities/property";
import { computeAll } from "@shared/facilities/calc";
import type { Change } from "@shared/facilities/changes";
import { STEPS, type StepKey, stepLabel } from "@shared/facilities/steps";
import { AiCtx, Badge, Card, EditCtx, GrowingText, Note, ProjectCtx } from "./ui";
import { unconfirmedAi } from "@shared/facilities/aiMarks";
import { useProject } from "./useProject";
// The "App feedback" link (screenshot plus a note); the component lives with the feedback module's files.
import { AppFrame, frameShell, pageBody, pageTitle, plainShell, tabClass, tabRow } from "@/components/AppFrame";

const shell = frameShell;
const btn = "rounded-md bg-[#007E77] px-4 py-2 text-sm font-semibold text-[#FFFFFF] hover:bg-[#005651] disabled:opacity-50";
const btn2 = "rounded-md border border-[#EAEAEA] bg-white px-4 py-2 text-sm font-semibold text-[#007E77] hover:bg-[#F7F7F7]";

function TopBar() {
  const [me, setMe] = useState<{ email: string; isStaff: boolean } | null>(null);
  useEffect(() => { api.me().then(setMe).catch(() => {}); }, []);
  return <AppFrame area="facilities" email={me ? `${me.email}${me.isStaff ? " · staff" : ""}` : null} />;
}

// ---------- sign-in: what everyone sees at the root when signed out ----------
export function SignInPage() {
  const [cfg, setCfg] = useState<{ google: boolean; emailLogin: string | null; devLogin: boolean; testLogin?: boolean } | null>(null);
  const [devEmail, setDevEmail] = useState("");
  useEffect(() => { fetch("/api/auth/config").then((r) => r.json()).then(setCfg).catch(() => setCfg({ google: false, emailLogin: null, devLogin: false })); }, []);
  const params = new URLSearchParams(window.location.search);
  const next = params.get("next") || (params.has("schoolKey") ? "/facilities" + window.location.search : "/facilities");
  const error = params.get("auth_error");
  return (
    <div className={`${plainShell} flex items-center justify-center px-4`}>
      <main className="w-full max-w-md rounded-2xl border border-[#EAEAEA] bg-white p-8 shadow-sm">
        <h1 className="font-semibold text-3xl text-[#007E77]">Wildflower Facilities Toolkit</h1>
        <p className="mt-3 text-sm leading-relaxed text-[#6B6B6B]">Plan, find and lease a space for your school, with Wildflower's guidance and numbers built in. Sign in with your Wildflower account.</p>
        {error ? <div className="mt-4"><Note tone="bad">Sign-in didn't finish ({error}). Please try again.</Note></div> : null}
        {cfg?.emailLogin ? <a href={`${cfg.emailLogin}?next=${encodeURIComponent(next)}`} className={`${btn} mt-6 block w-full py-3 text-center`}>Sign in with your email</a> : null}
        {cfg?.google ? (
          <a href={`/api/login?next=${encodeURIComponent(next)}`} className="mt-3 flex w-full items-center justify-center gap-3 rounded-lg border border-[#EAEAEA] bg-white px-4 py-3 text-sm font-semibold text-[#1A1A1A] shadow-sm hover:bg-[#F7F7F7]">
            <svg width="18" height="18" viewBox="0 0 48 48" aria-hidden="true"><path fill="#FFC107" d="M43.6 20.5H42V20H24v8h11.3C33.7 32.7 29.2 36 24 36c-6.6 0-12-5.4-12-12s5.4-12 12-12c3.1 0 5.8 1.2 7.9 3.1l5.7-5.7C34 6.1 29.3 4 24 4 12.9 4 4 12.9 4 24s8.9 20 20 20 20-8.9 20-20c0-1.2-.1-2.3-.4-3.5z"/><path fill="#FF3D00" d="m6.3 14.7 6.6 4.8C14.7 15.1 19 12 24 12c3.1 0 5.8 1.2 7.9 3.1l5.7-5.7C34 6.1 29.3 4 24 4 16.3 4 9.7 8.3 6.3 14.7z"/><path fill="#4CAF50" d="M24 44c5.2 0 9.9-2 13.4-5.2l-6.2-5.2C29.2 35.1 26.7 36 24 36c-5.2 0-9.6-3.3-11.3-8l-6.5 5C9.5 39.6 16.2 44 24 44z"/><path fill="#1976D2" d="M43.6 20.5H42V20H24v8h11.3c-.8 2.2-2.2 4.2-4.1 5.6l6.2 5.2C37 39.2 44 34 44 24c0-1.2-.1-2.3-.4-3.5z"/></svg>
            Sign in with Google
          </a>
        ) : null}
        {cfg && !cfg.emailLogin && !cfg.google && !cfg.testLogin ? <div className="mt-6"><Note tone="warn">Sign-in isn't switched on for this copy yet.</Note></div> : null}
        {cfg?.testLogin ? (
          <form className="mt-6 space-y-3" method="post" action="/api/auth/test">
            <input type="hidden" name="next" value={next} />
            <label className="block text-sm font-medium text-[#1A1A1A]">Email<input name="email" type="email" required autoComplete="username" className="mt-1 w-full rounded-md border border-[#EAEAEA] px-3 py-2 text-sm" /></label>
            <label className="block text-sm font-medium text-[#1A1A1A]">Password<input name="password" type="password" required autoComplete="current-password" className="mt-1 w-full rounded-md border border-[#EAEAEA] px-3 py-2 text-sm" /></label>
            <button className={`${btn} w-full py-3`}>Sign in</button>
            <p className="text-xs text-[#6B6B6B]">Temporary test sign-in while the regular sign-in is being set up.</p>
          </form>
        ) : null}
        {cfg?.devLogin ? (
          <form className="mt-6 border-t border-[#F0F0F0] pt-4" onSubmit={(e) => { e.preventDefault(); window.location.href = `/api/auth/dev?email=${encodeURIComponent(devEmail)}&next=${encodeURIComponent(next)}`; }}>
            <p className="mb-2 text-xs font-semibold uppercase tracking-wide text-[#6B6B6B]">Development sign-in</p>
            <div className="flex gap-2"><input className="flex-1 rounded-md border border-[#EAEAEA] px-3 py-2 text-sm" placeholder="tester@school.org" value={devEmail} onChange={(e) => setDevEmail(e.target.value)} /><button className={btn} disabled={!devEmail}>Go</button></div>
          </form>
        ) : null}
        <p className="mt-6 text-xs text-[#6B6B6B]">Field Guide keeps your school’s search and listings. MyWildflower helps you compare costs and plan your next steps. <a className="underline" href="/">About MyWildflower</a></p>
      </main>
    </div>
  );
}

// School menu links already specify the school. Direct links without one
// stay on a school chooser and never create an independent search.
export function ProjectsPage() {
  const query = new URLSearchParams(useSearch());
  const schoolKey = query.get("schoolKey");
  return schoolKey ? <SchoolEntry key={schoolKey} schoolKey={schoolKey} query={query} /> : <SchoolChooser />;
}

function SchoolChooser() {
  const [schools, setSchools] = useState<FacilitySchool[]>();
  const [staff, setStaff] = useState(false);
  const [error, report] = useState("");
  useEffect(() => {
    api.schools().then(setSchools, e => report(e.message));
    api.me().then(m => setStaff(m.isStaff)).catch(() => {});
  }, []);
  return <div className={shell}>
    <TopBar />
    <main className={pageBody + " space-y-5"}>
      <h1 className={pageTitle}>Facilities</h1>
      <Card title="Choose a school">
        {error ? <Note tone="bad">{error}</Note> : !schools ? <p>Loading schools…</p> : schools.length ?
          <ul className="divide-y divide-[#e5e5e5]">
            {schools.map(s => <li key={s.schoolKey}>
              <Link href={`/facilities?schoolKey=${encodeURIComponent(s.schoolKey)}`} className="block py-3 font-semibold text-[#007E77] hover:underline">
                {s.schoolName}{schools.some(o => o.schoolKey !== s.schoolKey && s.schoolName === o.schoolName) && ` (${s.schoolKey})`}
              </Link>
            </li>)}
          </ul> : <p className="text-sm">You need an active school relationship to open a facilities search.</p>}
      </Card>
      {staff && <Link href="/facilities/guidance" className="text-sm font-semibold text-[#007E77] underline">Facilities support guidance and questions</Link>}
    </main>
  </div>;
}

// ---------- for facilities support: the playbook, the closing sentence, what schools asked ----------
export function GuidancePage() {
  const [g, setG] = useState<Guidance | null>(null);
  const [playbook, setPlaybook] = useState("");
  const [closing, setClosing] = useState("");
  const [doc, setDoc] = useState("");
  const [asked, setAsked] = useState<Asked[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ tone: "good" | "bad" | "warn"; text: string } | null>(null);
  const take = (x: Guidance) => { setG(x); setPlaybook(x.playbook); setClosing(x.disclaimer); setDoc(x.sourceDoc); };
  useEffect(() => { api.guidance().then(take).catch((e) => setMsg({ tone: "bad", text: e.message })); api.staffQuestions().then(setAsked).catch(() => setAsked([])); }, []);
  const run = async (fn: () => Promise<void>) => { setBusy(true); setMsg(null); try { await fn(); } catch (e: any) { setMsg({ tone: "bad", text: e.message }); } finally { setBusy(false); } };
  const dirty = !!g && (playbook !== g.playbook || closing !== g.disclaimer || doc !== g.sourceDoc);
  return (
    <div className={shell}>
      <TopBar />
      <main className={`space-y-6 ${pageBody}`}>
        <div><Link href="/facilities" className="text-xs text-[#6B6B6B] hover:underline">← Choose a school</Link><h1 className={pageTitle}>Facilities guidance</h1></div>
        {msg ? <Note tone={msg.tone}>{msg.text}</Note> : null}
        {g ? (
          <>
            <Card title="The playbook" intro="How Wildflower reviews a letter of intent and a lease. Reviews and answers follow it. Schools never see this text, only answers written with it.">
              <div className="mb-3 flex flex-col gap-2 sm:flex-row">
                <input className="flex-1 rounded-md border border-[#EAEAEA] px-3 py-2 text-sm" placeholder="Link to the playbook's Google Doc" value={doc} onChange={(e) => setDoc(e.target.value)} />
                <button className={btn2} disabled={busy || !doc.trim()} onClick={() => run(async () => { const r = await api.pullPlaybook(doc); setPlaybook(r.text); setMsg({ tone: "warn", text: "The Google Doc's text is in the box. Read it over, then save." }); })}>Bring in the Google Doc's text</button>
              </div>
              <GrowingText className="w-full rounded-md border border-[#EAEAEA] bg-[#fffbe8] px-3 py-2 text-sm" minRows={10} value={playbook} placeholder="Paste the playbook here." onChange={(e) => setPlaybook(e.target.value)} />
              <p className="mt-1 text-xs text-[#6B6B6B]">{playbook.length.toLocaleString()} characters{g.updatedAt ? ` · last saved ${new Date(g.updatedAt).toLocaleString()}` : " · nothing saved yet: reviews use the toolkit's lease checklist alone"}</p>
            </Card>
            <Card title="The sentence under every answer" intro="Shown under every review and every answer, word for word. Leave it empty to use the standard sentence.">
              <GrowingText className="w-full rounded-md border border-[#EAEAEA] bg-[#fffbe8] px-3 py-2 text-sm" minRows={2} value={closing} placeholder={g.defaultDisclaimer} onChange={(e) => setClosing(e.target.value)} />
            </Card>
            <Card title="When it sends a school to you instead of advising" intro="In these situations a review or answer says what the document says, and tells the school to talk to facilities support and their lawyer before doing anything.">
              <ul className="list-disc space-y-1 pl-5 text-sm">{g.highStakes.map((h) => <li key={h}>{h}</li>)}</ul>
            </Card>
            <div className="flex items-center gap-3"><button className={btn} disabled={busy || !dirty} onClick={() => run(async () => { take(await api.saveGuidance({ playbook, disclaimer: closing, sourceDoc: doc })); setMsg({ tone: "good", text: "Saved. New reviews and answers use it from now on." }); })}>Save</button>{dirty ? <span className="text-sm text-[#6B6B6B]">You have changes that aren't saved.</span> : null}</div>
            <LessonsCard />
            <FlaggedCard />
            <StuckCard />
            <CityGuidesCard />
            <Card title="What schools asked" intro="Questions and answers schools share with Wildflower, flagged answers first.">
              {asked === null ? <p className="text-sm text-[#6B6B6B]">Loading…</p> : asked.length === 0 ? <p className="text-sm text-[#6B6B6B]">Nothing asked yet.</p>
                : <ul className="space-y-3">{asked.map((a) => <AnswerView key={a.id} a={a} head={<p className="mb-1 text-xs font-semibold uppercase tracking-wide text-[#6B6B6B]">{a.project} · {stepLabel(a.step === "loi" ? "loi" : "lease")}</p>} />)}</ul>}
            </Card>
          </>
        ) : null}
      </main>
    </div>
  );
}

// ---------- one project ----------
const tabs = [["start","Getting started"],["search","Our search"],["compare","Compare spaces"],["settings","Search details"]] as const;
type Tab = typeof tabs[number][0];
function WorkspaceTabs({ active, select }: { active: Tab; select: (tab: Tab) => void }) {
  return <nav aria-label="Facilities" className={tabRow+" max-sm:grid max-sm:grid-cols-2 max-sm:gap-x-2 max-sm:gap-y-1"}>
    {tabs.map(([key,title]) =>
      <button key={key} className={tabClass(active===key)+" max-sm:!text-sm"} aria-current={active===key?"page":undefined} onClick={()=>select(key)}>{title}</button>)}
  </nav>;
}
const known = new Set<string>([...STEPS.map(s=>s.key),"compare","settings","property"]);
const gettingStarted = ["start","prework1","prework2","school"];
function projectDestination(project: ProjectSummary, query: URLSearchParams) {
  const params = new URLSearchParams();
  if (project.schoolKey) params.set("schoolKey", project.schoolKey);
  for (const key of ["step", "property"]) {
    const value = query.get(key);
    if (value) params.set(key, value);
  }
  return `/facilities/${project.id}?${params}`;
}

function SchoolEntry({ schoolKey, query }: { schoolKey: string; query: URLSearchParams }) {
  const [, navigate] = useLocation();
  const [data, setData] = useState<SchoolWorkspace | null>(null);
  const [error, report] = useState("");
  const [busy, setBusy] = useState(false);
  const directory = "/facilities";
  const step = query.get("step") || "start";
  const tab = tabs.find(([key]) => key === step)?.[0] ?? "start";
  useEffect(() => {
    let active = true;
    api.workspace(schoolKey).then(result => {
      if (active) setData(result);
    }, e => { if (active) report(e.message); });
    return () => { active = false; };
  }, [schoolKey]);
  const destination = data?.project && projectDestination(data.project, query);
  useEffect(() => {
    if (destination) navigate(destination, { replace: true });
  }, [destination, navigate]);

  // A new school can review its actual Planning and Staff information
  // before anyone chooses to create a private search.
  const state = useMemo(() => data && !data.project ? withPlanning(blankState(), data.planning) : null, [data]);
  const search = useBeforeSearch(state ? schoolKey : null);
  const start = async (windowId: string | null, schoolRef: string) => {
    setBusy(true); report("");
    try {
      const project = await api.startSearch(schoolKey, windowId, schoolRef);
      navigate(projectDestination(project, query), { replace: true });
    } catch (e: any) { report(e.message); setBusy(false); search.refresh(); }
  };
  if (!data || !state) return <div className={shell}><TopBar /><main className={pageBody}>
    {error ? <><Note tone="bad">{error}</Note><Link href={directory} className="underline">Choose a school</Link></> : "Opening Facilities…"}
  </main></div>;
  const select = (key: Tab) => navigate("/facilities?" + new URLSearchParams({schoolKey, step: key}));
  const action = <SearchStart school={data.school.schoolName} search={search} start={start} busy={busy} />;
  return <div className={shell}>
    <TopBar />
    <main className={pageBody}>
      <div className="mb-5 border-b border-[#E5E5E5]">
        <Link href={directory} className="text-xs text-[#6B6B6B] hover:underline">← Choose a school</Link>
        <div className="mb-4 mt-1 flex flex-wrap items-center justify-between gap-3">
          <h1 className={pageTitle}>Facilities · {data.school.schoolName}</h1>
          <div className="flex flex-wrap items-center gap-3"><GuideButton />{action}</div>
        </div>
        <WorkspaceTabs active={tab} select={select} />
      </div>
      {error && <Note tone="bad">{error}</Note>}
      {search.error && <Note tone="warn">{search.error} <button className="underline" onClick={search.refresh}>Try again</button></Note>}
      {tab === "start" ? <div className="grid min-w-0 items-start gap-5 xl:grid-cols-[minmax(0,1fr)_18rem]">
        <div className="min-w-0 space-y-4">
          <PlanSummary schoolKey={schoolKey} planning={data.planning} school={computeAll(state).school} />
          <h2 className="text-xl font-semibold">Before you visit</h2>
          <StaffResponsibilities schoolKey={schoolKey} state={state} canEdit />
          <Note>{search.data?.window ? "Open" : "Start"} your school’s search to save must-haves, a wish list, local rules and contacts.</Note>
        </div>
        <GettingStartedAdvice />
      </div> : <div className="space-y-4">
        <Card title={tab === "search" ? "Spaces we’re considering" : tab === "compare" ? "Compare spaces" : "Search details"}>
          {tab === "search" ? <BeforeSearch search={search} /> : <p className="text-sm">{tab === "compare"
            ? "Add two addresses to compare costs and see how well each space fits your needs."
            : "Your school’s Teacher Leaders can save the timeline, contacts and space needs here once the search is open."}</p>}
        </Card>

      </div>}
    </main>
  </div>;
}

export function ProjectPage() {
  const [, params] = useRoute("/facilities/:id");
  const query = new URLSearchParams(useSearch());
  // Emailed support links must never fetch the school workspace or Planning.
  if (query.get("view") === "support") {
    const site = query.get("property");
    const step = query.get("step");
    return <div className={shell}><TopBar /><main className={pageBody + " space-y-5"}>
      <h1 className={pageTitle}>Facilities support</h1>
      {params?.id && site && /^space-\d+-\d+$/.test(site) && (step === "lease" || step === "loi")
        ? <Card title={step === "lease" ? "Lease review" : "Letter of intent"} intro="Read-only materials shared by the school for this space.">
            <SharedMaterials key={params.id + site + step} id={params.id} site={site} step={step} />
          </Card>
        : <Note tone="warn">Check the link in the school’s email. It needs to identify a specific space.</Note>}
    </main></div>;
  }
  return <ProjectScreen key={params?.id} id={params?.id ?? ""} />;
}

function ProjectScreen({id}:{id:string}) {
  const P=useProject(id);
  const [,navigate]=useLocation();
  const query=useSearch();
  const params=new URLSearchParams(query);
  const requested=params.get("step") || "";
  const step:SearchStep=known.has(requested) ? requested as SearchStep : "start";
  const start=gettingStarted.includes(step);
  const tab=start ? "start" : step==="compare" || step==="settings" ? step : "search";
  const project=P.project, raw=P.state;
  const target=params.get("property");
  const index=raw && target && tab==="search" ? propertyIndex(raw,target) : -1;
  const i=raw?.spaces[index]?.address?.trim() ? index : -1;
  const s=useMemo(()=>raw && i>=0 ? propertyView(raw,i) : raw,[raw,i]);
  const c=useMemo(()=>s && i>=0 ? computeAll(s) : P.computed,[s,i,P.computed]);
  useEffect(()=>{ window.scrollTo(0,0); },[query]);
  useEffect(()=>{
    if (!project || project.schoolKey === (params.get("schoolKey") || null)) return;
    const corrected=new URLSearchParams(query);
    if (project.schoolKey) corrected.set("schoolKey",project.schoolKey);
    else corrected.delete("schoolKey");
    navigate(`/facilities/${id}?${corrected}`,{replace:true});
  },[project?.schoolKey,id,query]);
  if (P.loadError && !raw) return <div className={shell}><TopBar /><main className={pageBody}><Note tone="bad">{P.loadError} <button className="underline" onClick={() => void P.reload()}>Try again</button></Note><Link href="/facilities" className="underline">Choose a school</Link></main></div>;
  if (project && (!project.linked || !project.schoolKey || project.sample || !project.search?.window || project.search.linkedWindowId !== project.search.window.id)) {
    return <div className={shell}><TopBar /><main className={pageBody}>
      <Note>This search is no longer current. <Link className="underline" href="/facilities">Choose a school</Link> to see the current search in Field Guide.</Note>
    </main></div>;
  }
  if (!project || !s || !c || !raw) return <div className={shell}><TopBar /><main className={pageBody}>Loading…</main></div>;
  const go:Navigate=(next,n)=>{
    const q=new URLSearchParams({step:next});
    if (project.schoolKey) q.set("schoolKey",project.schoolKey);
    if(n!=null && n>=0 && !gettingStarted.includes(next)) q.set("property",propertyId(raw,n));
    navigate(`/facilities/${id}?${q}`);
  };
  const info={
    id, role:project.role, shareWithWildflower:project.shareWithWildflower,
    onShared:()=>P.setProject(old=>old && {...old,shareWithWildflower:true}),
    goTo:(key:StepKey)=>go(key,i),
    propertyId:i>=0 ? propertyId(raw,i) : undefined, propertyIndex:i>=0 ? i : undefined,
    reload:P.reload,
    propertyVersion:P.status==="saved" ? project.version : undefined,
  };
  const set=(changes:Change|Change[])=>P.set(scopeChanges(raw,i>=0 ? i : raw.afford.selected-1,changes));
  const props={s,c,go,set,canEdit:P.canEdit,linked:project.linked,project,step,
    removeRow:(list:string,n:number)=>P.removeRow(i>=0 && list==="loi.history" ? `property.${info.propertyId}.${list}` : list,n)};
  const saveText = { saved: "All changes saved", saving: "Saving…", unsaved: "Saving soon…", error: "Not saved" }[P.status];
  const allUrl = "/facilities";
  const confirmations=unconfirmedAi(s).length;
  return <div className={shell}>
    <TopBar key={project.schoolKey} />
    <div className={pageBody}>
      <SharedSearchProvider session={P} openProperty={site => {
        const params = new URLSearchParams({step:"property", property:site});
        if (project.schoolKey) params.set("schoolKey",project.schoolKey);
        navigate(`/facilities/${id}?${params}`);
      }}>
      <ProjectCtx.Provider value={info}>
        <EditCtx.Provider value={{set,canEdit:P.canEdit}}>
          <AiCtx.Provider value={s.ai}>
            <div className="mb-5 border-b border-[#E5E5E5]">
              <a href={allUrl} className="text-xs text-[#6B6B6B] hover:underline" onClick={async e=>{
                if(e.ctrlKey||e.metaKey||e.shiftKey||e.altKey) return;
                e.preventDefault(); if (await P.flush()) navigate(allUrl);
              }}>← Choose a school</a>
              <div className="mb-4 mt-1 flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h1 className={pageTitle}>Facilities · {project.schoolName}</h1>
                  <p aria-live="polite" className={P.status==="error" ? "text-sm text-red-800" : "text-xs text-[#626262]"}>
                    {P.canEdit || P.status==="error" ? saveText : project.role==="staff" ? "View only (shared with Wildflower)" : "View only"}
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-3"><GuideButton goTo={info.goTo}/><AddSpace /></div>
              </div>
              <WorkspaceTabs active={tab} select={go} />
            </div>
            <main className="min-w-0 space-y-5 pb-14">
              {P.message && <div className="flex items-start gap-3"><Note tone={P.status==="error"?"bad":"warn"}>{P.message}</Note>
                {P.status==="error" ? !P.conflicts.length && <button className={btn2} onClick={()=>P.retry()}>Retry save</button> :
                  <button className="text-xs" onClick={P.clearMessage}>Dismiss</button>}</div>}
              {P.conflicts.map(item=><Card key={item.path} title="Someone edited the same field">
                <p className="break-words text-sm font-semibold">{item.label}</p>
                <p className="break-words">Your edit · {item.mine}</p>
                <p className="break-words">Saved version · {item.theirs}</p>
                <div className="mt-3 flex gap-3"><button className={btn2} onClick={()=>P.resolveConflict(item.path,"theirs")}>Use saved version</button>
                  {item.canKeepMine && <button className={btn} onClick={()=>P.resolveConflict(item.path,"mine")}>Keep my edit</button>}</div>
              </Card>)}
              {confirmations>0 && step!=="settings" && <details><summary className="cursor-pointer text-sm font-medium text-amber-900">Check {confirmations} AI {confirmations===1?"value":"values"} against the source</summary><AiToConfirm s={s} /></details>}
              <div className="min-w-0 space-y-4" key={step+"-"+(target??"")}>
                {start ? <StartSearch {...props}/> : tab==="settings" ? <>
                  <Details {...props} />
                  <AiToConfirm s={s}/>
                  <AccessPanel session={P} />
                  <UnlinkedDealHistory id={project.id} />
                  <HistoryPanel id={id} />
                </> : tab==="compare" ? <Comparison {...props}/> : i>=0 ? <Property {...props} index={i}/> : <>
                  {target && <Note tone="warn">That address is no longer available. Choose another space below.</Note>}
                  <SearchList {...props} requested={step==="property"||step==="search" ? undefined : step as StepKey} />
                </>}
              </div>
            </main>
          </AiCtx.Provider>
        </EditCtx.Provider>
      </ProjectCtx.Provider>
      </SharedSearchProvider>
    </div>
  </div>;
}

function AccessPanel({ session }: { session: ReturnType<typeof useProject> }) {
  const [busy, wait] = useState(false);
  const [error, report] = useState("");
  const project = session.project!;
  const revoke = async () => {
    if (!window.confirm("Stop staff access to the school’s letters, uploaded documents, reviews and questions in MyWildflower? This leaves the Field Guide search, sent emails and Google Doc permissions unchanged.")) return;
    wait(true); report("");
    try {
      if (!await session.flush()) return;
      await api.revokeSupport(project.id);
      session.setProject(old => old && { ...old, shareWithWildflower: false });
      await session.reload();
    } catch (e) { report(e instanceof Error ? e.message : "Unable to stop sharing. Try again."); }
    finally { wait(false); }
  };
  return <Card title="Who can see this search?">
    <div className="space-y-3 text-sm">
      <p>Your school’s Teacher Leaders work from the same search. Your support team sees listings and statuses in Field Guide. Cost comparisons, notes and Planning stay in MyWildflower.</p>
      {project.shareWithWildflower && <>
        <p>Wildflower staff can read the letters, uploaded documents, reviews and questions for every space in this search, including any financial details in those materials.</p>
        <button className={btn2} disabled={busy} onClick={revoke}>Stop sharing materials with staff</button>
      </>}
      {error && <Note tone="bad">{error}</Note>}
    </div>
  </Card>;
}

function HistoryPanel({ id }: { id: string }) {
  const [rows, setRows] = useState<HistoryEntry[] | null>(null);
  useEffect(() => { api.history(id).then(setRows).catch(() => setRows([])); }, [id]);
  return (
    <Card title="History">
      {!rows ? <p className="text-sm text-[#6B6B6B]">Loading…</p> : (
        <ul className="max-h-80 space-y-2 overflow-y-auto text-sm">
          {rows.map((r, i) => (
            <li key={i} className="border-b border-[#F0F0F0] pb-2">
              <span className="text-[#6B6B6B]">{new Date(r.at).toLocaleString()}</span> · <strong>{r.who}</strong> {r.source === "claude" ? <Badge tone="plain">via Claude</Badge> : null} {r.action}
              {r.detail?.changes ? <span className="text-[#6B6B6B]">: {r.detail.changes.map((c: any) => c.path).slice(0, 6).join(", ")}{r.detail.changes.length > 6 ? "…" : ""}</span> : null}
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}

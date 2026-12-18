// The facilities pages: the sign-in page, the list of projects, and a project.
import { useEffect, useMemo, useState } from "react";
import { Link, useLocation, useRoute, useSearch } from "wouter";
import { CityGuidesCard, FlaggedCard, LessonsCard, StuckCard } from "./round2";
import { api, type FacilitySchool, type Asked, type Guidance, type HistoryEntry, type Project, type ProjectSummary } from "./api";
import { AnswerView, UnlinkedDealHistory } from "./deal";
import { AiToConfirm } from "./steps";
import { AddSpace, Comparison, Details, Property, SearchList, StartSearch, type Navigate, type SearchStep } from "./SearchWorkspace";
import { GuideButton } from "./FacilitiesGuide";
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
  const next = params.get("next") || "/facilities";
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
        <p className="mt-6 text-xs text-[#6B6B6B]">Your projects are private to the people you share them with. You choose whether Wildflower's facilities support can see them. <a className="underline" href="/">About MyWildflower</a></p>
      </main>
    </div>
  );
}

// ---------- the list ----------
export function ProjectsPage() {
  const [, go] = useLocation();
  const [list, setList] = useState<ProjectSummary[] | null>(null);
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  useEffect(() => { api.list().then(setList).catch((e) => setErr(e.message)); }, []);
  const [isStaff, setIsStaff] = useState(false);
  useEffect(() => { api.me().then((m) => setIsStaff(m.isStaff)).catch(() => {}); }, []);
  const [schools,setSchools]=useState<FacilitySchool[]>([]);
  const [key,select]=useState("");
  useEffect(()=>{
    const requested=new URLSearchParams(window.location.search).get("schoolKey");
    api.schools().then(rows=>{
      setSchools(rows);
      if (requested && rows.some(row=>row.schoolKey===requested)) select(requested);
    }).catch(e=>setErr(e.message));
  },[]);
  const school=schools.find(s=>s.schoolKey===key);
  const create = async (sample: boolean) => {
    setBusy(true); setErr(null);
    try { const p = await api.create(sample ? { name: "Sample Montessori (practice)", sample: true } : school ? {name:name.trim() || school.schoolName,schoolKey:key} : {name,schoolName:name}); go(projectUrl(p)); }
    catch (e: any) { setErr(e.message); setBusy(false); }
  };
  const mine = list?.filter((p) => p.role !== "staff").sort((a,b)=>Number(b.schoolKey===key)-Number(a.schoolKey===key)) ?? [];
  const shared = list?.filter((p) => p.role === "staff") ?? [];
  return (
    <div className={shell}>
      <TopBar />
      <main className={`space-y-6 ${pageBody}`}>
        <h1 className={pageTitle}>Facilities</h1>
        {err ? <Note tone="bad">{err}</Note> : null}
        <Card title="Your facilities projects" intro="Keep the addresses for one search together. Connect your school to see your plan and assign responsibilities.">
          {list === null ? <p className="text-sm text-[#6B6B6B]">Loading…</p> : null}
          <ul className="divide-y divide-[#F0F0F0]">
            {mine.map((p) => (
              <li key={p.id}><Link href={projectUrl(p)} className="flex items-center justify-between gap-3 py-3 hover:bg-[#F7F7F7]">
                <span><span className="font-semibold text-[#007E77]">{p.name}</span>{p.schoolName && p.schoolName !== p.name ? <span className="ml-2 text-sm text-[#6B6B6B]">{p.schoolName}</span> : null}</span>
                <span className="flex items-center gap-2 text-xs text-[#6B6B6B]">{p.shareWithWildflower ? <Badge tone="good">Shared with Wildflower</Badge> : null}<Badge tone="plain">{p.role}</Badge>{new Date(p.updatedAt).toLocaleDateString()}</span>
              </Link></li>
            ))}
          </ul>
          <div className="mt-5 flex flex-col gap-3 border-t border-[#F0F0F0] pt-5 sm:flex-row sm:flex-wrap">
            {schools.length>0 && <SchoolPicker schools={schools} value={key} onChange={select} />}
            <input className="flex-1 rounded-md border border-[#EAEAEA] px-3 py-2 text-sm" aria-label="Search name" placeholder={school?.schoolName || "Your school’s name"} value={name} onChange={(e) => setName(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter" && (name.trim() || school)) void create(false); }} />
            <button className={btn} disabled={busy || (!school && !name.trim())} onClick={() => create(false)}>Start a project</button>
            <button className={btn2} disabled={busy} onClick={() => create(true)}>Try it with sample data</button>
          </div>
        </Card>
        {shared.length ? (
          <Card title="Shared with Wildflower" intro="Schools that chose to share their project with Foundation staff. You can see them, not change them.">
            <ul className="divide-y divide-[#F0F0F0]">{shared.map((p) => <li key={p.id}><Link href={projectUrl(p)} className="flex justify-between py-3 hover:bg-[#F7F7F7]"><span className="font-semibold text-[#007E77]">{p.name}</span><span className="text-xs text-[#6B6B6B]">{new Date(p.updatedAt).toLocaleDateString()}</span></Link></li>)}</ul>
          </Card>
        ) : null}
        {isStaff ? (
          <Card title="For facilities support" intro="How reviews and the question box answer: the playbook they follow, suggested lessons to approve, flagged answers, where schools get stuck, and the city licensing guides to review.">
            <Link href="/facilities/guidance" className="text-sm font-semibold text-[#007E77] underline">Open the guidance and the questions asked</Link>
          </Card>
        ) : null}
        <Card title="Use it with Claude">
          <p className="text-sm text-[#6B6B6B]">If you use Claude, add MyWildflower as a connector (Settings, then Connectors, then Add custom connector) with this address: <code className="rounded bg-[#F7F7F7] px-1.5 py-0.5">{window.location.origin}/mcp</code>. Claude can then read your project, fill it in as you talk, and review a lease against the checklist, with the same numbers you see here.</p>
        </Card>
      </main>
    </div>
  );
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
        <div><Link href="/facilities" className="text-xs text-[#6B6B6B] hover:underline">← All projects</Link><h1 className={pageTitle}>Facilities guidance</h1></div>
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
            <Card title="What schools asked" intro="Questions and answers on the projects schools share with Wildflower, flagged answers first.">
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
const known = new Set<string>([...STEPS.map(s=>s.key),"compare","settings","property"]);
const gettingStarted = ["start","prework1","prework2","school"];
const projectUrl = (p: ProjectSummary) => `/facilities/${p.id}` + (p.schoolKey ? "?schoolKey=" + encodeURIComponent(p.schoolKey) : "");

function schoolLabel(s:FacilitySchool, schools:FacilitySchool[]) {
  return schools.some(other=>other.schoolKey!==s.schoolKey && other.schoolName===s.schoolName)
    ? `${s.schoolName} (${s.schoolKey})` : s.schoolName;
}

function SchoolPicker({schools,value,onChange}:{schools:FacilitySchool[]; value:string; onChange:(value:string)=>void}) {
  return <select aria-label="School for this search" className="min-w-0 rounded-md border bg-white px-2 py-2 text-sm" value={value} onChange={e=>onChange(e.target.value)}>
    <option value="">No school connected</option>
    {schools.map(s=><option key={s.schoolKey} value={s.schoolKey}>{schoolLabel(s,schools)}</option>)}
  </select>;
}

function LinkSchool({p}:{p:ReturnType<typeof useProject>}) {
  const [schools,update]=useState<FacilitySchool[]>([]);
  const [key,select]=useState("");
  const [error,report]=useState("");
  const [busy,working]=useState(false);
  useEffect(()=>{ api.schools().then(update).catch(e=>report(e.message)); },[]);
  const project=p.project!;
  const school=schools.find(s=>s.schoolKey===key);
  const link = async () => {
    if (!school || !window.confirm(`Permanently connect this search to ${schoolLabel(school,schools)}? Planning will supply your school details and existing assignments will stay in Staff. Check the project’s sharing settings first.`)) return;
    working(true);
    try {
      if (!await p.flush()) return;
      await api.linkSchool(project.id,key,project.version);
      await p.reload();
    } catch(e:any) { report(e.message); } finally { working(false); }
  };
  return schools.length || error ? <Card title="Connect to Planning and Staff" intro="Choose the school this search belongs to. Linking is permanent. Only people with school access can see its Planning details.">
    <div className="flex flex-wrap gap-2"><SchoolPicker schools={schools} value={key} onChange={select} />
      <button className={btn} disabled={!school || busy || p.status!=="saved"} onClick={link}>Connect school</button></div>
    {error && <Note tone="bad">{error}</Note>}
  </Card> : null;
}

export function ProjectPage() {
  const [, params] = useRoute("/facilities/:id");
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
  if (P.loadError && !raw) return <div className={shell}><TopBar /><main className={pageBody}><Note tone="bad">{P.loadError}</Note><Link href="/facilities" className="underline">Back to your projects</Link></main></div>;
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
  const allUrl="/facilities"+(project.schoolKey?"?schoolKey="+encodeURIComponent(project.schoolKey):"");
  const confirmations=unconfirmedAi(s).length;
  const canLink=P.canEdit && project.role==="owner" && !project.linked && !project.sample;
  return <div className={shell}>
    <TopBar key={project.schoolKey} />
    <div className={pageBody}>
      <ProjectCtx.Provider value={info}>
        <EditCtx.Provider value={{set,canEdit:P.canEdit}}>
          <AiCtx.Provider value={s.ai}>
            <div className="mb-5 border-b border-[#E5E5E5]">
              <a href={allUrl} className="text-xs text-[#6B6B6B] hover:underline" onClick={async e=>{
                if(e.ctrlKey||e.metaKey||e.shiftKey||e.altKey) return;
                e.preventDefault(); if (await P.flush()) navigate(allUrl);
              }}>← All projects</a>
              <div className="mb-4 mt-1 flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h1 className={pageTitle}>{project.name}</h1>
                  <p aria-live="polite" className={P.status==="error" ? "text-sm text-red-800" : "text-xs text-[#626262]"}>
                    {project.linked && project.schoolName && project.name!==project.schoolName && project.schoolName+" · "}
                    {P.canEdit || P.status==="error" ? saveText : project.role==="staff" ? "View only (shared with Wildflower)" : "View only"}
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-3"><GuideButton goTo={info.goTo}/><AddSpace {...props} /></div>
              </div>
              <nav aria-label="Facilities" className={tabRow+" max-sm:grid max-sm:grid-cols-2 max-sm:gap-x-2 max-sm:gap-y-1"}>{tabs.map(([key,title])=>
                <button key={key} className={tabClass(tab===key)+" max-sm:!text-sm"} aria-current={tab===key?"page":undefined} onClick={()=>go(key)}>{title}</button>)}</nav>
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
              {canLink && (start || tab==="settings") && <LinkSchool p={P}/>}
              <div className="min-w-0 space-y-4" key={step+"-"+(target??"")}>
                {start ? <StartSearch {...props}/> : tab==="settings" ? <>
                  <Details {...props} />
                  <AiToConfirm s={s}/>
                  <SharePanel project={project} onChange={updates=>P.setProject(old=>old && {...old,...updates})} />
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
    </div>
  </div>;
}

function SharePanel({ project, onChange }: { project: Project; onChange: (p: Partial<Project>) => void }) {
  const [email, setEmail] = useState("");
  const [role, setRole] = useState("editor");
  const [err, setErr] = useState<string | null>(null);
  const owner = project.role === "owner";
  const run = async (fn: () => Promise<Partial<Project>>) => { setErr(null); try { onChange(await fn()); } catch (e: any) { setErr(e.message); } };
  return (
    <Card title="Sharing">
      {err ? <div className="mb-3"><Note tone="bad">{err}</Note></div> : null}
      <ul className="mb-4 divide-y divide-[#F0F0F0] text-sm">
        {project.members.map((m) => (
          <li key={m.email} className="flex items-center justify-between py-2"><span>{m.email}</span><span className="flex items-center gap-3"><Badge tone="plain">{m.role}</Badge>{owner ? <button className="text-xs text-[#8a2a1f] hover:underline" onClick={() => run(async () => ({ members: (await api.removeMember(project.id, m.email)) as any }))}>Remove</button> : null}</span></li>
        ))}
      </ul>
      {owner ? (
        <div className="flex flex-col gap-2 sm:flex-row">
          <input className="flex-1 rounded-md border border-[#EAEAEA] px-3 py-2 text-sm" placeholder="name@school.org" value={email} onChange={(e) => setEmail(e.target.value)} />
          <select className="rounded-md border border-[#EAEAEA] px-2 py-2 text-sm" value={role} onChange={(e) => setRole(e.target.value)}><option value="editor">Can edit</option><option value="viewer">Can view</option><option value="owner">Owner</option></select>
          <button className={btn} disabled={!email} onClick={() => run(async () => { const members = await api.addMember(project.id, email, role); setEmail(""); return { members: members as any }; })}>Share</button>
        </div>
      ) : <p className="text-sm text-[#6B6B6B]">Only an owner can change who has access.</p>}
      <div className="mt-5 flex items-start gap-3 border-t border-[#F0F0F0] pt-4">
        <input id="wf" type="checkbox" className="mt-1" disabled={!owner} checked={project.shareWithWildflower} onChange={(e) => run(async () => api.setWildflowerSharing(project.id, e.target.checked))} />
        <label htmlFor="wf" className="text-sm"><strong>Share with Wildflower facilities support.</strong> <span className="text-[#6B6B6B]">Foundation staff can see this project to help at your check-ins. They can't change it. Turn it off any time.</span></label>
      </div>
    </Card>
  );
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

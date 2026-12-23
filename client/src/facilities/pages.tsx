// The facilities pages: the sign-in page, the list of projects, and a project.
import { useEffect, useMemo, useState } from "react";
import { Link, useLocation, useRoute } from "wouter";
import { CityGuidesCard, FlaggedCard, LessonsCard, StuckCard } from "./round2";
import { api, type Asked, type Guidance, type HistoryEntry, type Project, type ProjectSummary } from "./api";
import { AnswerView } from "./deal";
import { After, Afford, Lease, Loi, OurSchool, Prework1, Prework2, Reno, Search, StartHere, STEPS, Timeline, Visit, type StepKey, type StepProps } from "./steps";
import { stepLabel } from "@shared/facilities/steps";
import { AiCtx, Badge, Card, EditCtx, GrowingText, Note, ProjectCtx } from "./ui";
import { unconfirmedAi } from "@shared/facilities/aiMarks";
import { useProject } from "./useProject";
// The "App feedback" link (screenshot plus a note); the component lives with the feedback module's files.
import { FeedbackButton } from "./FeedbackButton";

const shell = "min-h-screen bg-[#f4f6f2] text-[#294844]";
const btn = "rounded-md bg-[#137070] px-4 py-2 text-sm font-semibold text-[#fffdf8] hover:bg-[#0f5b5b] disabled:opacity-50";
const btn2 = "rounded-md border border-[#cbdad4] bg-white px-4 py-2 text-sm font-semibold text-[#137070] hover:bg-[#f4f6f2]";

function TopBar({ children }: { children?: React.ReactNode }) {
  const [me, setMe] = useState<{ email: string; isStaff: boolean } | null>(null);
  useEffect(() => { api.me().then(setMe).catch(() => {}); }, []);
  return (
    <header className="border-b border-[#cbdad4] bg-white">
      <div className="mx-auto flex max-w-6xl items-center justify-between gap-4 px-4 py-3">
        <Link href="/facilities" className="font-serif text-xl text-[#137070]">Wildflower Facilities Toolkit</Link>
        <div className="flex items-center gap-4 text-sm">{children}{me ? <span className="hidden text-[#566c66] sm:inline">{me.email}{me.isStaff ? " · staff" : ""}</span> : null}<FeedbackButton /><a className="text-[#137070] hover:underline" href="/api/logout">Sign out</a></div>
      </div>
    </header>
  );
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
    <div className={`${shell} flex items-center justify-center px-4`}>
      <main className="w-full max-w-md rounded-2xl border border-[#cbdad4] bg-white p-8 shadow-sm">
        <h1 className="font-serif text-3xl text-[#137070]">Wildflower Facilities Toolkit</h1>
        <p className="mt-3 text-sm leading-relaxed text-[#566c66]">Plan, find and lease a space for your school, with Wildflower's guidance and numbers built in. Sign in with your Wildflower account.</p>
        {error ? <div className="mt-4"><Note tone="bad">Sign-in didn't finish ({error}). Please try again.</Note></div> : null}
        {cfg?.emailLogin ? <a href={`${cfg.emailLogin}?next=${encodeURIComponent(next)}`} className={`${btn} mt-6 block w-full py-3 text-center`}>Sign in with your email</a> : null}
        {cfg?.google ? (
          <a href={`/api/login?next=${encodeURIComponent(next)}`} className="mt-3 flex w-full items-center justify-center gap-3 rounded-lg border border-[#cbdad4] bg-white px-4 py-3 text-sm font-semibold text-[#294844] shadow-sm hover:bg-[#f4f6f2]">
            <svg width="18" height="18" viewBox="0 0 48 48" aria-hidden="true"><path fill="#FFC107" d="M43.6 20.5H42V20H24v8h11.3C33.7 32.7 29.2 36 24 36c-6.6 0-12-5.4-12-12s5.4-12 12-12c3.1 0 5.8 1.2 7.9 3.1l5.7-5.7C34 6.1 29.3 4 24 4 12.9 4 4 12.9 4 24s8.9 20 20 20 20-8.9 20-20c0-1.2-.1-2.3-.4-3.5z"/><path fill="#FF3D00" d="m6.3 14.7 6.6 4.8C14.7 15.1 19 12 24 12c3.1 0 5.8 1.2 7.9 3.1l5.7-5.7C34 6.1 29.3 4 24 4 16.3 4 9.7 8.3 6.3 14.7z"/><path fill="#4CAF50" d="M24 44c5.2 0 9.9-2 13.4-5.2l-6.2-5.2C29.2 35.1 26.7 36 24 36c-5.2 0-9.6-3.3-11.3-8l-6.5 5C9.5 39.6 16.2 44 24 44z"/><path fill="#1976D2" d="M43.6 20.5H42V20H24v8h11.3c-.8 2.2-2.2 4.2-4.1 5.6l6.2 5.2C37 39.2 44 34 44 24c0-1.2-.1-2.3-.4-3.5z"/></svg>
            Sign in with Google
          </a>
        ) : null}
        {cfg && !cfg.emailLogin && !cfg.google && !cfg.testLogin ? <div className="mt-6"><Note tone="warn">Sign-in isn't switched on for this copy yet.</Note></div> : null}
        {cfg?.testLogin ? (
          <form className="mt-6 space-y-3" method="post" action="/api/auth/test">
            <input type="hidden" name="next" value={next} />
            <label className="block text-sm font-medium text-[#294844]">Email<input name="email" type="email" required autoComplete="username" className="mt-1 w-full rounded-md border border-[#cbdad4] px-3 py-2 text-sm" /></label>
            <label className="block text-sm font-medium text-[#294844]">Password<input name="password" type="password" required autoComplete="current-password" className="mt-1 w-full rounded-md border border-[#cbdad4] px-3 py-2 text-sm" /></label>
            <button className={`${btn} w-full py-3`}>Sign in</button>
            <p className="text-xs text-[#566c66]">Temporary test sign-in while the regular sign-in is being set up.</p>
          </form>
        ) : null}
        {cfg?.devLogin ? (
          <form className="mt-6 border-t border-[#eef2ee] pt-4" onSubmit={(e) => { e.preventDefault(); window.location.href = `/api/auth/dev?email=${encodeURIComponent(devEmail)}&next=${encodeURIComponent(next)}`; }}>
            <p className="mb-2 text-xs font-semibold uppercase tracking-wide text-[#566c66]">Development sign-in</p>
            <div className="flex gap-2"><input className="flex-1 rounded-md border border-[#cbdad4] px-3 py-2 text-sm" placeholder="tester@school.org" value={devEmail} onChange={(e) => setDevEmail(e.target.value)} /><button className={btn} disabled={!devEmail}>Go</button></div>
          </form>
        ) : null}
        <p className="mt-6 text-xs text-[#566c66]">Your projects are private to the people you share them with. You choose whether Wildflower's facilities support can see them. <a className="underline" href="/">About MyWildflower</a></p>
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
  const create = async (sample: boolean) => {
    setBusy(true); setErr(null);
    try { const p = await api.create(sample ? { name: "Sample Montessori (practice)", sample: true } : { name, schoolName: name }); go(`/facilities/${p.id}`); }
    catch (e: any) { setErr(e.message); setBusy(false); }
  };
  const mine = list?.filter((p) => p.role !== "staff") ?? [];
  const shared = list?.filter((p) => p.role === "staff") ?? [];
  return (
    <div className={shell}>
      <TopBar />
      <main className="mx-auto max-w-6xl space-y-6 px-4 py-8">
        {err ? <Note tone="bad">{err}</Note> : null}
        <Card title="Your facilities projects" intro="One project per school or space search. Everyone you share it with sees the same numbers, in the web app and in Claude.">
          {list === null ? <p className="text-sm text-[#566c66]">Loading…</p> : null}
          <ul className="divide-y divide-[#eef2ee]">
            {mine.map((p) => (
              <li key={p.id}><Link href={`/facilities/${p.id}`} className="flex items-center justify-between gap-3 py-3 hover:bg-[#f4f6f2]">
                <span><span className="font-semibold text-[#137070]">{p.name}</span>{p.schoolName && p.schoolName !== p.name ? <span className="ml-2 text-sm text-[#566c66]">{p.schoolName}</span> : null}</span>
                <span className="flex items-center gap-2 text-xs text-[#566c66]">{p.shareWithWildflower ? <Badge tone="good">Shared with Wildflower</Badge> : null}<Badge tone="plain">{p.role}</Badge>{new Date(p.updatedAt).toLocaleDateString()}</span>
              </Link></li>
            ))}
          </ul>
          <div className="mt-5 flex flex-col gap-3 border-t border-[#eef2ee] pt-5 sm:flex-row">
            <input className="flex-1 rounded-md border border-[#cbdad4] px-3 py-2 text-sm" placeholder="Your school's name" value={name} onChange={(e) => setName(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter" && name.trim()) void create(false); }} />
            <button className={btn} disabled={busy || !name.trim()} onClick={() => create(false)}>Start a project</button>
            <button className={btn2} disabled={busy} onClick={() => create(true)}>Try it with sample data</button>
          </div>
        </Card>
        {shared.length ? (
          <Card title="Shared with Wildflower" intro="Schools that chose to share their project with Foundation staff. You can see them, not change them.">
            <ul className="divide-y divide-[#eef2ee]">{shared.map((p) => <li key={p.id}><Link href={`/facilities/${p.id}`} className="flex justify-between py-3 hover:bg-[#f4f6f2]"><span className="font-semibold text-[#137070]">{p.name}</span><span className="text-xs text-[#566c66]">{new Date(p.updatedAt).toLocaleDateString()}</span></Link></li>)}</ul>
          </Card>
        ) : null}
        {isStaff ? (
          <Card title="For facilities support" intro="How reviews and the question box answer: the playbook they follow, suggested lessons to approve, flagged answers, where schools get stuck, and the city licensing guides to review.">
            <Link href="/facilities/guidance" className="text-sm font-semibold text-[#007E77] underline">Open the guidance and the questions asked</Link>
          </Card>
        ) : null}
        <Card title="Use it with Claude">
          <p className="text-sm text-[#566c66]">If you use Claude, add MyWildflower as a connector (Settings, then Connectors, then Add custom connector) with this address: <code className="rounded bg-[#f4f6f2] px-1.5 py-0.5">{window.location.origin}/mcp</code>. Claude can then read your project, fill it in as you talk, and review a lease against the checklist, with the same numbers you see here.</p>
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
      <main className="mx-auto max-w-6xl space-y-6 px-4 py-8">
        <div><Link href="/facilities" className="text-xs text-[#566c66] hover:underline">← All projects</Link><h1 className="mt-1 font-serif text-2xl text-[#137070]">Facilities guidance</h1></div>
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
const STEP_VIEWS: Record<StepKey, (p: StepProps) => JSX.Element> = { start: StartHere, prework1: Prework1, timeline: Timeline, prework2: Prework2, school: OurSchool, search: Search, visit: Visit, afford: Afford, reno: Reno, loi: Loi, lease: Lease, after: After };

export function ProjectPage() {
  const [, params] = useRoute("/facilities/:id");
  const id = params?.id ?? "";
  const P = useProject(id);
  const initial = (new URLSearchParams(window.location.search).get("step") as StepKey) || null;
  const [step, setStep] = useState<StepKey>(initial && STEPS.some((s) => s.key === initial) ? initial : "start");
  const [panel, setPanel] = useState<"share" | "history" | null>(null);
  useEffect(() => { window.scrollTo(0, 0); const u = new URL(window.location.href); u.searchParams.set("step", step); window.history.replaceState(null, "", u); }, [step]);
  const ctx = useMemo(() => ({ set: P.set, canEdit: P.canEdit }), [P.set, P.canEdit]);
  const info = useMemo(() => ({ id, role: P.project?.role ?? "viewer", shareWithWildflower: !!P.project?.shareWithWildflower, onShared: () => P.setProject((old) => old && { ...old, shareWithWildflower: true }), goTo: setStep }), [id, P.project?.role, P.project?.shareWithWildflower, P.setProject]);

  if (P.loadError) return <div className={shell}><TopBar /><main className="mx-auto max-w-3xl px-4 py-10"><Note tone="bad">{P.loadError}</Note><p className="mt-4"><Link href="/facilities" className="text-[#137070] underline">Back to your projects</Link></p></main></div>;
  if (!P.project || !P.state || !P.computed) return <div className={shell}><TopBar /><main className="mx-auto max-w-3xl px-4 py-10 text-sm text-[#566c66]">Loading…</main></div>;
  const View = STEP_VIEWS[step];
  const idx = STEPS.findIndex((s) => s.key === step);
  const saveText = { saved: "All changes saved", saving: "Saving…", unsaved: "Saving soon…", error: "Not saved" }[P.status];

  return (
    <div className={shell}>
      <TopBar>
        <span className={`text-xs ${P.status === "error" ? "text-[#8a2a1f]" : "text-[#566c66]"}`}>{P.canEdit ? saveText : P.project.role === "staff" ? "View only (shared with Wildflower)" : "View only"}</span>
        <button className="text-[#137070] hover:underline" onClick={() => setPanel(panel === "share" ? null : "share")}>Share</button>
        <button className="text-[#137070] hover:underline" onClick={() => setPanel(panel === "history" ? null : "history")}>History</button>
      </TopBar>
      <div className="mx-auto grid max-w-6xl gap-6 px-4 py-6 lg:grid-cols-[14rem_1fr]">
        <nav className="lg:sticky lg:top-4 lg:self-start">
          <div className="mb-3"><Link href="/facilities" className="text-xs text-[#566c66] hover:underline">← All projects</Link><h2 className="mt-1 font-serif text-xl text-[#137070]">{P.project.name}</h2>
            {unconfirmedAi(P.state).length ? <button className="mt-1 rounded-full border border-[#f0d58a] bg-[#fdf3d7] px-2 py-0.5 text-xs font-semibold text-[#7a5a00]" onClick={() => setStep("start")}>{unconfirmedAi(P.state).length} AI value{unconfirmedAi(P.state).length === 1 ? "" : "s"} to confirm</button> : null}</div>
          <ol className="flex gap-1 overflow-x-auto lg:flex-col">
            {STEPS.map((s) => (
              <li key={s.key}><button onClick={() => setStep(s.key)} className={`w-full whitespace-nowrap rounded-md px-3 py-2 text-left text-sm ${s.key === step ? "bg-[#137070] font-semibold text-white" : "text-[#294844] hover:bg-white"}`}>{s.label}</button></li>
            ))}
          </ol>
        </nav>
        <main className="min-w-0 space-y-5">
          {P.message ? <div className="flex items-start justify-between gap-3"><Note tone={P.status === "error" ? "bad" : "warn"}>{P.message}</Note><button className="text-xs text-[#566c66]" onClick={P.clearMessage}>Dismiss</button></div> : null}
          {panel === "share" ? <SharePanel project={P.project} onChange={(p) => P.setProject(p)} /> : null}
          {panel === "history" ? <HistoryPanel id={id} /> : null}
          <ProjectCtx.Provider value={info}>
          <EditCtx.Provider value={ctx}>
          <AiCtx.Provider value={P.state.ai}>
            <View s={P.state} c={P.computed} canEdit={P.canEdit} set={P.set} removeRow={P.removeRow} />
          </AiCtx.Provider>
          </EditCtx.Provider>
          </ProjectCtx.Provider>
          <div className="flex justify-between pt-2">
            {idx > 0 ? <button className={btn2} onClick={() => setStep(STEPS[idx - 1].key)}>← {STEPS[idx - 1].short}</button> : <span />}
            {idx < STEPS.length - 1 ? <button className={btn} onClick={() => setStep(STEPS[idx + 1].key)}>{STEPS[idx + 1].short} →</button> : null}
          </div>
        </main>
      </div>
    </div>
  );
}

function SharePanel({ project, onChange }: { project: Project; onChange: (p: Project) => void }) {
  const [email, setEmail] = useState("");
  const [role, setRole] = useState("editor");
  const [err, setErr] = useState<string | null>(null);
  const owner = project.role === "owner";
  const run = async (fn: () => Promise<Partial<Project>>) => { setErr(null); try { onChange({ ...project, ...(await fn()) }); } catch (e: any) { setErr(e.message); } };
  return (
    <Card title="Sharing">
      {err ? <div className="mb-3"><Note tone="bad">{err}</Note></div> : null}
      <ul className="mb-4 divide-y divide-[#eef2ee] text-sm">
        {project.members.map((m) => (
          <li key={m.email} className="flex items-center justify-between py-2"><span>{m.email}</span><span className="flex items-center gap-3"><Badge tone="plain">{m.role}</Badge>{owner ? <button className="text-xs text-[#8a2a1f] hover:underline" onClick={() => run(async () => ({ members: (await api.removeMember(project.id, m.email)) as any }))}>Remove</button> : null}</span></li>
        ))}
      </ul>
      {owner ? (
        <div className="flex flex-col gap-2 sm:flex-row">
          <input className="flex-1 rounded-md border border-[#cbdad4] px-3 py-2 text-sm" placeholder="name@school.org" value={email} onChange={(e) => setEmail(e.target.value)} />
          <select className="rounded-md border border-[#cbdad4] px-2 py-2 text-sm" value={role} onChange={(e) => setRole(e.target.value)}><option value="editor">Can edit</option><option value="viewer">Can view</option><option value="owner">Owner</option></select>
          <button className={btn} disabled={!email} onClick={() => run(async () => { const members = await api.addMember(project.id, email, role); setEmail(""); return { members: members as any }; })}>Share</button>
        </div>
      ) : <p className="text-sm text-[#566c66]">Only an owner can change who has access.</p>}
      <div className="mt-5 flex items-start gap-3 border-t border-[#eef2ee] pt-4">
        <input id="wf" type="checkbox" className="mt-1" disabled={!owner} checked={project.shareWithWildflower} onChange={(e) => run(async () => api.setWildflowerSharing(project.id, e.target.checked))} />
        <label htmlFor="wf" className="text-sm"><strong>Share with Wildflower facilities support.</strong> <span className="text-[#566c66]">Foundation staff can see this project to help at your check-ins. They can't change it. Turn it off any time.</span></label>
      </div>
    </Card>
  );
}

function HistoryPanel({ id }: { id: string }) {
  const [rows, setRows] = useState<HistoryEntry[] | null>(null);
  useEffect(() => { api.history(id).then(setRows).catch(() => setRows([])); }, [id]);
  return (
    <Card title="History">
      {!rows ? <p className="text-sm text-[#566c66]">Loading…</p> : (
        <ul className="max-h-80 space-y-2 overflow-y-auto text-sm">
          {rows.map((r, i) => (
            <li key={i} className="border-b border-[#eef2ee] pb-2">
              <span className="text-[#566c66]">{new Date(r.at).toLocaleString()}</span> · <strong>{r.who}</strong> {r.source === "claude" ? <Badge tone="plain">via Claude</Badge> : null} {r.action}
              {r.detail?.changes ? <span className="text-[#566c66]">: {r.detail.changes.map((c: any) => c.path).slice(0, 6).join(", ")}{r.detail.changes.length > 6 ? "…" : ""}</span> : null}
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}

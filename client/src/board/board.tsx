// One board: overview, the year, meetings (with attendance), people (with attendance), resolutions, documents and settings;
// and one member's page.
import { useEffect, useState } from "react";
import { Archive, Trash2 } from "lucide-react";
import { Link, useLocation, useRoute } from "wouter";
import { Card, Grid, Stat } from "@/facilities/ui";
import { api, type BoardHome, type CalendarItem, type Member, type ProposedMeeting, type Resolution, type TemplateItem } from "./api";
import {
  ATTEND_LABEL, Badge, btn, btn2, Checks, Err, Field, fmtDate, fmtTime, GuidanceCtx, input, KIND_LABEL, link, muted, Note, Num, OFFICER_LABEL, pageBody, pageTitle, pct,
  RSVP_LABEL, SECTION_LABEL, Select, shell, Source, tabClass, tabRow, Text, todayIso, TopBar, useAct, useGuidance, useLoad, useMovedBoard,
} from "./shared";
import { FieldGuideCard } from "./fieldguide";
import { FinancialDeskLink } from "./FinancialDesk";
import { VoteBox } from "./votes";

const TABS = [
  ["overview", "Overview"], ["year", "Year"], ["meetings", "Meetings"], ["people", "People"],
  ["resolutions", "Resolutions"], ["documents", "Documents"], ["settings", "Settings"],
] as const;
type Tab = (typeof TABS)[number][0];

export function BoardPage() {
  const [, params] = useRoute("/board/:id");
  const id = params?.id ?? "";
  return <BoardView key={id} id={id} />;
}

function BoardView({ id }: { id: string }) {
  const { data: g } = useLoad(() => api.guidance(), []);
  const home = useLoad(() => api.get(id), [id]);
  useMovedBoard(id, home.error);
  const asked = new URLSearchParams(window.location.search).get("tab");
  const embedded = new URLSearchParams(window.location.search).get("embed") === "1";
  const initial = (asked === "attendance" ? "meetings" : asked) as Tab | null;
  const [tab, setTab] = useState<Tab>(initial && TABS.some(([k]) => k === initial) ? initial : "overview");
  useEffect(() => { const u = new URL(window.location.href); u.searchParams.set("tab", tab); window.history.replaceState(null, "", u); }, [tab]);
  const h = home.data;
  if (embedded && !h) return <p className={muted}>{home.error ?? "Loading…"}</p>;
  if (home.error && !h) return <div className={shell}><TopBar /><main className="mx-auto max-w-3xl px-4 py-10"><Err msg={home.error} /><p className="mt-4"><Link href="/board?all=1" className={link}>Back to your boards</Link></p></main></div>;
  if (!h) return <div className={shell}><TopBar /><main className={`mx-auto max-w-3xl px-4 py-10 ${muted}`}>Loading…</main></div>;
  const canEdit = h.board.role === "manage" || h.board.role === "edit";
  const canManage = h.board.role === "manage";
  const props = { h, id, reload: home.reload, canEdit, canManage };
  // School settings shows this board's Settings tab in a frame (?embed=1): only the settings, no menu, heading or tabs.
  if (embedded) {
    return (
      <GuidanceCtx.Provider value={g}>
        <EmbedHeight />
        <div className="font-[Inter,'Helvetica_Neue',Helvetica,Arial,sans-serif] text-[#1A1A1A]">
          <main className="min-w-0 space-y-5">
            {canManage ? <Settings {...props} /> : <Note>Only the board's managers can change its settings.</Note>}
          </main>
        </div>
      </GuidanceCtx.Provider>
    );
  }
  return (
    <GuidanceCtx.Provider value={g}>
      <div className={shell}>
        <TopBar />
        <div className={pageBody}>
          {/* No board heading: the school is named in the left menu, and a board is just part of its school. */}
          <div className="mb-5 flex flex-wrap items-end justify-between gap-3 border-b border-[#E5E5E5]">
            <nav aria-label="Board sections" className={tabRow}>
              {TABS.filter(([k]) => k !== "settings" || canManage).map(([k, l]) => (
                <button key={k} onClick={() => setTab(k)} aria-current={k === tab ? "page" : undefined} className={tabClass(k === tab)}>{l}</button>
              ))}
              <FinancialDeskLink boardId={id} />
            </nav>
            {h.board.role === "staff" ? <span className="pb-2.5 text-sm text-[#6B6B6B]">View only (shared with Wildflower)</span> : !canEdit ? <span className="pb-2.5 text-sm text-[#6B6B6B]">View only</span> : null}
          </div>
          <main className="min-w-0 space-y-5">
            {tab === "overview" ? <Overview {...props} /> : null}
            {tab === "year" ? <Year {...props} /> : null}
            {tab === "meetings" ? <Meetings {...props} /> : null}
            {tab === "people" ? <People {...props} /> : null}
            {tab === "resolutions" ? <Resolutions {...props} /> : null}
            {tab === "documents" ? <Documents {...props} /> : null}
            {tab === "settings" && canManage ? <Settings {...props} /> : null}
          </main>
        </div>
      </div>
    </GuidanceCtx.Provider>
  );
}

/** In a frame, tell the page around it how tall the content is, so the frame needs no scroll bar of its own. */
function EmbedHeight() {
  useEffect(() => {
    if (window.parent === window) return;
    document.body.style.background = "transparent";
    const send = () => window.parent.postMessage({ type: "mw-embed-height", height: document.documentElement.scrollHeight }, window.location.origin);
    const ro = new ResizeObserver(send);
    ro.observe(document.body);
    send();
    return () => ro.disconnect();
  }, []);
  return null;
}

interface P { h: BoardHome; id: string; reload: () => void; canEdit: boolean; canManage: boolean }

// ---------- overview ----------
function Overview({ h, id, reload, canEdit }: P) {
  const { act, error, clear } = useAct(reload);
  const me = h.members.find((m) => m.id === h.myMemberId) ?? null;
  return (
    <>
      <Err msg={error} onClose={clear} />
      <Grid cols={4}>
        <Stat label="Voting members" value={h.votingCount} help={`Quorum is ${h.quorum}`} />
        <Stat label="Next meeting" value={h.upcoming[0] ? fmtDate(h.upcoming[0].meetsOn, { month: "short", day: "numeric" }) : "–"} help={h.upcoming[0] ? (h.upcoming[0].confirmed ? "Confirmed" : "Not confirmed yet") : undefined} />
        <Stat label="Due in 45 days" value={h.due.length} />
        <Stat label="Open follow-ups" value={h.actions.length} />
      </Grid>
      <Card title="What needs attention"><Checks checks={h.checks} /></Card>
      <Card title="Coming up">
        {!h.upcoming.length ? <ProposeSchedule h={h} id={id} canEdit={canEdit} onAdded={reload} /> : (
          <ul className="divide-y divide-[#F0F0F0]">
            {h.upcoming.map((m) => {
              const mine = h.myMemberId ? m.rsvp[h.myMemberId]?.answer : null;
              return (
                <li key={m.id} className="flex flex-wrap items-center justify-between gap-3 py-3">
                  <Link href={`/board/${id}/meetings/${m.id}`} className="min-w-0"><span className="font-semibold text-[#007E77]">{m.title}</span><span className="ml-2 text-sm text-[#6B6B6B]">{fmtDate(m.meetsOn, { weekday: "short", month: "short", day: "numeric" })}{m.startTime ? `, ${fmtTime(m.startTime)}` : ""}</span>{!m.confirmed ? <Badge tone="warn">Not confirmed</Badge> : null}</Link>
                  {h.myMemberId ? (
                    <span className="flex gap-1">{(["yes", "maybe", "no"] as const).map((a) => <button key={a} className={`rounded-md border px-2 py-1 text-xs ${mine === a ? "border-[#007E77] bg-[#007E77] text-white" : "border-[#EAEAEA] bg-white text-[#1A1A1A]"}`} onClick={() => act(() => api.rsvp(id, m.id, a))}>{RSVP_LABEL[a]}</button>)}</span>
                  ) : null}
                </li>
              );
            })}
          </ul>
        )}
      </Card>
      <Card title="Due soon" intro="From the board's year. Each item says where Wildflower's guidance comes from.">
        <DueList items={h.due} boardId={id} canEdit={canEdit} onChange={reload} />
      </Card>
      <Card title="Follow-ups">
        <ActionList boardId={id} actions={h.actions} canEdit={canEdit} onChange={reload} />
      </Card>
      {me ? <MyOnboarding boardId={id} me={me} onChange={reload} /> : null}
    </>
  );
}

function DueList({ items, boardId, canEdit, onChange }: { items: CalendarItem[]; boardId: string; canEdit: boolean; onChange: () => void }) {
  const { act, error } = useAct(onChange);
  if (!items.length) return <p className={muted}>Nothing due.</p>;
  const today = todayIso();
  return (
    <>
      <Err msg={error} />
      <ul className="divide-y divide-[#F0F0F0]">
        {items.map((c) => (
          <li key={c.id} className="flex items-start justify-between gap-3 py-2">
            <div className="min-w-0">
              <div className={`text-sm ${c.status !== "open" ? "text-[#6B6B6B] line-through" : ""}`}><span className={c.dueOn < today && c.status === "open" ? "font-semibold text-[#8a2a1f]" : "text-[#6B6B6B]"}>{fmtDate(c.dueOn, { month: "short", day: "numeric" })}</span> · <strong>{c.title}</strong> <Badge tone="plain">{c.kind}</Badge></div>
              {c.detail ? <div className="text-xs text-[#6B6B6B]">{c.detail}</div> : null}
              <Source k={c.source} />
            </div>
            {canEdit ? (
              <select className="rounded-md border border-[#EAEAEA] bg-white px-2 py-1 text-xs" value={c.status} onChange={(e) => act(() => api.updateCalendar(boardId, c.id, { status: e.target.value }))}>
                <option value="open">Open</option><option value="done">Done</option><option value="skipped">Skipped</option>
              </select>
            ) : <Badge tone={c.status === "done" ? "good" : "plain"}>{c.status}</Badge>}
          </li>
        ))}
      </ul>
    </>
  );
}

export function ActionList({ boardId, actions, canEdit, onChange, meetingId }: { boardId: string; actions: { id: string; title: string; owner: string; dueOn: string | null; doneOn: string | null }[]; canEdit: boolean; onChange: () => void; meetingId?: string }) {
  const { act, error } = useAct(onChange);
  const [title, setTitle] = useState(""); const [owner, setOwner] = useState(""); const [due, setDue] = useState("");
  return (
    <>
      <Err msg={error} />
      {!actions.length ? <p className={muted}>None.</p> : (
        <ul className="divide-y divide-[#F0F0F0]">
          {actions.map((x) => (
            <li key={x.id} className="flex items-center gap-3 py-2 text-sm">
              <input type="checkbox" disabled={!canEdit} checked={!!x.doneOn} onChange={(e) => act(() => api.updateAction(boardId, x.id, { done: e.target.checked }))} />
              <span className={x.doneOn ? "text-[#6B6B6B] line-through" : ""}>{x.title}</span>
              <span className="ml-auto text-xs text-[#6B6B6B]">{x.owner}{x.dueOn ? ` · by ${fmtDate(x.dueOn, { month: "short", day: "numeric" })}` : ""}</span>
            </li>
          ))}
        </ul>
      )}
      {canEdit ? (
        <form className="mt-3 flex flex-col gap-2 sm:flex-row" onSubmit={(e) => { e.preventDefault(); void act(() => api.addAction(boardId, { title, owner, dueOn: due || null, meetingId: meetingId ?? null }), () => { setTitle(""); setOwner(""); setDue(""); }); }}>
          <input className={`${input} flex-1`} placeholder="Who does what" value={title} onChange={(e) => setTitle(e.target.value)} />
          <input className={`${input} sm:w-40`} placeholder="Owner" value={owner} onChange={(e) => setOwner(e.target.value)} />
          <input type="date" className={`${input} sm:w-40`} value={due} onChange={(e) => setDue(e.target.value)} />
          <button className={btn2} disabled={!title.trim()}>Add</button>
        </form>
      ) : null}
    </>
  );
}

function MyOnboarding({ boardId, me, onChange }: { boardId: string; me: Member; onChange: () => void }) {
  const g = useGuidance();
  const { act, error } = useAct(onChange);
  if (!g) return null;
  const done = new Set(me.onboarding);
  const toggle = (k: string) => { const next = new Set(done); next.has(k) ? next.delete(k) : next.add(k); void act(() => api.updateMe(boardId, { onboarding: Array.from(next) })); };
  return (
    <Card title="Your onboarding" intro="Wildflower's checklist for a new board member. Tick what you've done.">
      <Err msg={error} />
      <ul className="space-y-1.5">
        {g.onboarding.map((o) => (
          <li key={o.key} className="flex items-center gap-2 text-sm"><input type="checkbox" checked={done.has(o.key)} onChange={() => toggle(o.key)} /><span>{o.title}</span><Source k={o.source} /></li>
        ))}
      </ul>
      <div className="mt-4 grid gap-3 sm:grid-cols-2">
        <Field label="Conflict of interest disclosure signed on" help={<Source k="coiDisclosure" />}><Text type="date" value={me.coiDisclosedOn} onSave={(v) => act(() => api.updateMe(boardId, { coiDisclosedOn: v || null }))} /></Field>
        <Field label="Board commitments signed on"><Text type="date" value={me.commitmentsSignedOn} onSave={(v) => act(() => api.updateMe(boardId, { commitmentsSignedOn: v || null }))} /></Field>
      </div>
    </Card>
  );
}

// ---------- the year ----------
function Year({ h, id, canEdit }: P) {
  const [y, setY] = useState(h.schoolYear);
  const year = useLoad(() => api.year(id, y), [id, y]);
  const { act, error, clear } = useAct(year.reload);
  const [title, setTitle] = useState(""); const [due, setDue] = useState(""); const [kind, setKind] = useState("task");
  const d = year.data;
  const byMonth = new Map<string, CalendarItem[]>();
  for (const c of d?.items ?? []) { const k = c.dueOn.slice(0, 7); byMonth.set(k, [...(byMonth.get(k) ?? []), c]); }
  return (
    <>
      <Err msg={error || year.error} onClose={clear} />
      <Card title={`The board's year: ${d?.label ?? ""}`} intro="Built from Wildflower's calendar (Board Handbook quarters, the first four meetings for a new school, Year 1 check-ins, Sensible Default Finance Roles). Change it to fit your school: move dates, skip items, add your own."
        right={<span className="flex gap-1">{[h.schoolYear - 1, h.schoolYear, h.schoolYear + 1].map((x) => <button key={x} className={`rounded-md px-2 py-1 text-xs ${x === y ? "bg-[#007E77] text-white" : "border border-[#EAEAEA] bg-white"}`} onClick={() => setY(x)}>{x}-{String((x + 1) % 100).padStart(2, "0")}</button>)}</span>}>
        {d && !d.planned ? (
          <Note tone="warn">This year isn't laid out yet. {canEdit ? <button className={`${btn2} ml-2`} onClick={() => act(() => api.planYear(id, y))}>Lay it out from Wildflower's calendar</button> : null}</Note>
        ) : null}
        {d?.notes.map((n) => <p key={n} className="mb-2 text-xs text-[#6B6B6B]">{n}</p>)}
        {Array.from(byMonth.entries()).map(([month, items]) => (
          <section key={month} className="mt-4">
            <h4 className="mb-1 text-xs font-semibold uppercase tracking-wide text-[#6B6B6B]">{fmtDate(`${month}-15`, { month: "long", year: "numeric" })}</h4>
            <ul className="divide-y divide-[#F0F0F0] rounded-lg border border-[#F0F0F0]">
              {items.map((c) => {
                const m = d!.meetings.find((x) => x.id === c.meetingId);
                return (
                  <li key={c.id} className="flex flex-wrap items-start gap-3 px-3 py-2">
                    <div className="w-28 shrink-0">{canEdit ? <Text type="date" value={c.dueOn} onSave={(v) => act(() => api.updateCalendar(id, c.id, { dueOn: v }))} /> : <span className="text-sm">{fmtDate(c.dueOn)}</span>}</div>
                    <div className="min-w-0 flex-1">
                      <div className={`text-sm ${c.status !== "open" ? "text-[#6B6B6B] line-through" : ""}`}><strong>{c.title}</strong> <Badge tone="plain">{c.kind}</Badge>{m ? <Link className={`${link} ml-2 text-xs`} href={`/board/${id}/meetings/${m.id}`}>{m.title}</Link> : null}</div>
                      {c.detail ? <div className="text-xs text-[#6B6B6B]">{c.detail}</div> : null}
                      <Source k={c.source} />
                    </div>
                    {canEdit ? (
                      <span className="flex items-center gap-2">
                        <select className="rounded-md border border-[#EAEAEA] bg-white px-2 py-1 text-xs" value={c.status} onChange={(e) => act(() => api.updateCalendar(id, c.id, { status: e.target.value }))}><option value="open">Open</option><option value="done">Done</option><option value="skipped">Skipped</option></select>
                        <button className="text-xs text-[#8a2a1f] hover:underline" onClick={() => { if (confirm(`Take "${c.title}" off the year?`)) void act(() => api.removeCalendar(id, c.id)); }}>Remove</button>
                      </span>
                    ) : <Badge tone={c.status === "done" ? "good" : "plain"}>{c.status}</Badge>}
                  </li>
                );
              })}
            </ul>
          </section>
        ))}
        {canEdit ? (
          <form className="mt-5 flex flex-col gap-2 border-t border-[#F0F0F0] pt-4 sm:flex-row" onSubmit={(e) => { e.preventDefault(); void act(() => api.addCalendar(id, { title, dueOn: due, kind }), () => { setTitle(""); setDue(""); }); }}>
            <input className={`${input} flex-1`} placeholder="Add your own item, e.g. annual retreat" value={title} onChange={(e) => setTitle(e.target.value)} />
            <select className={`${input} sm:w-36`} value={kind} onChange={(e) => setKind(e.target.value)}>{["decision", "approval", "review", "report", "task"].map((k) => <option key={k}>{k}</option>)}</select>
            <input type="date" className={`${input} sm:w-40`} value={due} onChange={(e) => setDue(e.target.value)} />
            <button className={btn2} disabled={!title.trim() || !due}>Add</button>
          </form>
        ) : null}
      </Card>
    </>
  );
}

// ---------- meetings ----------
function Meetings({ h, id, canEdit }: P) {
  const [, go] = useLocation();
  const list = useLoad(() => api.meetings(id), [id]);
  const att = useAttendance(h, id);
  const { act, error, clear } = useAct(list.reload);
  const [date, setDate] = useState(""); const [time, setTime] = useState("18:00"); const [title, setTitle] = useState(""); const [kind, setKind] = useState("regular");
  const today = todayIso();
  const [undo, setUndo] = useState<{ id: string; title: string } | null>(null);
  const live = (list.data ?? []).filter((m) => !m.archivedAt);
  const upcoming = live.filter((m) => m.meetsOn >= today).reverse();
  const past = live.filter((m) => m.meetsOn < today);
  const archive = (m: any) => {
    if (m.status === "planned" && m.invitesSentAt && !confirm("Archive this meeting? It is cancelled first, and everyone invited gets a cancellation.")) return;
    setUndo(null);
    void act(async () => { await api.archiveMeeting(id, m.id, true); setUndo({ id: m.id, title: m.title }); });
  };
  const row = (m: any) => (
    <li key={m.id} className="flex items-center gap-2">
      <Link href={`/board/${id}/meetings/${m.id}`} className="flex min-w-0 flex-1 flex-wrap items-center justify-between gap-2 py-2.5 hover:bg-[#F7F7F7]">
        <span><span className="font-semibold text-[#007E77]">{m.title}</span><span className="ml-2 whitespace-nowrap text-sm text-[#6B6B6B]">{fmtDate(m.meetsOn, { weekday: "short", month: "short", day: "numeric", year: "numeric" })}{m.startTime ? `, ${fmtTime(m.startTime)}` : ""}</span></span>
        <span className="flex gap-1.5 whitespace-nowrap">
          {m.status === "cancelled" ? <Badge tone="plain">Cancelled</Badge> : m.status === "held" ? <Badge tone="good">Held</Badge> : m.confirmed ? <Badge tone="good">Confirmed</Badge> : <Badge tone="warn">Not confirmed</Badge>}
          {m.minutesStatus === "approved" ? <Badge tone="good">Minutes approved</Badge> : m.minutesStatus === "draft" ? <Badge tone="warn">Minutes draft</Badge> : null}
        </span>
        <MeetingAttendance m={m} rows={att.data?.members} />
      </Link>
      {canEdit ? <button className="shrink-0 rounded p-1.5 text-[#6B6B6B] hover:bg-[#F7F7F7] hover:text-[#007E77]" title="Archive" aria-label={`Archive ${m.title}`} onClick={() => archive(m)}><Archive className="h-4 w-4" aria-hidden /></button> : null}
    </li>
  );
  return (
    <>
      <Err msg={error || list.error || att.error} onClose={clear} />
      {undo ? <Note tone="plain"><span role="status">"{undo.title}" is archived. <button className={link} onClick={() => void act(async () => { await api.archiveMeeting(id, undo.id, false); setUndo(null); })}>Undo</button></span></Note> : null}
      <Card title="Upcoming meetings" intro="Planned dates are placeholders until you confirm them. Confirming sends every member a calendar invitation with the board's video link.">
        {list.data && !upcoming.length ? <ProposeSchedule h={h} id={id} canEdit={canEdit} onAdded={list.reload} /> : null}
        <ul className="divide-y divide-[#F0F0F0]">{upcoming.map(row)}</ul>
        {canEdit ? (
          <form className="mt-4 flex flex-col gap-2 border-t border-[#F0F0F0] pt-4 sm:flex-row" onSubmit={(e) => { e.preventDefault(); void act(async () => { const m = await api.addMeeting(id, { meetsOn: date, startTime: time || null, title: title || undefined, kind }); go(`/board/${id}/meetings/${m.meeting.id}`); }); }}>
            <input type="date" className={`${input} sm:w-40`} value={date} onChange={(e) => setDate(e.target.value)} />
            <input type="time" className={`${input} sm:w-32`} value={time} onChange={(e) => setTime(e.target.value)} />
            <input className={`${input} flex-1`} placeholder="Title (optional)" value={title} onChange={(e) => setTitle(e.target.value)} />
            <select className={`${input} sm:w-36`} value={kind} onChange={(e) => setKind(e.target.value)}><option value="regular">Regular</option><option value="special">Special</option><option value="annual">Annual</option></select>
            <button className={btn2} disabled={!date}>Add a meeting</button>
          </form>
        ) : null}
      </Card>
      <Card title="Past meetings" intro="Attendance for each meeting held: who was there in person or remotely, of the members expected."><ul className="divide-y divide-[#F0F0F0]">{past.map(row)}</ul>{list.data && !past.length ? <p className={muted}>None yet.</p> : null}</Card>
    </>
  );
}

// ---------- people ----------
function People({ h, id, reload, canManage }: P) {
  const g = useGuidance();
  const { act, error, clear, busy } = useAct(reload);
  const att = useAttendance(h, id);
  const rateOf = (mid: string) => att.data?.members.find((r) => r.member.id === mid);
  const [email, setEmail] = useState(""); const [name, setName] = useState(""); const [kind, setKind] = useState("director");
  const [notice, setNotice] = useState<string | null>(null);
  const current = h.members.filter((m) => m.status === "active" || m.status === "invited");
  const prospects = h.members.filter((m) => m.status === "prospect");
  const former = h.members.filter((m) => m.status === "former");
  const roster = (list: Member[]) => (
    <div className="overflow-x-auto">
      <table className="w-full text-sm">
        <thead><tr className="text-left text-xs uppercase tracking-wide text-[#6B6B6B]"><th className="py-2">Name</th><th>Role</th><th>Term ends</th><th title="Meetings attended this school year, of those held">Attendance</th><th>Access</th><th></th></tr></thead>
        <tbody className="divide-y divide-[#F0F0F0]">
          {list.map((m) => (
            <tr key={m.id}>
              <td className="py-2"><Link className={link} href={`/board/${id}/people/${m.id}`}>{m.name || m.email}</Link>{m.status === "invited" ? <span className="ml-2"><Badge tone="warn">Hasn't signed in</Badge></span> : null}{!m.emailConfirmed && m.confirmSentAt ? <span className="ml-2" title="We emailed them a link to confirm this address"><Badge tone="plain">Email not confirmed</Badge></span> : null}{h.fieldGuide.schoolId && m.inFieldGuide ? <span className="ml-2" title="Linked to this person in Field Guide"><Badge tone="plain">Field Guide</Badge></span> : null}</td>
              <td>{m.officer ? `${OFFICER_LABEL[m.officer]}, ` : ""}{KIND_LABEL[m.kind]}{!m.voting && m.kind !== "advisor" ? " (not voting)" : ""}{h.board.actingTreasurerId === m.id ? ", acting treasurer" : ""}</td>
              <td>{fmtDate(m.termEnd)}</td>
              <td>{(() => { const r = rateOf(m.id); if (!r || !r.recorded) return <span className={muted} title={r?.held ? `Attendance not recorded for ${r.held} held meeting${r.held === 1 ? "" : "s"}` : undefined}>—</span>; return <Link href={`/board/${id}/people/${m.id}`} className={`hover:underline ${r.rate !== null && r.rate < 0.75 ? "font-semibold text-[#8a2a1f]" : "text-[#1A1A1A]"}`} title={`${r.attended} of ${r.recorded} meetings with attendance recorded this school year${r.unrecorded ? `; ${r.unrecorded} not recorded` : ""}`}>{pct(r.rate)} <span className="text-xs text-[#6B6B6B]">({r.attended}/{r.recorded})</span></Link>; })()}</td>
              <td>{m.access === "manage" ? "Manages" : m.access === "edit" ? "Edits" : "Reads"}</td>
              <td className="text-right">{canManage && m.status !== "former" ? <button className="text-xs text-[#007E77] hover:underline" disabled={busy} onClick={() => act(async () => { const r = await api.invite(id, m.id); setNotice(`Invitation emailed to ${r.email}.`); })}>{m.invitedAt ? "Invite again" : "Invite"}</button> : null}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
  return (
    <>
      <Err msg={error} onClose={clear} />
      {notice ? <Note tone="good">{notice}</Note> : null}
      <Card title="The board" intro="Adding someone gives them access once they sign in with that address. Invite emails them a sign-in link; board members who aren't in MyWildflower get a board-only account, not listed in the network directory.">
        {roster(current)}
        {canManage ? (
          <form className="mt-4 flex flex-col gap-2 border-t border-[#F0F0F0] pt-4 sm:flex-row" onSubmit={(e) => { e.preventDefault(); void act(() => api.addMember(id, { email, name: name || null, kind }), () => { setEmail(""); setName(""); }); }}>
            <input className={`${input} flex-1`} placeholder="Name" value={name} onChange={(e) => setName(e.target.value)} />
            <input type="email" className={`${input} flex-1`} placeholder="name@example.org" value={email} onChange={(e) => setEmail(e.target.value)} />
            <select className={`${input} sm:w-48`} value={kind} onChange={(e) => setKind(e.target.value)}><option value="director">Director</option><option value="teacher_leader">Teacher leader</option><option value="advisor">Advisor (not voting)</option></select>
            <button className={btn2} disabled={!email}>Add</button>
          </form>
        ) : null}
      </Card>
      {g ? (
        <Card title="Skills matrix" intro={<>Who brings what. The board should have finance, legal, equity, fundraising and community relations covered. <Source k="skillsMatrix" /></>}>
          <div className="overflow-x-auto">
            <table className="text-xs">
              <thead><tr><th></th>{g.skills.map((s) => <th key={s} className="px-1.5 py-1 text-left font-semibold text-[#6B6B6B]">{s}</th>)}</tr></thead>
              <tbody>{current.map((m) => <tr key={m.id}><td className="py-1 pr-3 text-sm">{m.name || m.email}</td>{g.skills.map((s) => <td key={s} className="px-1.5 text-center">{m.skills.includes(s) ? "●" : ""}</td>)}</tr>)}
                <tr className="border-t border-[#F0F0F0]"><td className="py-1 pr-3 font-semibold">Covered</td>{g.skills.map((s) => { const n = current.filter((m) => m.skills.includes(s)).length; return <td key={s} className={`px-1.5 text-center font-semibold ${n ? "text-[#005651]" : "text-[#8a2a1f]"}`}>{n}</td>; })}</tr>
              </tbody>
            </table>
          </div>
        </Card>
      ) : null}
      {prospects.length ? <Card title="Prospects">{roster(prospects)}</Card> : null}
      {former.length ? <Card title="Former members">{roster(former)}</Card> : null}
    </>
  );
}

// ---------- one member ----------
export function MemberPage() {
  const [, params] = useRoute("/board/:id/people/:mid");
  const id = params?.id ?? "", mid = params?.mid ?? "";
  const { data: g } = useLoad(() => api.guidance(), []);
  const home = useLoad(() => api.get(id), [id]);
  useMovedBoard(id, home.error);
  const att = useLoad(() => api.attendance(id, { memberId: mid }), [id, mid]);
  const { act, error, clear } = useAct(() => { home.reload(); att.reload(); });
  const h = home.data;
  const m = h?.members.find((x) => x.id === mid);
  if (home.error) return <div className={shell}><TopBar /><main className="mx-auto max-w-3xl px-4 py-10"><Err msg={home.error} /></main></div>;
  if (!h || !m) return <div className={shell}><TopBar /><main className={`mx-auto max-w-3xl px-4 py-10 ${muted}`}>Loading…</main></div>;
  const manage = h.board.role === "manage";
  const save = (body: any) => act(() => api.updateMember(id, mid, body));
  const role = h.board.roleDescription === "custom" ? null : g?.roleDescriptions[h.board.roleDescription];
  const row = att.data?.members[0];
  return (
    <GuidanceCtx.Provider value={g}>
      <div className={shell}>
        <TopBar />
        <main className={`max-w-4xl space-y-5 ${pageBody}`}>
          <Link href={`/board/${id}?tab=people`} className="text-xs text-[#6B6B6B] hover:underline">← People</Link>
          <h1 className={pageTitle}>{m.name || m.email}</h1>
          <Err msg={error} onClose={clear} />
          <Card title="On the board">
            <div className="grid gap-3 sm:grid-cols-3">
              <Field label="Name"><Text disabled={!manage} value={m.name} onSave={(v) => save({ name: v || null })} /></Field>
              <Field label="Email"><input className={input} disabled value={m.email} /></Field>
              <Field label="Status"><Select disabled={!manage} value={m.status} options={[["prospect", "Prospect"], ["invited", "Invited"], ["active", "Active"], ["former", "Former"]] as const} onChange={(v) => v && save({ status: v })} /></Field>
              <Field label="Kind"><Select disabled={!manage} value={m.kind} options={Object.entries(KIND_LABEL) as [string, string][]} onChange={(v) => v && save({ kind: v })} /></Field>
              <Field label="Officer"><Select disabled={!manage} value={m.officer} blank="None" options={Object.entries(OFFICER_LABEL) as [string, string][]} onChange={(v) => save({ officer: v })} /></Field>
              <Field label="Access"><Select disabled={!manage} value={m.access} options={[["manage", "Manages the board"], ["edit", "Edits meetings and records"], ["view", "Reads"]] as const} onChange={(v) => v && save({ access: v })} /></Field>
              <Field label="Term starts"><Text type="date" disabled={!manage} value={m.termStart} onSave={(v) => save({ termStart: v || null })} /></Field>
              <Field label="Term ends"><Text type="date" disabled={!manage} value={m.termEnd} onSave={(v) => save({ termEnd: v || null })} /></Field>
              <Field label="Votes"><Select disabled={!manage} value={m.voting ? "yes" : "no"} options={[["yes", "Voting"], ["no", "Not voting"]] as const} onChange={(v) => save({ voting: v === "yes" })} /></Field>
            </div>
            <div className="mt-3 flex flex-wrap gap-4 text-sm">
              <label className="flex items-center gap-2"><input type="checkbox" disabled={!manage} checked={m.paidStaff} onChange={(e) => save({ paidStaff: e.target.checked })} /> Paid staff of the school</label>
              <label className="flex items-center gap-2"><input type="checkbox" disabled={!manage} checked={m.relativeOfTl} onChange={(e) => save({ relativeOfTl: e.target.checked })} /> Relative of a teacher leader</label>
            </div>
            {manage && m.status !== "former" ? <button className="mt-4 text-xs text-[#8a2a1f] hover:underline" onClick={() => { if (confirm(`Take ${m.name || m.email} off the board?`)) void act(() => api.removeMember(id, mid)); }}>Take off the board</button> : null}
          </Card>
          <Card title="Role" intro={role ? role.name : "This board's own role description"}>
            {role ? <ul className="list-disc space-y-1 pl-5 text-sm">{role.points.map((p) => <li key={p}>{p}</li>)}</ul> : <p className="whitespace-pre-wrap text-sm">{h.board.roleText || "Not written yet (Settings)."}</p>}
            <div className="mt-3"><Field label="Notes for this member's role" help="What this person in particular takes on, such as a committee or a project."><Text multiline disabled={!manage} value={m.roleNote} onSave={(v) => save({ roleNote: v })} /></Field></div>
            <div className="mt-2"><Source k="roleDescription" /></div>
          </Card>
          {g ? (
            <Card title="Skills">
              <div className="flex flex-wrap gap-3 text-sm">{g.skills.map((s) => <label key={s} className="flex items-center gap-1.5"><input type="checkbox" disabled={!manage} checked={m.skills.includes(s)} onChange={(e) => save({ skills: e.target.checked ? [...m.skills, s] : m.skills.filter((x) => x !== s) })} />{s}</label>)}</div>
            </Card>
          ) : null}
          <Card title="Onboarding and disclosures">
            <p className="text-sm">{m.onboarding.length} of {g?.onboarding.length ?? 10} onboarding steps done. Conflict of interest disclosure: {m.coiDisclosedOn ? fmtDate(m.coiDisclosedOn) : "not yet"}. Commitments: {m.commitmentsSignedOn ? fmtDate(m.commitmentsSignedOn) : "not yet"}.</p>
            {g ? <ul className="mt-2 space-y-1 text-sm">{g.onboarding.map((o) => <li key={o.key}>{m.onboarding.includes(o.key) ? "✓" : "○"} {o.title}</li>)}</ul> : null}
          </Card>
          <Card title="Attendance" intro="Plans to attend, and who was recorded at each meeting.">
            {row ? (
              <>
                <p className="mb-3 text-sm">{row.recorded ? `${row.attended} of ${row.recorded} meetings with attendance recorded while on the board (${pct(row.rate)}).` : "No attendance recorded yet."}{row.unrecorded ? ` Not recorded: ${row.unrecorded} held meeting${row.unrecorded === 1 ? "" : "s"}.` : ""}{row.saidYesThenAbsent ? ` Said they'd come and didn't: ${row.saidYesThenAbsent}.` : ""}</p>
                <AttendanceTable cells={[...row.upcoming, ...row.record.filter((r) => r.status === "held").reverse()]} boardId={id} />
              </>
            ) : <p className={muted}>Loading…</p>}
          </Card>
          {manage ? <Card title="Private notes"><Text multiline rows={4} value={m.notes} onSave={(v) => save({ notes: v })} /></Card> : null}
        </main>
      </div>
    </GuidanceCtx.Provider>
  );
}

function AttendanceTable({ cells, boardId }: { cells: { meetingId: string; title: string; meetsOn: string; status: string; plan: string | null; planNote: string; attended: string | null }[]; boardId: string }) {
  return (
    <table className="w-full text-sm">
      <thead><tr className="text-left text-xs uppercase tracking-wide text-[#6B6B6B]"><th className="py-1">Meeting</th><th>Plan</th><th>Attended</th></tr></thead>
      <tbody className="divide-y divide-[#F0F0F0]">
        {cells.map((c) => (
          <tr key={c.meetingId}><td className="py-1.5"><Link className={link} href={`/board/${boardId}/meetings/${c.meetingId}`}>{fmtDate(c.meetsOn)}</Link> {c.title}</td>
            <td>{c.plan ? RSVP_LABEL[c.plan] : "–"}{c.planNote ? <span className="text-xs text-[#6B6B6B]"> ({c.planNote})</span> : null}</td>
            <td>{c.status === "held" ? (c.attended ? ATTEND_LABEL[c.attended] : "Not recorded") : ""}</td></tr>
        ))}
      </tbody>
    </table>
  );
}

// The board says what it wants in plain words and gets a list to change, accept or drop. Nothing is saved until it accepts.
function ProposeSchedule({ h, id, canEdit, onAdded }: { h: BoardHome; id: string; canEdit: boolean; onAdded: () => unknown }) {
  const { act, error, busy, clear } = useAct(() => {});
  const [open, setOpen] = useState(false); const [description, setDescription] = useState("");
  const [list, setList] = useState<(ProposedMeeting & { key: number })[] | null>(null); const [note, setNote] = useState("");
  const close = () => { setOpen(false); setList(null); setNote(""); clear(); };
  const propose = () => act(async () => { const r = await api.proposeMeetings(id, description); setList(r.meetings.map((m, key) => ({ ...m, key }))); setNote(r.note); });
  const accept = () => act(async () => { await api.acceptMeetings(id, list!.map(({ key, ...m }) => m)); close(); setDescription(""); await onAdded(); });
  const change = (key: number, v: Partial<ProposedMeeting>) => setList(list!.map((m) => (m.key === key ? { ...m, ...v } : m)));
  if (!canEdit) return <p className={muted}>No meetings are scheduled yet.</p>;
  if (!open) return (
    <div className="space-y-2">
      <p className={muted}>No meetings are scheduled yet. Add them one at a time on the Meetings tab, or describe the schedule you want and get a list to look over.</p>
      <button className={btn2} onClick={() => setOpen(true)}>Propose a meeting schedule</button>
    </div>
  );
  return (
    <div className="space-y-3">
      <Err msg={error} onClose={clear} />
      <Field label="When would you like to meet?">
        <textarea className={input} rows={3} maxLength={2000} value={description} onChange={(e) => setDescription(e.target.value)} placeholder="For example: the second Tuesday of every other month at 6:30 pm through next June, but not in July." />
      </Field>
      <p className={muted}>Leave this empty to start from Wildflower's usual calendar for the next {h.board.planMonths} months. Nothing is saved until you accept the list.</p>
      <div className="flex flex-wrap gap-2">
        <button className={list ? btn2 : btn} disabled={busy} onClick={propose}>{busy ? "Working…" : list ? "Make a new list" : "Make a list"}</button>
        {!list ? <button className={btn2} disabled={busy} onClick={close}>Cancel</button> : null}
      </div>
      {list ? (
        <div className="space-y-3 border-t border-[#F0F0F0] pt-3">
          {note ? <Note tone="plain">{note}</Note> : null}
          <ul className="space-y-2">
            {list.map((m) => (
              <li key={m.key} className="flex flex-col gap-2 border-b border-[#F0F0F0] pb-2 sm:flex-row sm:items-center sm:border-0 sm:pb-0">
                <span className="w-10 shrink-0 text-xs text-[#6B6B6B]">{m.meetsOn ? fmtDate(m.meetsOn, { weekday: "short" }) : ""}</span>
                <input type="date" aria-label="Date" min={todayIso()} className={`${input} sm:w-40`} value={m.meetsOn} onChange={(e) => change(m.key, { meetsOn: e.target.value })} />
                <input type="time" aria-label="Start time" className={`${input} sm:w-32`} value={m.startTime ?? ""} onChange={(e) => change(m.key, { startTime: e.target.value || null })} />
                <input aria-label="Title" maxLength={200} className={`${input} flex-1`} value={m.title} onChange={(e) => change(m.key, { title: e.target.value })} />
                <button className="self-start rounded p-1.5 text-[#6B6B6B] hover:bg-[#F7F7F7] hover:text-[#8a2a1f] sm:self-auto" title="Take out" aria-label={`Take out ${m.title}, ${m.meetsOn}`} onClick={() => setList(list.filter((x) => x.key !== m.key))}><Trash2 className="h-4 w-4" aria-hidden /></button>
              </li>
            ))}
          </ul>
          <div className="flex flex-wrap items-center gap-2">
            <button className={btn} disabled={busy || !list.length || list.some((m) => !m.meetsOn)} onClick={accept}>Accept and add {list.length} {list.length === 1 ? "meeting" : "meetings"}</button>
            <button className={btn2} disabled={busy} onClick={close}>Cancel</button>
          </div>
          <p className={muted}>Accepted meetings start as not confirmed. No invitations go out until you confirm each one.</p>
        </div>
      ) : null}
    </div>
  );
}

// ---------- switching boards ----------
// Your own school's board comes first, then boards you serve on, then boards shared with Wildflower (read only).
// ---------- attendance (shown on the meetings and people pages) ----------
// The school year so far, plus the next planned meetings.
function useAttendance(h: BoardHome, id: string) {
  const from = `${h.schoolYear}-${String(h.board.fiscalYearStartMonth).padStart(2, "0")}-01`;
  return useLoad(() => api.attendance(id, { from, to: todayIso() }), [id, from]);
}

type AttRow = Awaited<ReturnType<typeof api.attendance>>["members"][number];
function MeetingAttendance({ m, rows }: { m: any; rows?: AttRow[] }) {
  if (!rows || m.status === "cancelled") return null;
  if (m.status === "held") {
    const marks = rows.map((r) => r.record.find((c) => c.meetingId === m.id)?.attended).filter((v) => v);
    if (!marks.length) return <span className="w-full text-xs text-[#6B6B6B]">Attendance not taken</span>;
    const there = marks.filter((v) => v === "present" || v === "remote").length;
    const remote = marks.filter((v) => v === "remote").length;
    return <span className="w-full text-xs text-[#6B6B6B]">{there} of {marks.length} there{remote ? `, ${remote} remote` : ""}</span>;
  }
  const plans = rows.map((r) => r.upcoming.find((c) => c.meetingId === m.id)?.plan);
  if (!plans.some((v) => v)) return null;
  const yes = plans.filter((v) => v === "yes").length, no = plans.filter((v) => v === "no").length, maybe = plans.filter((v) => v === "maybe").length;
  return <span className="w-full text-xs text-[#6B6B6B]">{yes} coming{maybe ? `, ${maybe} maybe` : ""}{no ? `, ${no} can't` : ""}</span>;
}

// ---------- resolutions ----------
const resolutionEffects = {
  leadership: { label: "School leadership", summary: "Changes Teacher Leader access at this school on adoption." },
  policy: { label: "Policy adoption", summary: "Files the policy in board documents and queues its link for the linked school’s governance documents." },
  plan: { label: "Budget ratification", summary: "Ratifies the complete school plan, including the annual budget, tuition schedule and five-year outlook." },
};

function Resolutions({ h, id, canEdit }: P) {
  const g = useGuidance();
  const list = useLoad(() => api.resolutions(id), [id]);
  const meetings = useLoad(() => api.meetings(id), [id]);
  const options = useLoad(() => canEdit ? api.leadership(id) : Promise.resolve({ enabled: false, roles: [] }), [id, canEdit]);
  const [target, setTarget] = useState("");
  const [email, setEmail] = useState("");
  const [interim, setInterim] = useState(false);
  const [through, setThrough] = useState("");
  const choice = options.data?.roles.find(o => o.appointment === target);
  const { act, error, clear } = useAct(() => { list.reload(); options.reload(); });
  const [tpl, setTpl] = useState(() => new URLSearchParams(window.location.search).get("resolution") ?? ""); const [meetingId, setMeetingId] = useState("");
  const [open, setOpen] = useState<string | null>(null);
  const [q, setQ] = useState("");
  const [category, setCategory] = useState("all");
  const [policyKey, setPolicyKey] = useState("");
  const [policyTitle, setPolicyTitle] = useState("");
  const [policyUrl, setPolicyUrl] = useState("");
  const policy = tpl === "adopt_policy";
  const shown = (list.data ?? []).filter(r =>
    (category === "all" || (category === "actions" ? !!r.effect : category === "plan" ? r.effect === "plan" : !r.effect)) &&
    (!q || `${r.number} ${r.title} ${r.body}`.toLowerCase().includes(q.toLowerCase())));
  const template = g?.resolutionTemplates.find((t) => t.key === tpl);
  // Meetings a resolution can go on: planned, not archived (archived meetings don't show anywhere here).
  const upcoming = (meetings.data ?? []).filter((m) => m.status === "planned" && !m.archivedAt && m.minutesStatus !== "approved").reverse();
  const meetingName = Object.fromEntries((meetings.data ?? []).filter((m) => !m.archivedAt).map((m) => [m.id, `${m.title}, ${fmtDate(m.meetsOn)}`]));
  return (
    <>
      <Err msg={error || list.error || options.error} onClose={clear} />
      {canEdit && g ? (
        <Card title="Draft a resolution" intro="Choose a resolution with an action to update school records on adoption. Other resolutions record the board’s decision.">
          <div className="grid gap-2 sm:grid-cols-[1fr_14rem_auto]">
            <select className={input} aria-label="Resolution type" value={tpl} onChange={e => {
              setTpl(e.target.value);
              if (e.target.value === "school-plan") { setCategory("plan"); setQ(""); }
              else if (category === "plan") setCategory("all");
            }}>
              <option value="">Your own words</option>
              <optgroup label="Resolutions with actions">
                {options.data?.enabled && <option value="leadership">Appoint or remove a Teacher Leader</option>}
                <option value="adopt_policy">Adopt and file a policy</option>
                <option value="school-plan">Ratify the school plan and budget</option>
              </optgroup>
              {g.resolutionGroups.map(grp => <optgroup key={grp.key} label={grp.title}>
                {g.resolutionTemplates.filter(t => t.group === grp.key && t.key !== "adopt_policy").map(t =>
                  <option key={t.key} value={t.key}>{t.title}</option>)}
              </optgroup>)}
            </select>
            {tpl !== "school-plan" && tpl !== "leadership" && <>
              <select className={input} aria-label="Board meeting" value={meetingId} onChange={e => setMeetingId(e.target.value)}>
                <option value="">Not on a meeting yet</option>
                {upcoming.map(m => <option key={m.id} value={m.id}>{fmtDate(m.meetsOn)} {m.title}</option>)}
              </select>
              <button className={btn} disabled={policy && (!policyKey || !policyUrl.trim() || (policyKey === "other" && !policyTitle.trim()))}
                onClick={() => act(async () => {
                  const r = await api.draftResolution(id, {
                    meetingId: meetingId || null,
                    ...(tpl ? { templateKey: tpl } : { title: "New resolution", body: "RESOLVED, that " }),
                    ...(policy ? { policyKey, policyTitle, policyUrl } : {}),
                  });
                  setCategory("all"); setQ(""); setOpen(r.id); setPolicyTitle(""); setPolicyUrl(""); setPolicyKey("");
                })}>Draft</button>
            </>}
          </div>
          {policy && <div className="mt-3 space-y-2">
            <select aria-label="Policy type" className={input} value={policyKey} onChange={e => setPolicyKey(e.target.value)}>
              <option value="">Choose a policy</option>
              {g.policies.map(p => <option key={p.key} value={p.key}>{p.title}</option>)}
              <option value="other">Other policy</option>
            </select>
            {policyKey === "other" && <input aria-label="Policy title" placeholder="Policy title" className={input} value={policyTitle} onChange={e => setPolicyTitle(e.target.value)} />}
            <input aria-label="Final policy link" type="url" placeholder="https://… Link to the final policy" className={input} value={policyUrl} onChange={e => setPolicyUrl(e.target.value)} />
            <p className={muted}>Use a link to the final version that directors can open. Adoption saves the link in board documents. {h.board.fgSchoolId ? "It also queues the link for Field Guide governance documents." : "This board has no linked Field Guide school."} File sharing stays unchanged.</p>
          </div>}
          {tpl === "school-plan" && <p className="mt-3">A Teacher Leader submits the complete plan from Planning. Open that proposal in the log below to vote on the budget, tuition and five-year outlook together.</p>}
          {tpl === "approve_budget" && <p className="mt-3">This sample records a vote only. To ratify a budget in Planning, use the submitted school plan.</p>}
          {template ? <p className="mt-2 text-xs text-[#6B6B6B]">When: {template.when} {template.dated ? <span className="text-[#8A5A00]">{template.dated} </span> : null}<a className="underline" href={template.cardPath} target="_blank" rel="noreferrer">See it in Wisdom</a></p> : null}
        </Card>
      ) : null}
      {canEdit && options.data?.enabled && tpl === "leadership" ? (
        <Card title="School leadership" intro="The board may appoint anyone with a verified, linked MyWildflower account, including the chair. No current Teacher Leader is required.">
          <form className="flex flex-wrap items-end gap-2 mb-3" onSubmit={e => {
            e.preventDefault();
            void act(async () => {
              const r = await api.proposeLeadership(id, interim ? { action: "interim", email, through } : { action: "appoint", email });
              setEmail(""); setThrough(""); setInterim(false); setCategory("all"); setQ(""); setOpen(r.id);
            });
          }}>
            <label>MyWildflower email<input className={input} type="email" required value={email} onChange={e => setEmail(e.target.value)} /></label>
            <label>Appointment<select className={input} value={interim ? "interim" : "appoint"} onChange={e => setInterim(e.target.value === "interim")}>
              <option value="appoint">Teacher Leader</option>
              <option value="interim">Interim Teacher Leader</option>
            </select></label>
            {interim && <label>Last day of access<input className={input} type="date" required value={through} onChange={e => setThrough(e.target.value)} /></label>}
            <button className={btn} type="submit">Draft appointment for a vote</button>
          </form>
          {options.data.roles.length > 0 && (
          <div className="flex flex-wrap gap-2">
            <select className={input} aria-label="Leadership action" value={target} onChange={e => setTarget(e.target.value)}>
              <option value="">Choose a person and action</option>
              {options.data.roles.map(o => <option key={o.appointment} value={o.appointment}>{o.label}</option>)}
            </select>
            <button disabled={!choice} className={btn} onClick={() => choice && act(async () => {
              const r = await api.proposeLeadership(id, choice);
              setTarget(""); setCategory("all"); setQ(""); setOpen(r.id);
            })}>Draft for a vote</button>
          </div>
          )}
          <p className={muted}>Check the name on the draft before voting. Both roles give full Teacher Leader access at this school upon adoption. An interim term ends after the selected day. A separate removal vote can end either role earlier.</p>
        </Card>
      ) : null}
      <Card title="Resolutions log" right={<input className={`${input} w-56`} placeholder="Search" value={q} onChange={(e) => setQ(e.target.value)} />}>
        <select className={input} aria-label="Filter resolutions" value={category} onChange={e => setCategory(e.target.value)}>
          <option value="all">All resolutions</option>
          <option value="actions">Resolutions with actions</option>
          <option value="plan">School plan votes</option>
          <option value="other">Other resolutions</option>
        </select>
        {list.data && !shown.length ? <p className={muted}>None yet.</p> : null}
        <ul className="divide-y divide-[#F0F0F0]">
          {shown.map((r) => <ResolutionRow key={r.id} r={r} h={h} boardId={id} canEdit={canEdit} open={open === r.id} onToggle={() => setOpen(open === r.id ? null : r.id)} act={act} upcoming={upcoming} meetingName={meetingName} />)}
        </ul>
      </Card>
    </>
  );
}

function ResolutionRow({ r, h, boardId, canEdit, open, onToggle, act, upcoming, meetingName }: {
  r: Resolution; h: BoardHome; boardId: string; canEdit: boolean; open: boolean; onToggle: () => void; act: (fn: () => Promise<unknown>) => Promise<void>;
  upcoming: { id: string; title: string; meetsOn: string }[]; meetingName: Record<string, string>;
}) {
  const [adopted, setAdopted] = useState(todayIso());
  const [yes, setYes] = useState<number | null>(r.votesYes); const [no, setNo] = useState<number | null>(r.votesNo ?? 0); const [ab, setAb] = useState<number | null>(r.votesAbstain ?? 0);
  useEffect(() => { setYes(r.votesYes); setNo(r.votesNo ?? 0); setAb(r.votesAbstain ?? 0); }, [r.votesYes, r.votesNo, r.votesAbstain]);
  const names = Object.fromEntries(h.members.map((m) => [m.id, m.name || m.email]));
  const myVoting = h.members.find((m) => m.id === h.myMemberId && m.voting)?.id ?? null;
  const draft = r.status === "draft";
  const leadership = r.effect === "leadership";
  const effect = r.effect ? resolutionEffects[r.effect] : null;
  return (
    <li className="py-3">
      <button className="flex w-full items-center justify-between gap-3 text-left" onClick={onToggle}>
        <span><span className="text-xs text-[#6B6B6B]">{r.number || "Draft"}</span> <strong className="text-[#007E77]">{r.title}</strong>{effect && <Badge tone="plain">{effect.label}</Badge>}{draft ? <span className="ml-2 text-xs text-[#6B6B6B]">{r.meetingId && meetingName[r.meetingId] ? `On the agenda for ${meetingName[r.meetingId]}` : "Not on a meeting yet"}</span> : null}</span>
        <span className="flex items-center gap-2 text-xs text-[#6B6B6B]">{r.adoptedOn ? fmtDate(r.adoptedOn) : null}<Badge tone={r.status === "adopted" ? "good" : r.status === "draft" ? "warn" : "plain"}>{r.status}</Badge></span>
      </button>
      {open ? (
        <div className="mt-3 space-y-3">
          {effect && <div className="rounded-lg bg-[#eff8f6] p-3 text-sm">
            <strong>{effect.label}</strong>
            {draft && <p>{r.effect === "policy" && !h.board.fgSchoolId ? "Files the policy in board documents only. No Field Guide school is linked." : effect.summary}</p>}
            {r.policyUrl && <a href={r.policyUrl} target="_blank" rel="noreferrer" className="underline">Open the policy for this vote</a>}
          </div>}
          {draft && !effect && r.templateKey === "adopt_policy" && <p>This earlier draft has no attached policy. To file it automatically, draft a new policy resolution with the final link.</p>}
          {draft && !effect && r.templateKey === "approve_budget" && <p>This records a vote only. Use a submitted school plan to change the approved budget in Planning.</p>}
          {draft || r.votes?.length ? <VoteBox votes={r.votes ?? []} names={names} myId={myVoting} open={draft} onVote={(v) => act(() => api.vote(boardId, "resolution", r.id, v))} /> : null}
          {draft && canEdit ? (
            <>
              {leadership ? <div><p>{r.body}</p><p className={muted}>A majority of active voting members must vote yes here. Check your bylaws and confirm the result today. Recording adoption changes access immediately.</p></div> : <>
              <Field label="Board meeting" help="The resolution goes on that meeting's agenda as a decision. Moving it takes it off the other meeting's agenda.">
                <select className={input} value={r.meetingId && (upcoming.some((m) => m.id === r.meetingId) || meetingName[r.meetingId]) ? r.meetingId : ""} onChange={(e) => act(() => api.updateResolution(boardId, r.id, { meetingId: e.target.value || null }))}>
                  <option value="">Not on a meeting yet</option>
                  {r.meetingId && !upcoming.some((m) => m.id === r.meetingId) && meetingName[r.meetingId] ? <option value={r.meetingId} disabled>{meetingName[r.meetingId]} (already held)</option> : null}
                  {upcoming.map((m) => <option key={m.id} value={m.id}>{fmtDate(m.meetsOn)} {m.title}</option>)}
                </select>
              </Field>
              {effect ? <p className="whitespace-pre-wrap break-words">{r.body}</p> : <>
              <Field label="Title"><Text value={r.title} onSave={(v) => act(() => api.updateResolution(boardId, r.id, { title: v }))} /></Field>
              <Field label="Text"><Text multiline rows={6} value={r.body} onSave={(v) => act(() => api.updateResolution(boardId, r.id, { body: v }))} /></Field>
              </>}
              </>}
              <div className="flex flex-wrap items-end gap-3 rounded-lg border border-[#F0F0F0] bg-[#FAFAFA] p-3">
                {!leadership && <>
                <Field label="Adopted on"><input type="date" className={input} value={adopted} onChange={(e) => setAdopted(e.target.value)} /></Field>
                <Field label="Yes"><Num value={yes} onSave={setYes} max={50} /></Field>
                <Field label="No"><Num value={no} onSave={setNo} max={50} /></Field>
                <Field label="Abstain"><Num value={ab} onSave={setAb} max={50} /></Field>
                </>}
                <button className={btn} onClick={() => { if (confirm("Record this resolution as adopted by the board? It is then locked.")) void act(() => api.decideResolution(boardId, r.id, leadership ? { status: "adopted" } : { status: "adopted", adoptedOn: adopted, votesYes: yes, votesNo: no, votesAbstain: ab })); }}>Record as adopted</button>
                <button className={btn2} onClick={() => act(() => api.decideResolution(boardId, r.id, leadership ? { status: "failed" } : { status: "failed", votesYes: yes, votesNo: no, votesAbstain: ab }))}>Failed</button>
                <button className="text-xs text-[#8a2a1f] hover:underline" onClick={() => { if (confirm("Delete this draft?")) void act(() => api.deleteResolution(boardId, r.id)); }}>Delete draft</button>
              </div>
            </>
          ) : (
            <>
              <pre className="whitespace-pre-wrap font-sans text-sm">{r.body}</pre>
              {r.votesYes !== null ? <p className="text-xs text-[#6B6B6B]">Vote: {r.votesYes} in favor, {r.votesNo ?? 0} against, {r.votesAbstain ?? 0} abstaining.</p> : null}
              {r.status === "adopted" && canEdit && !leadership && r.effect !== "plan" ? <button className="text-xs text-[#8a2a1f] hover:underline" onClick={() => { if (confirm("Record that the board rescinded this resolution?")) void act(() => api.decideResolution(boardId, r.id, { status: "rescinded" })); }}>Record as rescinded</button> : null}
            </>
          )}
        </div>
      ) : null}
    </li>
  );
}

// ---------- documents ----------
function Documents({ id, canEdit }: P) {
  const g = useGuidance();
  const d = useLoad(() => api.documents(id), [id]);
  const { act, error, clear } = useAct(d.reload);
  const [busy, setBusy] = useState<string | null>(null);
  const share = async (x: any, on: boolean) => {
    if (on && !confirm(`Share "${x.title}" with the network?\n\nEveryone who uses the Library, at every Wildflower school, will be able to see it straight away, with your name and the board's name. Check it first for anything private: names of children or families, pay, account numbers, or matters the board discussed in private.\n\nWildflower staff will look it over afterwards. You can stop sharing at any time.`)) return;
    setBusy(x.id);
    await act(() => (on ? api.shareDocument(id, x.id) : api.unshareDocument(id, x.id)));
    setBusy(null);
  };
  const [title, setTitle] = useState(""); const [url, setUrl] = useState(""); const [kind, setKind] = useState("bylaws"); const [policy, setPolicy] = useState(""); const [adopted, setAdopted] = useState("");
  return (
    <>
      <Err msg={error || d.error} onClose={clear} />
      {d.data?.missing.length ? <Note tone="warn">Missing: {d.data.missing.join(", ")}.</Note> : null}
      <Card title="Key documents" intro="Links to where each document lives (Google Drive and the like).">
        <ul className="divide-y divide-[#F0F0F0]">
          {(d.data?.documents ?? []).map((x) => (
            <li key={x.id} className="flex items-center justify-between gap-3 py-2 text-sm">
              <span><Badge tone="plain">{g?.documentKinds[x.kind] ?? x.kind}</Badge> <a className={link} href={x.url} target="_blank" rel="noreferrer">{x.title}</a>{x.adoptedOn ? <span className="text-xs text-[#6B6B6B]"> · adopted {fmtDate(x.adoptedOn)}</span> : null}</span>
              <span className="flex shrink-0 flex-wrap items-center justify-end gap-3 text-xs">
                {x.shared?.state === "live" ? <a className={link} href={x.shared.path} target="_blank" rel="noreferrer">Shared with the network</a> : null}
                {x.shared?.state === "taken_down" ? <span className="text-[#6B6B6B]">Wildflower staff took this out of the Library{x.shared.note ? `: ${x.shared.note}` : ""}</span> : null}
                {canEdit && x.shared?.state === "live" ? <button className="text-[#007E77] hover:underline" disabled={busy === x.id} onClick={() => void share(x, false)}>{busy === x.id ? "Working…" : "Stop sharing"}</button> : null}
                {canEdit && d.data?.canShare && !x.shared ? <button className="text-[#007E77] hover:underline" disabled={busy === x.id} onClick={() => void share(x, true)}>{busy === x.id ? "Sharing…" : "Share with the network"}</button> : null}
                {canEdit ? <button className="text-[#8a2a1f] hover:underline" onClick={() => { if (x.shared?.state !== "live" || confirm("Remove this document? It also stops being shared with the network.")) void act(() => api.removeDocument(id, x.id)); }}>Remove</button> : null}
              </span>
            </li>
          ))}
        </ul>
        {canEdit && g ? (
          <form className="mt-4 grid gap-2 border-t border-[#F0F0F0] pt-4 sm:grid-cols-2" onSubmit={(e) => { e.preventDefault(); void act(() => api.addDocument(id, { title, url, kind: policy ? "policy" : kind, policyKey: policy || null, adoptedOn: adopted || null }), () => { setTitle(""); setUrl(""); setPolicy(""); setAdopted(""); }); }}>
            <input className={input} placeholder="Title" value={title} onChange={(e) => setTitle(e.target.value)} />
            <input className={input} placeholder="https://drive.google.com/…" value={url} onChange={(e) => setUrl(e.target.value)} />
            <select className={input} value={policy ? "policy" : kind} onChange={(e) => { setKind(e.target.value); if (e.target.value !== "policy") setPolicy(""); }}>{Object.entries(g.documentKinds).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select>
            {(policy || kind === "policy") ? <select className={input} value={policy} onChange={(e) => setPolicy(e.target.value)}><option value="">Which policy?</option>{g.policies.map((p) => <option key={p.key} value={p.key}>{p.title}</option>)}</select> : <span />}
            <Field label="Adopted on"><input type="date" className={input} value={adopted} onChange={(e) => setAdopted(e.target.value)} /></Field>
            <div className="flex items-end"><button className={btn2} disabled={!title || !url}>Add the document</button></div>
          </form>
        ) : null}
      </Card>
      <Card title="Policies" intro="The board policies the Library has templates for, with when each is due for review.">
        <ul className="divide-y divide-[#F0F0F0]">
          {(d.data?.policies ?? []).map((p) => (
            <li key={p.key} className="flex flex-wrap items-center justify-between gap-2 py-2 text-sm">
              <span><strong>{p.title}</strong> <a className="text-xs text-[#007E77] underline" href={p.library.path} target="_blank" rel="noreferrer">Template</a></span>
              <span className="text-xs">{p.document ? <a className={link} href={p.document.url} target="_blank" rel="noreferrer">Adopted {fmtDate(p.document.adoptedOn)}</a> : <Badge tone="warn">Not adopted</Badge>}{p.reviewOn ? <span className={`ml-2 ${p.overdue ? "font-semibold text-[#8a2a1f]" : "text-[#6B6B6B]"}`}>Review by {fmtDate(p.reviewOn)}</span> : null}</span>
            </li>
          ))}
        </ul>
      </Card>
    </>
  );
}

// ---------- settings ----------
function Settings({ h, id, reload }: P) {
  const g = useGuidance();
  const { act, error, clear } = useAct(reload);
  const b = h.board;
  const save = (body: any) => act(() => api.update(id, body));
  const hist = useLoad(() => api.history(id), [id]);
  const template: TemplateItem[] = b.agendaTemplate ?? g?.defaultAgenda.map(({ section, title, minutes }) => ({ section, title, minutes })) ?? [];
  const setTemplate = (t: TemplateItem[] | null) => save({ agendaTemplate: t });
  const current = h.members.filter((m) => m.status === "active" || m.status === "invited");
  const publicUrl = b.publicSlug ? `${window.location.origin}/board/public/${b.publicSlug}` : null;
  return (
    <>
      <Err msg={error} onClose={clear} />
      {/* Only the board's own settings: the school's name, state, stage, first year and fiscal year are the school's,
          kept in Field Guide and School settings. */}
      <Card title="From your bylaws" intro="The tool checks quorum, notice and terms against these.">
        <div className="grid gap-3 sm:grid-cols-3">
          <Field label="Quorum" help="Leave empty for a majority of voting members"><Num value={b.quorumNumber} min={1} max={50} onSave={(v) => save({ quorumNumber: v })} /></Field>
          <Field label="Days of notice"><Num value={b.noticeDays} max={60} onSave={(v) => v !== null && save({ noticeDays: v })} /></Field>
          <Field label="Term length (years)"><Num value={b.termYears} min={1} max={6} onSave={(v) => v && save({ termYears: v })} /></Field>
          <Field label="Fewest directors"><Num value={b.minDirectors} min={1} max={50} onSave={(v) => v && save({ minDirectors: v })} /></Field>
          <Field label="Most directors"><Num value={b.maxDirectors} min={1} max={50} onSave={(v) => save({ maxDirectors: v })} /></Field>
          <Field label="Written consent"><Select value={b.writtenConsent} options={[["unanimous", "Allowed, unanimous"], ["majority", "Allowed, majority"], ["not_allowed", "Not allowed"]] as const} onChange={(v) => v && save({ writtenConsent: v })} /></Field>
          <Field label="Acting treasurer" help="Only when no treasurer is named. Without one, the chair acts."><Select value={b.actingTreasurerId} blank="The chair" options={current.map((m) => [m.id, m.name || m.email] as [string, string])} onChange={(v) => save({ actingTreasurerId: v })} /></Field>
        </div>
      </Card>
      <Card title="What the board's year includes" intro="These add the matching decisions to the board's year.">
        <div className="grid gap-3 sm:grid-cols-3">
          <Field label="Kind"><Select value={b.kind} options={[["independent", "Independent"], ["charter", "Charter"]] as const} onChange={(v) => v && save({ kind: v })} /></Field>
          <Field label="Insurance renews in month"><Num value={b.insuranceRenewalMonth} min={1} max={12} onSave={(v) => save({ insuranceRenewalMonth: v })} /></Field>
          <div className="flex flex-col gap-2 pt-5 text-sm">
            <label className="flex items-center gap-2"><input type="checkbox" checked={b.hasAudit} onChange={(e) => save({ hasAudit: e.target.checked })} /> Has an audit</label>
            <label className="flex items-center gap-2"><input type="checkbox" checked={b.hasLoans} onChange={(e) => save({ hasLoans: e.target.checked })} /> Has loans</label>
            <label className="flex items-center gap-2"><input type="checkbox" checked={b.openMeetings} onChange={(e) => save({ openMeetings: e.target.checked })} /> Open meeting rules apply</label>
          </div>
        </div>
      </Card>
      <Card title="Board member role" intro={<>Wildflower's two sensible defaults, or your own. <Source k="roleDescription" /></>}>
        <Select value={b.roleDescription} options={[["traditional", g?.roleDescriptions.traditional.name ?? "Traditional"], ["teal", g?.roleDescriptions.teal.name ?? "Teal"], ["custom", "Our own description"]] as const} onChange={(v) => v && save({ roleDescription: v })} />
        {b.roleDescription === "custom" ? (
          <div className="mt-3"><Text multiline rows={8} value={b.roleText || (g ? [...g.roleDescriptions.traditional.purpose, "", ...g.roleDescriptions.traditional.points].join("\n") : "")} onSave={(v) => save({ roleText: v })} /></div>
        ) : null}
      </Card>
      <Card title="Meetings" intro="Every new meeting starts from this agenda; change it to fit your board. Meetings are kept planned this many months ahead.">
        <div className="mb-4 grid gap-3 sm:grid-cols-3">
          <Field label="Plan meetings ahead (months)"><Num value={b.planMonths} min={6} max={36} onSave={(v) => v && save({ planMonths: v })} /></Field>
          <Field label="Time zone"><Text value={b.timeZone} onSave={(v) => save({ timeZone: v })} placeholder="America/Chicago" /></Field>
          <Field label="Standing video link" help="Goes in every invitation, unless a meeting has its own."><Text value={b.videoLink} onSave={(v) => save({ videoLink: v || null })} placeholder="https://zoom.us/j/…" /></Field>
        </div>
        <label className="mb-4 flex items-center gap-2 text-sm"><input type="checkbox" checked={b.autoInvites} onChange={(e) => save({ autoInvites: e.target.checked })} /> Email calendar invitations to every member when a meeting is confirmed, changed or cancelled</label>
        <h4 className="mb-2 text-xs font-semibold uppercase tracking-wide text-[#6B6B6B]">Agenda template {b.agendaTemplate ? "" : "(Wildflower's default)"}</h4>
        <ul className="space-y-1.5">
          {template.map((t, i) => (
            <li key={i} className="flex items-center gap-2">
              <select className="rounded-md border border-[#EAEAEA] bg-white px-2 py-1 text-xs" value={t.section} onChange={(e) => setTemplate(template.map((x, j) => (j === i ? { ...x, section: e.target.value } : x)))}>{Object.entries(SECTION_LABEL).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select>
              <span className="min-w-0 flex-1"><Text value={t.title} onSave={(v) => v && setTemplate(template.map((x, j) => (j === i ? { ...x, title: v } : x)))} /></span>
              <Num value={t.minutes} onSave={(v) => setTemplate(template.map((x, j) => (j === i ? { ...x, minutes: v } : x)))} />
              <button className="text-xs text-[#6B6B6B]" disabled={i === 0} onClick={() => { const c = [...template]; [c[i - 1], c[i]] = [c[i], c[i - 1]]; setTemplate(c); }}>↑</button>
              <button className="text-xs text-[#8a2a1f]" onClick={() => setTemplate(template.filter((_, j) => j !== i))}>✕</button>
            </li>
          ))}
        </ul>
        <div className="mt-2 flex gap-3"><button className={btn2} onClick={() => setTemplate([...template.filter((t) => t.section !== "closing"), { section: "discussion", title: "New item", minutes: 10 }, ...template.filter((t) => t.section === "closing")])}>Add an item</button>{b.agendaTemplate ? <button className="text-xs text-[#007E77] hover:underline" onClick={() => setTemplate(null)}>Go back to Wildflower's default</button> : null}</div>
      </Card>
      <Card title="Public board page" intro="A page for your school's website with board members' names, roles and terms. Emails are never shown. You choose whether to add meeting dates and approved minutes.">
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Address" help={publicUrl ? <a className="underline" href={publicUrl} target="_blank" rel="noreferrer">{publicUrl}</a> : "Letters, numbers and dashes, e.g. acorn-montessori"}><Text value={b.publicSlug} onSave={(v) => save({ publicSlug: v || null })} /></Field>
          <div className="flex flex-col gap-2 pt-5 text-sm">
            <label className="flex items-center gap-2"><input type="checkbox" checked={b.publicPage} onChange={(e) => save({ publicPage: e.target.checked })} /> Publish the page</label>
            <label className="flex items-center gap-2"><input type="checkbox" checked={b.publicCalendar} onChange={(e) => save({ publicCalendar: e.target.checked })} /> Show upcoming meeting dates</label>
            <label className="flex items-center gap-2"><input type="checkbox" checked={b.publicMinutes} onChange={(e) => save({ publicMinutes: e.target.checked })} /> Show approved minutes</label>
          </div>
        </div>
      </Card>
      <FieldGuideCard h={h} id={id} reload={reload} canManage />
      <Card title="Sharing and archive">
        <label className="flex items-start gap-3 text-sm"><input type="checkbox" className="mt-1" checked={b.shareWithWildflower} onChange={(e) => save({ shareWithWildflower: e.target.checked })} /><span><strong>Share with Wildflower.</strong> <span className="text-[#6B6B6B]">Foundation staff can read this board to help you. They can't change it. Turn it off any time.</span></span></label>
        <button className="mt-4 text-xs text-[#8a2a1f] hover:underline" onClick={() => { if (confirm(b.archived ? "Bring this board back?" : "Archive this board? It stays readable but drops off the list.")) save({ archived: !b.archived }); }}>{b.archived ? "Bring back" : "Archive the board"}</button>
      </Card>
      <Card title="History">
        <ul className="max-h-80 space-y-1.5 overflow-y-auto text-sm">
          {(hist.data ?? []).map((e, i) => <li key={i} className="border-b border-[#F0F0F0] pb-1.5"><span className="text-[#6B6B6B]">{new Date(e.at).toLocaleString()}</span> · <strong>{e.who}</strong> {e.source === "claude" ? <Badge tone="plain">via Claude</Badge> : null} {e.action}</li>)}
        </ul>
      </Card>
    </>
  );
}

/** A setting shown, not edited: it comes from Field Guide. */

// The desk and the meeting have separate permissions and projections. A meeting
// fetches only its frozen summaries, never a draft, checklist or reviewer note.
import { useState } from "react";
import { Link, useRoute, useSearch } from "wouter";
import type { Checks, PacketDesk, Published, Revision } from "../../../server/platform/finance/boardPackets";
import { SOURCES } from "@shared/board/content";
import { Card } from "@/facilities/ui";
import { FinancialReport } from "./FinancialReport";
import { Badge, btn, btn2, Err, Field, fmtDate, input, link, muted, Note, pageBody, pageTitle, Select, shell, tabClass, TopBar, useAct, useLoad } from "./shared";

const root = "/api/finance/board-updates";
const boardPath = (id: string) => `${root}/boards/${encodeURIComponent(id)}`;
const month = (period: string) => fmtDate(`${period}-01`, { month: "long", year: "numeric" });
const date = (stamp: string) => new Date(stamp).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });
const roles = { named: "Treasurer", acting: "Acting treasurer", chair: "Board chair" };
const statuses = { prepared: "Awaiting review", returned: "Changes requested", reviewed: "Reviewed", attached: "In meeting packet" };
const documents = [["bank", "Bank statements"], ["register", "Check register"], ["payroll", "Payroll register"]] as const;

async function request<T>(url: string, body?: unknown): Promise<T> {
  const response = await fetch(url, {
    credentials: "same-origin", cache: "no-store",
    ...(body ? { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) } : {}),
  }).catch(() => null);
  if (response?.status === 401 || response?.status === 403 || response?.status === 404) throw new Error("This financial update isn’t available to you. Check the board and account you’re using.");
  if (response?.status === 409) throw new Error("The update or meeting changed. Refresh to see the latest version.");
  if (!response?.ok || !response.headers.get("content-type")?.includes("application/json")) throw new Error(body ? "We couldn’t confirm this change. Refresh to check the latest status." : "Couldn’t load financial updates. Please try again.");
  return response.json();
}

/** Check permission without downloading private reports on a board or meeting page. */
export function FinancialDeskLink({ boardId, meetingId }: { boardId: string; meetingId?: string }) {
  const { data } = useLoad(async () => {
    const r = await fetch(boardPath(boardId), { method: "HEAD", cache: "no-store", credentials: "same-origin" });
    return r.ok && !r.redirected ? boardId : null;
  }, [boardId]);
  if (data !== boardId) return null;
  return <Link className={meetingId ? `mt-4 inline-block text-sm ${link}` : tabClass(false)}
    href={`/board/${boardId}/financial-updates${meetingId ? "?meeting=" + encodeURIComponent(meetingId) : ""}`}>
    {meetingId ? "Open private financial review" : "Financial updates"}
  </Link>;
}

export function MeetingFinancialUpdates({ boardId, meetingId }: { boardId: string; meetingId: string }) {
  const { data } = useLoad(() => request<Published[]>(`${boardPath(boardId)}/meetings/${encodeURIComponent(meetingId)}`), [boardId, meetingId]);
  if (!data?.length) return null;
  return <div className="mt-5 space-y-4">
    {data.filter((r) => r.meetingId === meetingId).map((r) => (
      <section key={r.id} className="border-t border-[#EAEAEA] pt-4">
        <p className={`mb-3 ${muted}`}>Financial update · Version {r.revision} · Reviewed {date(r.reviewedAt)} · Attached {date(r.attachedAt)}</p>
        <FinancialReport report={r.summary} />
      </section>
    ))}
  </div>;
}

export function FinancialDeskPage() {
  const [, params] = useRoute("/board/:id/financial-updates");
  const query = useSearch();
  const id = params?.id ?? "";
  return <div className={shell}>
    <TopBar />
    <main className={`mx-auto max-w-5xl space-y-5 ${pageBody} !pb-24 print:!pb-0`}>
      <div className="print:hidden">
        <Link href={`/board/${id}`} className={`text-sm ${link}`}>← Board overview</Link>
        <h1 className={`mt-1 ${pageTitle}`}>Financial updates</h1>
        <p className={muted}>Teacher leaders, the reviewer and the board chair can see this page. Other members see only the report attached to their meeting.</p>
      </div>
      <Desk key={`${id}?${query}`} boardId={id} query={new URLSearchParams(query)} />
    </main>
  </div>;
}

function Desk({ boardId, query }: { boardId: string; query: URLSearchParams }) {
  const { data, error, reload, setData } = useLoad(() => request<PacketDesk>(boardPath(boardId)), [boardId]);
  const [selected, setSelected] = useState("");
  const [message, setMessage] = useState("");
  const refresh = () => { setData(null); reload(); };
  if (error || (data && data.boardId !== boardId)) return <div className="space-y-3"><Err msg={error || "This board has changed."} /><button className={btn2} onClick={refresh}>Refresh</button></div>;
  if (!data) return <p className={muted} role="status">Loading financial updates…</p>;

  const revisions = [...data.revisions].sort((a, b) => b.period.localeCompare(a.period) || b.revision - a.revision);
  const period = query.get("period");
  const current = revisions.find((r) => r.id === selected) ?? revisions.find((r) => r.period === period)
    ?? revisions.find((r) => r.canReview || r.canAttach) ?? revisions[0];
  const latest = current && revisions.find((r) => r.period === current.period) === current;
  const prep = (p?: string) => "/board/financial-update?" + new URLSearchParams({ school: data.schoolKey, ...(p ? { period: p } : {}) });
  const saved = (id: string, text: string) => { setSelected(id); setMessage(text); refresh(); };
  return <>
    <div className="flex flex-wrap items-end gap-3 print:hidden">
      {current ? <div className="grow">
        <Field label="Month and version">
          <Select value={current.id} options={revisions.map((r) => [r.id, `${month(r.period)} · Version ${r.revision} · ${statuses[r.status]}`] as const)}
            onChange={(id) => { setMessage(""); setSelected(id ?? ""); }} />
        </Field>
      </div> : null}
      {data.canPrepare ? <Link className={btn2} href={prep()}>Prepare an update</Link> : null}
      <button className={btn2} onClick={() => { setMessage(""); refresh(); }}>Refresh</button>
    </div>
    {message ? <div role="status" className="print:hidden"><Note tone="good">{message}</Note></div> : null}
    {!current ? <Card title="No updates yet"><p className={muted}>A teacher leader prepares the first report in Finance. It will appear here for review.</p></Card> :
      <div key={current.id} className="space-y-5">
        <div className="flex flex-wrap items-center gap-3 print:hidden">
          <Badge tone={current.status === "returned" ? "warn" : current.status === "prepared" ? "plain" : "good"}>{statuses[current.status]}</Badge>
          <span className={muted}>Prepared {date(current.preparedAt)} · Version {current.revision}{latest ? "" : " · Earlier version"}</span>
          {data.canPrepare && latest && current.status === "returned" ? <Link href={prep(current.period)} className={btn2}>Revise this update</Link> : null}
          {current.meetingId ? <Link className={`text-sm ${link}`} href={`/board/${boardId}/meetings/${current.meetingId}`}>Open meeting packet</Link> : null}
        </div>
        {current.note ? <div className="print:hidden"><Note tone={current.status === "returned" ? "warn" : "plain"}>
          <strong>Private review note</strong><p className="whitespace-pre-wrap break-words">{current.note}</p>
        </Note></div> : null}
        <FinancialReport report={current.summary} />
        <div className="space-y-4 print:hidden">
          <Evidence desk={data} revision={current} />
          {latest && current.canReview ? <Review desk={data} revision={current} saved={saved} /> : null}
          {latest && current.canAttach ? <Attach desk={data} revision={current} saved={saved} meeting={query.get("meeting")} /> : null}
        </div>
      </div>}
  </>;
}

type Context = { desk: PacketDesk; revision: Revision };
type Action = Context & { saved: (id: string, message: string) => void };

function Evidence({ desk, revision: r }: Context) {
  const [topic, setTopic] = useState("cash");
  const { checks, sourceNotes } = r.supporting;
  return <Card title="Private review">
    <div className="space-y-3 text-sm">
      {r.reviewedAt ? <p>{r.reviewerRole ? roles[r.reviewerRole] : "Reviewer"} · {statuses[r.status === "returned" ? "returned" : "reviewed"]} {date(r.reviewedAt)}</p>
        : <p>{desk.reviewerRole ? `Assigned to the ${roles[desk.reviewerRole].toLowerCase()}.` : "A treasurer, acting treasurer or chair needs to be assigned."} {desk.canReview && !r.canReview ? "The person who prepared a report can’t review it." : ""}</p>}
      {r.checks ? <ul>{documents.map(([k, label]) => <li key={k}>{label} · {r.checks?.[k] ? "Checked" : "Not checked"}</li>)}</ul> : null}
      {checks.length ? <Note tone="good"><ul className="list-disc space-y-1 pl-4">{checks.map((item, i) => <li key={i}>{item}</li>)}</ul></Note> : null}
      {sourceNotes.length ? <details>
        <summary className={`cursor-pointer ${link}`}>Where the numbers came from</summary>
        <ul className="mt-2 list-disc space-y-1 pl-4">{sourceNotes.map((item, i) => <li key={i}>{item}</li>)}</ul>
      </details> : null}
      <details>
        <summary className={`cursor-pointer ${link}`}>Ask the bookkeeper</summary>
        <div className="mt-2 flex flex-wrap items-end gap-3">
          <Field label="Topic"><Select value={topic} onChange={(v) => setTopic(v ?? "cash")} options={[
            ["cash", "Cash"], ["student", "Student income"], ["facilities", "Facilities"], ["giving", "Giving"],
            ["loans", "Loans"], ["receivables", "Money owed to us"], ["payables", "Bills to pay"], ["accounts", "Accounts"],
          ]} /></Field>
          <a className={btn2} href={`/school/${encodeURIComponent(desk.schoolKey)}/finance/bookkeeper?${new URLSearchParams({ period: r.period, topic })}`}>Open a question in Finance</a>
        </div>
        <p className={`mt-2 ${muted}`}>Requires school finance access. You can also ask a teacher leader to follow up.</p>
      </details>
    </div>
  </Card>;
}

function Review({ desk, revision: r, saved }: Action) {
  const [checks, setChecks] = useState<Checks>({ bank: false, register: false, payroll: false });
  const [note, setNote] = useState("");
  const [decision, setDecision] = useState<"review" | "return" | null>(null);
  const { act, error, busy } = useAct(() => saved(r.id, decision === "review" ? "Review saved. A teacher leader can now attach the report to a meeting." : "Returned to the teacher leaders with your note."));
  return <Card title="Review this version">
    <p className={muted}>Check each item against the school’s private records for {month(r.period)}. If a document is missing, ask the teacher leaders for it. <a className={link} href={SOURCES.financeRoles.path}>Finance roles guide</a></p>
    <fieldset disabled={!!decision} className="my-4 space-y-2">
      <legend className="mb-1 text-sm font-semibold">I checked these records</legend>
      {documents.map(([k, label]) => <label className="flex items-center gap-2 text-sm" key={k}>
        <input type="checkbox" checked={checks[k]} onChange={(e) => setChecks({ ...checks, [k]: e.target.checked })} />{label}
      </label>)}
      <Field label="Private note to teacher leaders" help="Required for changes. Leave out names, pay details and account numbers.">
        <textarea className={input} value={note} maxLength={1000} rows={3} onChange={(e) => setNote(e.target.value)} />
      </Field>
    </fieldset>
    <Err msg={error} />
    {decision ? <Confirm busy={busy} cancel={() => setDecision(null)} label={decision === "review" ? "Confirm review" : "Confirm return"}
      text={`${month(r.period)}, version ${r.revision}. ${decision === "review" ? "A teacher leader will be able to attach this report to a meeting." : "Teacher leaders will see your note and can prepare a new version."} No email will be sent.`}
      submit={() => act(() => request(`${boardPath(desk.boardId)}/review`, { id: r.id, decision, checks, note: note.trim(), confirmed: true }))} /> :
      <div className="flex flex-wrap gap-3">
        <button className={btn} disabled={!documents.every(([k]) => checks[k])} onClick={() => setDecision("review")}>Mark reviewed</button>
        <button className={btn2} disabled={!note.trim()} onClick={() => setDecision("return")}>Request changes</button>
      </div>}
  </Card>;
}

function Attach({ desk, revision: r, saved, meeting }: Action & { meeting: string | null }) {
  const [id, setId] = useState(meeting);
  const [confirm, setConfirm] = useState(false);
  const { act, error, busy } = useAct(() => saved(r.id, "The report is now in the meeting packet. No emails were sent."));
  const selected = desk.meetings.find((m) => m.id === id);
  return <Card title="Add to a meeting packet">
    {!desk.meetings.length ? <Link href={`/board/${desk.boardId}?tab=meetings`} className={link}>Schedule a meeting first</Link> :
      <div className="space-y-3">
        <Field label="Meeting">
          <Select blank="Choose a meeting" value={selected?.id} onChange={setId} disabled={confirm}
            options={desk.meetings.map((m) => [m.id, `${fmtDate(m.meetsOn)} · ${m.title}`] as const)} />
        </Field>
        <Err msg={error} />
        {confirm && selected ? <Confirm busy={busy} cancel={() => setConfirm(false)} label="Confirm attachment"
          text={`Board members will see the report above for ${month(r.period)}, version ${r.revision}, in the packet for ${selected.title} on ${fmtDate(selected.meetsOn)}. The report stays fixed. Review notes and checks stay private. No email will be sent.`}
          submit={() => act(() => request(`${root}/schools/${encodeURIComponent(desk.schoolKey)}/attach`, { id: r.id, meetingId: selected.id, confirmed: true }))} /> :
          <button className={btn} disabled={!selected} onClick={() => setConfirm(true)}>Review attachment</button>}
      </div>}
  </Card>;
}

function Confirm({ busy, label, text, cancel, submit }: { busy: boolean; label: string; text: string; cancel: () => void; submit: () => void }) {
  return <div className="mt-3 space-y-3">
    <Note>{text}</Note>
    <div className="flex flex-wrap gap-3">
      <button className={btn} disabled={busy} onClick={submit}>{busy ? "Saving…" : label}</button>
      <button className={btn2} disabled={busy} onClick={cancel}>Cancel</button>
    </div>
  </div>;
}

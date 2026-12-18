// One meeting: when and where, invitations, who plans to come and who came, the agenda with motions
// and votes, the packet, notes or a transcript, the minutes, and what came out of it.
import { useEffect, useState } from "react";
import { Link, useRoute } from "wouter";
import { Card, Grid, Note, Stat } from "@/facilities/ui";
import { api, type AgendaItem, type MeetingView } from "./api";
import { ActionList } from "./board";
import { FinancialDeskLink, MeetingFinancialUpdates } from "./FinancialDesk";
import { VoteBox } from "./votes";
import {
  ATTEND_LABEL, Badge, btn, btn2, Checks, Err, Field, fmtDate, fmtTime, GuidanceCtx, input, link, muted, Num, OFFICER_LABEL, pageBody, pageTitle, RSVP_LABEL,
  SECTION_LABEL, Select, shell, Source, Text, TopBar, useAct, useLoad, useMovedBoard,
} from "./shared";

const SECTIONS = Object.entries(SECTION_LABEL) as [string, string][];
const OUTCOMES = [["approved", "Approved"], ["not_approved", "Not approved"], ["tabled", "Tabled"], ["discussed", "Discussed only"]] as const;

export function MeetingPage() {
  const [, params] = useRoute("/board/:id/meetings/:mid");
  const id = params?.id ?? "";
  const mid = params?.mid ?? "";
  return <MeetingById key={`${id}/${mid}`} id={id} mid={mid} />;
}

function MeetingById({ id, mid }: { id: string; mid: string }) {
  const { data: g } = useLoad(() => api.guidance(), []);
  const v = useLoad(() => api.meeting(id, mid), [id, mid]);
  useMovedBoard(id, v.error);
  const d = v.data;
  if (v.error && !d) return <div className={shell}><TopBar /><main className="mx-auto max-w-3xl px-4 py-10"><Err msg={v.error} /><p className="mt-4"><Link href={`/board/${id}`} className={link}>Back to the board</Link></p></main></div>;
  if (!d) return <div className={shell}><TopBar /><main className={`mx-auto max-w-3xl px-4 py-10 ${muted}`}>Loading…</main></div>;
  const canEdit = d.board.role === "manage" || d.board.role === "edit";
  return (
    <GuidanceCtx.Provider value={g}>
      <div className={shell}>
        <TopBar />
        <main className={`max-w-5xl space-y-5 ${pageBody}`}>
          <div>
            <Link href={`/board/${id}?tab=meetings`} className="text-xs text-[#6B6B6B] hover:underline">← Meetings</Link>
            <h1 className={`mt-1 ${pageTitle}`}>{d.meeting.title}</h1>
            <p className={muted}>
              {fmtDate(d.meeting.meetsOn, { weekday: "long", month: "long", day: "numeric", year: "numeric" })}{d.meeting.startTime ? `, ${fmtTime(d.meeting.startTime)}` : ""}
              {d.meeting.location ? ` · ${d.meeting.location}` : ""}
              {" "}{d.meeting.status === "cancelled" ? <Badge tone="bad">Cancelled</Badge> : d.meeting.status === "held" ? <Badge tone="good">Held</Badge> : d.meeting.confirmed ? <Badge tone="good">Confirmed</Badge> : <Badge tone="warn">Not confirmed</Badge>}
            </p>
            {d.videoLink && d.meeting.status === "planned" ? <p className="mt-1 text-sm"><a className={link} href={d.videoLink} target="_blank" rel="noreferrer">Join the video call</a></p> : null}
          </div>
          {d.meeting.archivedAt ? (
            <Note tone="warn">This meeting is archived: it isn't in the meeting lists, checks or attendance.{canEdit ? <> <button className={link} onClick={() => void api.archiveMeeting(id, d.meeting.id, false).then(() => v.reload())}>Bring it back</button></> : null}</Note>
          ) : null}
          <Card title="What needs attention"><Checks checks={d.checks} empty="Nothing for this meeting right now." /></Card>
          <Details d={d} reload={v.reload} canEdit={canEdit} />
          <People d={d} reload={v.reload} canEdit={canEdit} />
          <Agenda d={d} reload={v.reload} canEdit={canEdit} />
          <Packet d={d} reload={v.reload} canEdit={canEdit} />
          <Minutes d={d} reload={v.reload} canEdit={canEdit} />
          <Resolutions d={d} reload={v.reload} canEdit={canEdit} />
          <FollowUps d={d} reload={v.reload} canEdit={canEdit} />
        </main>
      </div>
    </GuidanceCtx.Provider>
  );
}

interface P { d: MeetingView; reload: () => void; canEdit: boolean }

// ---------- when, where, invitations ----------
function Details({ d, reload, canEdit }: P) {
  const { act, error, clear, busy } = useAct(reload);
  const m = d.meeting;
  const id = d.board.id;
  const save = (body: Record<string, unknown>) => act(() => api.updateMeeting(id, m.id, body));
  const planned = m.status === "planned";
  const sent = m.invitesSentAt ? `Invitations last sent ${fmtDate(m.invitesSentAt.slice(0, 10), { month: "short", day: "numeric" })}.` : "No invitations sent yet.";
  return (
    <Card title="When and where" intro={d.board.autoInvites ? "Once the meeting is confirmed, every member gets a calendar invitation with the video link. Changes to the time, place or link send an update, and cancelling sends a cancellation." : "Automatic invitations are off for this board (Settings)."}>
      <Err msg={error} onClose={clear} />
      <div className="grid gap-4 sm:grid-cols-3">
        <Field label="Title"><Text value={m.title} disabled={!canEdit} onSave={(t) => save({ title: t })} /></Field>
        <Field label="Date"><Text type="date" value={m.meetsOn} disabled={!canEdit} onSave={(t) => save({ meetsOn: t })} /></Field>
        <Field label="Start time" help={`Time zone: ${d.board.timeZone}`}><Text type="time" value={m.startTime} disabled={!canEdit} onSave={(t) => save({ startTime: t })} /></Field>
        <Field label="Length (minutes)"><Num value={m.durationMinutes} min={15} max={600} disabled={!canEdit} onSave={(n) => save({ durationMinutes: n })} /></Field>
        <Field label="Place"><Text value={m.location} disabled={!canEdit} placeholder="The school, or Online" onSave={(t) => save({ location: t })} /></Field>
        <Field label="Video link" help={d.board.videoLink ? "Leave empty to use the board's standing link." : "Set a standing link for the board in Settings, or one here."}>
          <Text value={m.videoLink} disabled={!canEdit} placeholder={d.board.videoLink ?? "https://…"} onSave={(t) => save({ videoLink: t || null })} />
        </Field>
        <Field label="Kind"><Select value={m.kind as "regular" | "special" | "annual"} disabled={!canEdit} options={[["regular", "Regular"], ["special", "Special"], ["annual", "Annual"]]} onChange={(k) => k && save({ kind: k })} /></Field>
        <Field label="Topic" help="For a special meeting, say what it is for."><Text value={m.topic} disabled={!canEdit} onSave={(t) => save({ topic: t })} /></Field>
        <Field label="Status"><Select value={m.status} disabled={!canEdit} options={[["planned", "Planned"], ["held", "Held"], ["cancelled", "Cancelled"]]} onChange={(s) => {
          if (s === "cancelled" && m.invitesSentAt && !confirm("Cancel this meeting? Everyone invited gets a cancellation.")) return;
          if (s) void save({ status: s });
        }} /></Field>
      </div>
      {canEdit && planned ? (
        <div className="mt-4 flex flex-wrap items-center gap-3">
          {!m.confirmed ? (
            <button className={btn} disabled={busy || !m.startTime} onClick={() => save({ confirmed: true })}>{d.board.autoInvites ? "Confirm and send invitations" : "Confirm"}</button>
          ) : (
            <>
              {d.board.autoInvites ? <button className={btn2} disabled={busy} onClick={() => act(() => api.resendInvites(id, m.id))}>Send invitations again</button> : null}
              <button className={btn2} disabled={busy} onClick={() => { if (!m.invitesSentAt || confirm("Mark as not confirmed? Calendars get a cancellation until you confirm again.")) void save({ confirmed: false }); }}>Mark not confirmed</button>
            </>
          )}
          <span className="text-xs text-[#6B6B6B]">{!m.startTime && !m.confirmed ? "Set a start time to confirm. " : ""}{sent}</span>
          {!m.invitesSentAt ? <button className="ml-auto text-xs text-[#8a2a1f] hover:underline" onClick={() => { if (confirm("Delete this meeting?")) void act(() => api.deleteMeeting(id, m.id), () => { window.location.href = `/board/${id}?tab=meetings`; }); }}>Delete meeting</button> : null}
        </div>
      ) : null}
    </Card>
  );
}

// ---------- who plans to come, and who came ----------
function People({ d, reload, canEdit }: P) {
  const { act, error, clear } = useAct(reload);
  const m = d.meeting;
  const id = d.board.id;
  const mine = d.myMemberId ? m.rsvp[d.myMemberId] : undefined;
  const [note, setNote] = useState(mine?.note ?? "");
  const held = m.status === "held" || m.meetsOn <= new Date().toLocaleDateString("en-CA");
  const counts = { yes: 0, no: 0, maybe: 0, none: 0 };
  for (const x of d.members) { const a = m.rsvp[x.id]?.answer; counts[a ?? "none"] += 1; }
  const present = d.members.filter((x) => x.voting && (m.attendance[x.id] === "present" || m.attendance[x.id] === "remote")).length;
  const setAttend = (memberId: string, v: string | null) => {
    const next = { ...m.attendance } as Record<string, string>;
    if (v) next[memberId] = v; else delete next[memberId];
    void act(() => api.updateMeeting(id, m.id, { attendance: next }));
  };
  return (
    <Card title="Who's coming" intro="Each member says whether they plan to come. After the meeting, the secretary records who was there; that record shows on the meetings list, the people list and each member's page.">
      <Err msg={error} onClose={clear} />
      <Grid cols={4}>
        <Stat label="Coming" value={counts.yes} help="Members who said they are coming" />
        <Stat label="Can't come" value={counts.no} />
        <Stat label="No answer" value={counts.none + counts.maybe} help="Including maybes" />
        <Stat label={held ? "Voting present" : "Quorum"} value={held ? `${present} of ${d.quorum}` : d.quorum} help={held ? "Voting members present or remote, against quorum" : d.expected.quorumExpected ? "Enough voting members say they are coming" : "Not enough voting members have said yes yet"} />
      </Grid>
      {!held && !d.expected.quorumExpected && m.status === "planned" ? <p className="mt-2 text-sm text-[#7a5a00]">{d.expected.votingYes} voting members have said yes; quorum is {d.quorum}.</p> : null}
      {d.myMemberId && m.status === "planned" ? (
        <div className="mt-4 rounded-lg border border-[#EAEAEA] bg-[#F7F7F7] p-3">
          <div className="mb-2 text-sm font-semibold">Will you be there?</div>
          <div className="flex flex-wrap items-center gap-2">
            {(["yes", "maybe", "no"] as const).map((a) => <button key={a} className={`rounded-md border px-3 py-1 text-sm ${mine?.answer === a ? "border-[#007E77] bg-[#007E77] text-white" : "border-[#EAEAEA] bg-white"}`} onClick={() => act(() => api.rsvp(id, m.id, a, note))}>{RSVP_LABEL[a]}</button>)}
            <input className={`${input} min-w-[12rem] flex-1`} placeholder="A note, if you like (joining late, remote…)" value={note} onChange={(e) => setNote(e.target.value)} onBlur={() => { if (mine && note !== mine.note) void act(() => api.rsvp(id, m.id, mine.answer, note)); }} />
          </div>
        </div>
      ) : null}
      <table className="mt-4 w-full text-sm">
        <thead><tr className="border-b border-[#EAEAEA] text-left text-xs uppercase tracking-wide text-[#6B6B6B]"><th className="py-2">Member</th><th>Plans</th><th>Was there</th></tr></thead>
        <tbody className="divide-y divide-[#F0F0F0]">
          {d.members.map((x) => {
            const r = m.rsvp[x.id];
            const at = m.attendance[x.id];
            const flag = at === "absent" && r?.answer === "yes";
            return (
              <tr key={x.id}>
                <td className="py-2"><Link href={`/board/${id}/people/${x.id}`} className={link}>{x.name || x.email}</Link>{x.officer ? <span className="ml-1 text-xs text-[#6B6B6B]">{OFFICER_LABEL[x.officer]}</span> : null}{!x.voting ? <span className="ml-1 text-xs text-[#6B6B6B]">(not voting)</span> : null}</td>
                <td>{r ? <span>{RSVP_LABEL[r.answer]}{r.note ? <span className="text-xs text-[#6B6B6B]"> · {r.note}</span> : null}</span> : <span className="text-[#6B6B6B]">–</span>}</td>
                <td className="w-44">
                  {canEdit ? (
                    <select className="rounded-md border border-[#EAEAEA] bg-white px-2 py-1 text-xs" value={at ?? ""} onChange={(e) => setAttend(x.id, e.target.value || null)}>
                      <option value="">Not recorded</option>{Object.entries(ATTEND_LABEL).map(([k, l]) => <option key={k} value={k}>{l}</option>)}
                    </select>
                  ) : at ? ATTEND_LABEL[at] : <span className="text-[#6B6B6B]">–</span>}
                  {flag ? <span className="ml-1 text-xs text-[#7a5a00]" title="Said yes, then was absent">!</span> : null}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
      {canEdit ? <div className="mt-3"><Field label="Guests"><Text value={m.guests} onSave={(t) => act(() => api.updateMeeting(id, m.id, { guests: t }))} placeholder="Others who attended (staff, advisors, public)" /></Field></div> : m.guests ? <p className="mt-3 text-sm">Guests: {m.guests}</p> : null}
    </Card>
  );
}

// ---------- agenda ----------
function Agenda({ d, reload, canEdit }: P) {
  const { act, error, clear } = useAct(reload);
  const id = d.board.id;
  const m = d.meeting;
  const [title, setTitle] = useState("");
  const [section, setSection] = useState("discussion");
  const [open, setOpen] = useState<string | null>(null);
  // Drag an item by its handle to reorder; the new order shows at once and is then saved.
  const [order, setOrder] = useState<string[] | null>(null);
  const [dragging, setDragging] = useState<string | null>(null);
  const byId = new Map(d.agenda.map((x) => [x.id, x]));
  const items = order ? order.map((k) => byId.get(k)).filter((x): x is AgendaItem => !!x) : d.agenda;
  useEffect(() => { setOrder(null); }, [d.agenda]);
  const dragOver = (overId: string) => {
    if (!dragging || dragging === overId) return;
    const ids = items.map((x) => x.id).filter((k) => k !== dragging);
    ids.splice(ids.indexOf(overId) + (items.findIndex((x) => x.id === dragging) < items.findIndex((x) => x.id === overId) ? 1 : 0), 0, dragging);
    setOrder(ids);
  };
  const drop = () => {
    const ids = items.map((x) => x.id);
    setDragging(null);
    if (ids.join() !== d.agenda.map((x) => x.id).join()) void act(() => api.reorderAgenda(id, m.id, ids));
  };
  const names = Object.fromEntries(d.members.map((x) => [x.id, x.name || x.email]));
  const votingOpen = m.minutesStatus !== "approved" && m.status !== "cancelled";
  return (
    <Card title="Agenda" intro={`${d.totalMinutes} minutes planned${m.durationMinutes ? ` of ${m.durationMinutes}` : ""}. Decisions say who is closest to the work, the motion, and afterwards what happened and the vote.`}>
      <Err msg={error} onClose={clear} />
      <ol className="divide-y divide-[#F0F0F0]">
        {items.map((x) => (
          <li key={x.id} className={`py-2 ${dragging === x.id ? "opacity-50" : ""}`} onDragOver={(e) => { if (dragging) { e.preventDefault(); dragOver(x.id); } }} onDrop={(e) => { e.preventDefault(); drop(); }}>
            <div className="flex items-center gap-2">
              {canEdit ? <span draggable onDragStart={(e) => { e.dataTransfer.effectAllowed = "move"; e.dataTransfer.setData("text/plain", x.id); setDragging(x.id); }} onDragEnd={() => { if (dragging) drop(); }}
                className="cursor-grab select-none px-1 text-lg leading-none text-[#B2B2B2] active:cursor-grabbing" title="Drag to reorder" aria-label="Drag to reorder">⠿</span> : null}
              <button className="min-w-0 flex-1 text-left" onClick={() => setOpen(open === x.id ? null : x.id)}>
                <span className="text-xs uppercase tracking-wide text-[#6B6B6B]">{SECTION_LABEL[x.section]}</span>{" "}
                <strong>{x.title}</strong>
                {x.minutes ? <span className="ml-2 text-xs text-[#6B6B6B]">{x.minutes} min</span> : null}
                {x.presenter ? <span className="ml-2 text-xs text-[#6B6B6B]">· {x.presenter}</span> : null}
                {x.outcome ? <span className="ml-2"><Badge tone={x.outcome === "approved" ? "good" : x.outcome === "not_approved" ? "bad" : "plain"}>{OUTCOMES.find(([k]) => k === x.outcome)?.[1]}</Badge></span> : x.section === "decision" && x.motion ? <span className="ml-2"><Badge tone="warn">Motion</Badge></span> : null}
              </button>
              <Source k={x.source} />
            </div>
            {(x.section === "decision" || x.section === "consent") && (votingOpen || d.votes[x.id]?.length) ? (
              <div className="mt-2 pl-7"><VoteBox votes={d.votes[x.id] ?? []} names={names} myId={d.myVotingMemberId} open={votingOpen} onVote={(v) => act(() => api.vote(id, "agenda", x.id, v))} /></div>
            ) : null}
            {open === x.id ? <AgendaEditor item={x} d={d} canEdit={canEdit} act={act} onDelete={() => setOpen(null)} /> : null}
          </li>
        ))}
      </ol>
      {canEdit ? (
        <form className="mt-3 flex flex-col gap-2 sm:flex-row" onSubmit={(e) => { e.preventDefault(); void act(() => api.saveAgenda(id, m.id, { title, section }), () => setTitle("")); }}>
          <select className={`${input} sm:w-44`} value={section} onChange={(e) => setSection(e.target.value)}>{SECTIONS.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select>
          <input className={`${input} flex-1`} placeholder="Add an item" value={title} onChange={(e) => setTitle(e.target.value)} />
          <button className={btn2} disabled={!title.trim()}>Add</button>
        </form>
      ) : null}
    </Card>
  );
}

function AgendaEditor({ item: x, d, canEdit, act, onDelete }: { item: AgendaItem; d: MeetingView; canEdit: boolean; act: (fn: () => Promise<unknown>, after?: () => void) => Promise<void>; onDelete: () => void }) {
  const id = d.board.id;
  const mid = d.meeting.id;
  const save = (body: Record<string, unknown>) => act(() => api.saveAgenda(id, mid, { id: x.id, ...body }));
  const decision = x.section === "decision" || x.section === "consent" || !!x.motion;
  return (
    <div className="mt-2 grid gap-3 rounded-lg bg-[#F7F7F7] p-3 sm:grid-cols-2">
      <Field label="Title"><Text value={x.title} disabled={!canEdit} onSave={(t) => save({ title: t })} /></Field>
      <div className="grid grid-cols-[1fr_auto] gap-3">
        <Field label="Section"><Select value={x.section} disabled={!canEdit} options={SECTIONS} onChange={(s) => s && save({ section: s })} /></Field>
        <Field label="Minutes"><Num value={x.minutes} disabled={!canEdit} onSave={(n) => save({ minutes: n })} /></Field>
      </div>
      <Field label="Presenter"><Text value={x.presenter} disabled={!canEdit} onSave={(t) => save({ presenter: t })} /></Field>
      <Field label="Who is closest to this" help="Wildflower boards defer to the people closest to the work, usually the teacher leaders."><Text value={x.closest} disabled={!canEdit} onSave={(t) => save({ closest: t })} /></Field>
      <div className="sm:col-span-2"><Field label="Notes"><Text multiline value={x.notes} disabled={!canEdit} onSave={(t) => save({ notes: t })} /></Field></div>
      <div className="sm:col-span-2"><Field label="Motion" help="The exact words the board votes on, if any."><Text multiline rows={2} value={x.motion} disabled={!canEdit} placeholder="Move to approve…" onSave={(t) => save({ motion: t })} /></Field></div>
      {decision ? (
        <>
          <Field label="What happened"><Select value={x.outcome as (typeof OUTCOMES)[number][0] | null} blank="Not yet" disabled={!canEdit} options={OUTCOMES} onChange={(o) => save({ outcome: o ?? "" })} /></Field>
          <div className="grid grid-cols-2 gap-3">
            <Field label="Moved by"><Text value={x.movedBy} disabled={!canEdit} onSave={(t) => save({ movedBy: t })} /></Field>
            <Field label="Seconded by"><Text value={x.secondedBy} disabled={!canEdit} onSave={(t) => save({ secondedBy: t })} /></Field>
          </div>
          <div className="flex gap-3">
            <Field label="Yes"><Num value={x.votesYes} max={50} disabled={!canEdit} onSave={(n) => save({ votesYes: n })} /></Field>
            <Field label="No"><Num value={x.votesNo} max={50} disabled={!canEdit} onSave={(n) => save({ votesNo: n })} /></Field>
            <Field label="Abstain"><Num value={x.votesAbstain} max={50} disabled={!canEdit} onSave={(n) => save({ votesAbstain: n })} /></Field>
          </div>
          <Field label="Recused" help="Anyone with a conflict of interest who stepped out."><Text value={x.recused} disabled={!canEdit} onSave={(t) => save({ recused: t })} /></Field>
        </>
      ) : null}
      {canEdit ? <div className="sm:col-span-2"><button className="text-xs text-[#8a2a1f] hover:underline" onClick={() => { if (confirm("Remove this agenda item?")) void act(() => api.deleteAgenda(id, mid, x.id), onDelete); }}>Remove item</button></div> : null}
    </div>
  );
}

// ---------- packet and the year's items for this meeting ----------
function Packet({ d, reload, canEdit }: P) {
  const { act, error, clear } = useAct(reload);
  const id = d.board.id;
  const m = d.meeting;
  const [t, setT] = useState(""); const [u, setU] = useState("");
  const save = (body: Record<string, unknown>) => act(() => api.updateMeeting(id, m.id, body));
  return (
    <Card title="Notice and packet" intro={`Notice goes out at least ${d.board.noticeDays} days ahead, and the packet about a week ahead, so members can read before they come.`}>
      <Err msg={error} onClose={clear} />
      <div className="grid gap-4 sm:grid-cols-3">
        <Field label="Notice sent"><Text type="date" value={m.noticeSentOn} disabled={!canEdit} onSave={(v) => save({ noticeSentOn: v || null })} /></Field>
        <Field label="Packet sent"><Text type="date" value={m.packetSentOn} disabled={!canEdit} onSave={(v) => save({ packetSentOn: v || null })} /></Field>
        <Field label="Books reconciled through" help="The treasurer's check that the bank and the books agree."><Text type="date" value={m.booksReconciledThrough} disabled={!canEdit} onSave={(v) => save({ booksReconciledThrough: v || null })} /></Field>
      </div>
      <MeetingFinancialUpdates boardId={id} meetingId={m.id} />
      {m.status === "planned" && !m.archivedAt ? <FinancialDeskLink boardId={id} meetingId={m.id} /> : null}
      <div className="mt-4">
        <div className="mb-1 text-xs font-semibold uppercase tracking-wide text-[#6B6B6B]">Linked documents</div>
        {!m.packetLinks.length ? <p className={muted}>No documents linked yet.</p> : (
          <ul className="space-y-1 text-sm">
            {m.packetLinks.map((l, i) => (
              <li key={i} className="flex items-center gap-2"><a className={link} href={l.url} target="_blank" rel="noreferrer">{l.title}</a>{canEdit ? <button className="text-xs text-[#8a2a1f]" onClick={() => save({ packetLinks: m.packetLinks.filter((_, j) => j !== i) })}>Remove</button> : null}</li>
            ))}
          </ul>
        )}
        {canEdit ? (
          <form className="mt-2 flex flex-col gap-2 sm:flex-row" onSubmit={(e) => { e.preventDefault(); void act(() => api.updateMeeting(id, m.id, { packetLinks: [...m.packetLinks, { title: t || u, url: u }] }), () => { setT(""); setU(""); }); }}>
            <input className={`${input} sm:w-56`} placeholder="Document title" value={t} onChange={(e) => setT(e.target.value)} />
            <input className={`${input} flex-1`} placeholder="https://docs.google.com/…" value={u} onChange={(e) => setU(e.target.value)} />
            <button className={btn2} disabled={!/^https:\/\//.test(u)}>Add link</button>
          </form>
        ) : null}
      </div>
      {d.calendar.length ? (
        <div className="mt-4">
          <div className="mb-1 text-xs font-semibold uppercase tracking-wide text-[#6B6B6B]">From the board's year, for this meeting</div>
          <ul className="divide-y divide-[#F0F0F0]">
            {d.calendar.map((c) => (
              <li key={c.id} className="flex items-start justify-between gap-3 py-1.5 text-sm">
                <span className={c.status !== "open" ? "text-[#6B6B6B] line-through" : ""}><strong>{c.title}</strong>{c.detail ? <span className="text-xs text-[#6B6B6B]"> · {c.detail}</span> : null} <Source k={c.source} /></span>
                {canEdit ? (
                  <select className="rounded-md border border-[#EAEAEA] bg-white px-2 py-1 text-xs" value={c.status} onChange={(e) => act(() => api.updateCalendar(id, c.id, { status: e.target.value }))}>
                    <option value="open">Open</option><option value="done">Done</option><option value="skipped">Skipped</option>
                  </select>
                ) : <Badge tone={c.status === "done" ? "good" : "plain"}>{c.status}</Badge>}
              </li>
            ))}
          </ul>
        </div>
      ) : null}
    </Card>
  );
}

// ---------- notes, transcript and minutes ----------
function Minutes({ d, reload, canEdit }: P) {
  const { act, error, clear, busy } = useAct(reload);
  const id = d.board.id;
  const m = d.meeting;
  const canManage = d.board.role === "manage";
  const approved = m.minutesStatus === "approved";
  const save = (body: Record<string, unknown>) => act(() => api.updateMeeting(id, m.id, body));
  return (
    <Card title="Minutes" intro="Paste the secretary's notes or the video call's transcript, then ask Claude (with the MyWildflower connector) to turn them into minutes for this meeting, or start from the agenda here. The board approves minutes at its next meeting, and approved minutes are locked."
      right={approved ? <Badge tone="good">Approved {fmtDate(m.minutesApprovedOn)}</Badge> : m.minutesStatus === "draft" ? <Badge tone="warn">Draft</Badge> : null}>
      <Err msg={error} onClose={clear} />
      {d.previous ? <p className="mb-3 text-sm">Previous meeting: <Link className={link} href={`/board/${id}/meetings/${d.previous.id}`}>{d.previous.title}, {fmtDate(d.previous.meetsOn)}</Link> (minutes {d.previous.minutesStatus === "approved" ? "approved" : d.previous.minutesStatus === "draft" ? "drafted, to approve at this meeting" : "not written yet"})</p> : null}
      {!approved ? (
        <details className="mb-4" open={!!m.rawNotes && !m.minutes}>
          <summary className="cursor-pointer text-sm font-semibold text-[#007E77]">Notes or transcript {m.rawNotes ? `(${Math.round(m.rawNotes.length / 1000)}k characters)` : ""}</summary>
          <div className="mt-2"><Text multiline rows={8} value={m.rawNotes} disabled={!canEdit} placeholder="Paste the secretary's notes or the transcript here." onSave={(t) => save({ rawNotes: t })} /></div>
          <p className="mt-1 text-xs text-[#6B6B6B]">Kept with the meeting for drafting. Only the approved minutes are the board's record.</p>
        </details>
      ) : null}
      <Text multiline rows={approved ? 14 : 12} value={m.minutes} disabled={!canEdit || approved} placeholder="No minutes yet." onSave={(t) => save({ minutes: t, ...(m.minutesStatus === "none" && t ? { minutesStatus: "draft" } : {}) })} />
      {canEdit ? (
        <div className="mt-3 flex flex-wrap items-center gap-3">
          {!approved ? <button className={btn2} disabled={busy} onClick={() => act(async () => {
            if (m.minutes && !confirm("Replace the current text with a fresh draft from the agenda?")) return;
            const r = await api.minutesDraft(id, m.id);
            await api.updateMeeting(id, m.id, { minutes: r.text, minutesStatus: "draft" });
          })}>Start from the agenda</button> : null}
          {!approved && m.minutes ? <button className={btn} disabled={busy} onClick={() => { if (confirm("Record that the board voted to approve these minutes? They are then locked.")) void save({ minutesStatus: "approved" }); }}>Board approved these minutes</button> : null}
          {approved && canManage ? <button className="text-xs text-[#8a2a1f] hover:underline" onClick={() => { if (confirm("Reopen approved minutes? Only do this if the board voted to amend them.")) void save({ minutesStatus: "draft" }); }}>Reopen (board voted to amend)</button> : null}
        </div>
      ) : null}
    </Card>
  );
}

// ---------- resolutions ----------
function Resolutions({ d, reload, canEdit }: P) {
  const id = d.board.id;
  const m = d.meeting;
  const { act, error, clear } = useAct(reload);
  // Drafts written on the Resolutions page that aren't on this meeting yet.
  const all = useLoad(() => (canEdit ? api.resolutions(id) : Promise.resolve([])), [id, canEdit, d.resolutions.length]);
  const drafts = (all.data ?? []).filter((r) => r.status === "draft" && r.meetingId !== m.id);
  const [pick, setPick] = useState("");
  const open = m.status === "planned" && m.minutesStatus !== "approved" && !m.archivedAt;
  return (
    <Card title="Resolutions" intro="Resolutions on this meeting's agenda, for the board to vote on. Draft new ones from a Wildflower template on the Resolutions page.">
      <Err msg={error} onClose={clear} />
      {d.resolutions.length ? (
        <ul className="mb-3 divide-y divide-[#F0F0F0]">
          {d.resolutions.map((r) => (
            <li key={r.id} className="flex items-center justify-between gap-3 py-2 text-sm">
              <span>{r.number ? <span className="mr-2 text-xs text-[#6B6B6B]">{r.number}</span> : null}<Link className={link} href={`/board/${id}?tab=resolutions`}><strong>{r.title}</strong></Link></span>
              <span className="flex items-center gap-3">
                <Badge tone={r.status === "adopted" ? "good" : r.status === "failed" || r.status === "rescinded" ? "bad" : "warn"}>{r.status}</Badge>
                {canEdit && open && r.status === "draft" ? <button className="text-xs text-[#6B6B6B] hover:text-[#8a2a1f] hover:underline" onClick={() => act(() => api.updateResolution(id, r.id, { meetingId: null }))}>Take off the agenda</button> : null}
              </span>
            </li>
          ))}
        </ul>
      ) : <p className={`mb-3 ${muted}`}>No resolutions on this meeting.</p>}
      {canEdit && open ? (
        drafts.length ? (
          <form className="flex flex-col gap-2 sm:flex-row" onSubmit={(e) => { e.preventDefault(); if (pick) void act(() => api.updateResolution(id, pick, { meetingId: m.id }), () => { setPick(""); all.reload(); }); }}>
            <select className={`${input} flex-1`} value={pick} onChange={(e) => setPick(e.target.value)}>
              <option value="">Add a drafted resolution to this agenda…</option>
              {drafts.map((r) => <option key={r.id} value={r.id}>{r.title}{r.meetingId ? " (now on another meeting)" : ""}</option>)}
            </select>
            <button className={btn2} disabled={!pick}>Add to the agenda</button>
          </form>
        ) : <p className={muted}>No other draft resolutions. <Link className={link} href={`/board/${id}?tab=resolutions`}>Draft one on the Resolutions page.</Link></p>
      ) : null}
    </Card>
  );
}

// ---------- follow-ups ----------
function FollowUps({ d, reload, canEdit }: P) {
  return (
    <Card title="Follow-ups" intro="Who does what after this meeting.">
      <ActionList boardId={d.board.id} actions={d.actions} canEdit={canEdit} onChange={reload} meetingId={d.meeting.id} />
    </Card>
  );
}

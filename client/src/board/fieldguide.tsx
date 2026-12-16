// Field Guide on the board pages: choosing the school when starting or linking a board, and the link's status.
import { useEffect, useState } from "react";
import { Card } from "@/facilities/ui";
import { api, type BoardHome, type FgPreview, type FgSchool } from "./api";
import { btn2, Err, fmtDate, input, muted } from "./shared";

const OPEN = new Set(["open"]);

/** Search Field Guide for the school. Calls onPick with the school, or null to clear. */
export function SchoolPicker({ value, onPick }: { value: FgSchool | null; onPick: (s: FgSchool | null) => void }) {
  const [text, setText] = useState("");
  const [found, setFound] = useState<FgSchool[] | null>(null);
  const [configured, setConfigured] = useState(true);
  const [err, setErr] = useState<string | null>(null);
  useEffect(() => {
    if (value || text.trim().length < 2) { setFound(null); return; }
    const t = setTimeout(() => {
      api.fgSchools(text.trim()).then((r) => { setConfigured(r.configured); setFound(r.schools); setErr(null); }).catch((e) => setErr(e.message));
    }, 250);
    return () => clearTimeout(t);
  }, [text, value]);
  if (!configured) return null;
  if (value) {
    return (
      <div className="flex items-center gap-3 rounded-md border border-[#EAEAEA] bg-white px-3 py-2 text-sm">
        <span className="min-w-0 flex-1"><strong>{value.name}</strong>{value.state ? `, ${value.state}` : ""} <span className={muted}>in Field Guide</span></span>
        <button className={btn2} onClick={() => { onPick(null); setText(""); }}>Change</button>
      </div>
    );
  }
  return (
    <div className="relative">
      <input className={input} placeholder="Find your school in Field Guide" value={text} onChange={(e) => setText(e.target.value)} />
      <Err msg={err} />
      {found ? (
        <ul className="absolute z-10 mt-1 max-h-64 w-full overflow-auto rounded-md border border-[#EAEAEA] bg-white shadow">
          {!found.length ? <li className={`px-3 py-2 ${muted}`}>No school in Field Guide by that name.</li> : null}
          {found.map((s) => (
            <li key={s.id}><button className="block w-full px-3 py-2 text-left text-sm hover:bg-[#F7F7F7]" onClick={() => onPick(s)}>
              <strong>{s.name}</strong>{s.state ? `, ${s.state}` : ""} <span className={muted}>{s.status ? (OPEN.has(s.status) ? "open" : s.status) : ""}</span>
            </button></li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}

/** What Field Guide will fill in, shown before the board is set up. */
export function SchoolPreview({ school }: { school: FgSchool }) {
  const [p, setP] = useState<FgPreview | null>(null);
  const [err, setErr] = useState<string | null>(null);
  useEffect(() => { setP(null); api.fgSchool(school.id).then(setP).catch((e) => setErr(e.message)); }, [school.id]);
  if (err) return <Err msg={err} />;
  if (!p) return <p className={muted}>Reading Field Guide…</p>;
  const people = [...p.teacherLeaders.map((t) => ({ ...t, what: "Teacher leader" })), ...p.board.filter((b) => !p.teacherLeaders.some((t) => t.personId === b.personId)).map((b) => ({ ...b, what: b.role || "Board member" }))];
  return (
    <div className="rounded-md bg-[#F7F7F7] p-3 text-sm">
      <p className="mb-2">From Field Guide: {p.settings.state ? `${p.settings.state}, ` : ""}{p.settings.stage === "open" ? "open" : "not open yet"}
        {p.settings.firstSchoolYear ? `, first year ${p.settings.firstSchoolYear}-${String((p.settings.firstSchoolYear + 1) % 100).padStart(2, "0")}` : ""}
        {p.settings.fiscalYearStartMonth ? `, fiscal year starts in ${new Date(2000, p.settings.fiscalYearStartMonth - 1, 1).toLocaleString("en-US", { month: "long" })}` : ""}.</p>
      {people.length ? (
        <>
          <p className="mb-1 font-semibold">These people will be added to this board. They're already in Field Guide, so nobody new is created there. They get access when they sign in, and nobody is emailed:</p>
          <ul className="list-disc pl-5">{people.map((x) => <li key={x.personId}>{x.name} <span className={muted}>{x.what}{x.email ? "" : ", no email in Field Guide, so not added"}</span></li>)}</ul>
        </>
      ) : <p className={muted}>Field Guide lists no teacher leaders or board members for this school yet.</p>}
    </div>
  );
}

/**
 * Settings: the board is its school's (it has the school's Field Guide id), so there is nothing to link. This shows
 * what is waiting to go to Field Guide, what Field Guide didn't take, and brings in people Field Guide lists.
 */
export function FieldGuideCard({ h, id, reload, canManage }: { h: BoardHome; id: string; reload: () => void; canManage: boolean }) {
  const f = h.fieldGuide;
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);
  if (!f.configured) return null;
  const run = async (fn: () => Promise<unknown>) => { setBusy(true); setErr(null); try { await fn(); reload(); } catch (e: any) { setErr(e.message); } finally { setBusy(false); } };
  const update = () => run(async () => {
    const r = await api.fgUpdate(id);
    setNote([r.added.length ? `Added ${r.added.join(", ")}.` : "No one new to add.", r.linked.length ? `Matched ${r.linked.join(", ")}.` : "",
      r.noEmail.length ? `Field Guide has no email for ${r.noEmail.join(", ")}, so they weren't added.` : ""].filter(Boolean).join(" "));
  });
  return (
    <Card title="Field Guide" intro="The board's people, officers and terms, approved minutes, adopted resolutions, bylaws and policies go to the school's record in Field Guide.">
      <Err msg={err} onClose={() => setErr(null)} />
      <div className="space-y-3 text-sm">
        <p className={muted}>{f.waiting ? `${f.waiting} change${f.waiting === 1 ? "" : "s"} waiting to be sent.` : `Everything has been sent${f.lastSentAt ? `, last on ${fmtDate(String(f.lastSentAt).slice(0, 10), { month: "short", day: "numeric" })}` : ""}.`}</p>
        {f.failed.length ? (
          <div className="rounded-md bg-[#fbeeee] p-3">
            <p className="mb-1 font-semibold">Field Guide didn't take these:</p>
            <ul className="list-disc pl-5">{f.failed.map((x) => <li key={x.id}>{x.label}: {x.error}</li>)}</ul>
            <button className={`${btn2} mt-2`} disabled={busy} onClick={() => run(() => api.fgRetry(id))}>Try again</button>
          </div>
        ) : null}
        {note ? <p className={muted}>{note}</p> : null}
        {canManage ? <button className={btn2} disabled={busy} onClick={update}>Add people Field Guide lists for the board</button> : null}
      </div>
    </Card>
  );
}

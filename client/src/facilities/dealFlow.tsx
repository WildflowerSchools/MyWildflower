// The deal filling itself in (see @shared/facilities/dealFlow): a listing fills a space, the landlord's letter fills
// Can we afford this space? and the tracker's Response column, an uploaded LOI is reviewed and fills What we asked,
// the signed lease fills Agreed, and agreed terms show on the lease checklist. Every AI value is filled only into an
// empty field, tagged "AI · please confirm" with its source (the #170 tag, ui.tsx AiTag).
import { useContext, useEffect, useMemo, useRef, useState } from "react";
import { propertyId as idAt } from "@shared/facilities/property";
import type { Computed } from "@shared/facilities/calc";
import type { Change } from "@shared/facilities/changes";
import { aiFill } from "@shared/facilities/aiMarks";
import * as D from "@shared/facilities/dealFlow";
import { CONTENT } from "@shared/facilities/content";
import type { FacilitiesState } from "@shared/facilities/model";
import { tab, type StepKey } from "@shared/facilities/steps";
import { api, ApiError, type Doc } from "./api";
import { confirmSupportShare, refreshLois, useDeal } from "./deal";
import { AiTag, Badge, Card, EditCtx, GrowingText, Note, ProjectCtx, TabLink, TextField, pct } from "./ui";

const C: any = CONTENT;
const btn = "rounded-md bg-[#007E77] px-4 py-2 text-sm font-semibold text-[#FFFFFF] hover:bg-[#005651] disabled:opacity-50";
const btn2 = "rounded-md border border-[#EAEAEA] bg-white px-3 py-1.5 text-sm font-semibold text-[#007E77] hover:bg-[#F7F7F7] disabled:opacity-50";
const box = "w-full rounded-md border border-[#EAEAEA] bg-white px-2.5 py-1.5 text-sm text-[#1A1A1A] focus:outline-none focus:ring-2 focus:ring-[#007E77]/40";
const th = "px-2 py-2 text-left text-xs font-semibold uppercase tracking-wide text-[#6B6B6B]";
const td = "px-2 py-1.5 align-top text-sm";
const fieldsIn = (changes: Change[]) => changes.filter((x) => !x.path.startsWith("ai.")).length;
type Msg = { tone: "good" | "bad" | "warn"; text: string } | null;

// ---------- a listing (link or pasted text) ----------

/**
 * "Fill in from the listing" for space i. On Search and screen it can also start a new space (`creating`).
 * The link is read by the server; when a site blocks that, the team is asked to paste the listing's text.
 */
export function ListingFill({ s, i, on, creating }: { s: FacilitiesState; i: number; on: "search" | "afford"; creating?: boolean }) {
  const P = useContext(ProjectCtx);
  const { set, canEdit } = useContext(EditCtx);
  const info = useDeal(P.id);
  const [open, setOpen] = useState(false);
  const [url, setUrl] = useState(s.spaces[i]?.link ?? "");
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<Msg>(null);
  const [paste, setPaste] = useState(false);
  const current = useRef({ s, i, canEdit });
  current.current = { s, i, canEdit };
  const mounted = useRef(false);
  useEffect(() => { mounted.current = true; return () => { mounted.current = false; }; }, []);
  if (!info?.features.ai || !canEdit || i < 0) return null;
  const read = async (mode: "url" | "text") => {
    setBusy(true); setMsg(null);
    try {
      const r = await api.readListing(P.id, mode === "text" ? { text } : { url });
      if (!mounted.current || !current.current.canEdit) return;
      const live = current.current.s;
      if (current.current.i !== i || idAt(live, i) !== idAt(s, i) || live.spaces[i].address !== s.spaces[i].address) {
        setMsg({ tone: "warn", text: "The property changed while we read the listing. Check the address and try again." });
        return;
      }
      let changes = aiFill(live, D.listingFills(r.read, i, { source: r.source, on }));
      if (creating && !s.spaces[i].address && !changes.some((x) => x.path === `spaces.${i}.address`)) {
        changes = [{ path: `spaces.${i}.address`, value: r.link ? `Listing at ${new URL(r.link).hostname.replace(/^www\./, "")}` : "Space from a listing" }, ...changes];
      }
      const n = fieldsIn(changes);
      changes = [...changes, ...D.listingLinkChange(live, i, r.link)];
      if (changes.length) set(changes);
      if (creating) { setText(""); setUrl(""); setOpen(false); }
      setMsg(n ? { tone: "good", text: `Filled ${n} empty ${n === 1 ? "field" : "fields"} from ${r.source}. Each is tagged "AI · please confirm": check it against the listing.${r.read.notes ? ` ${r.read.notes}` : ""}` }
        : { tone: "warn", text: `Nothing new to fill: the fields the listing gives already have values here. Type over any you want to change.${r.read.notes ? ` ${r.read.notes}` : ""}` });
    } catch (e: any) {
      if (e instanceof ApiError && e.body?.pasteText) setPaste(true);
      setMsg({ tone: "bad", text: e.message });
    } finally { setBusy(false); }
  };
  const label = creating ? "Or start from a listing" : "Fill in from the listing";
  return (
    <div className="mt-3">
      {!open ? <button className="text-sm font-semibold text-[#007E77] underline" onClick={() => setOpen(true)}>{label}</button> : (
        <div className="rounded-lg border border-[#EAEAEA] p-3">
          <p className="text-sm font-semibold">{label}</p>
          {creating && <p className="mt-1 text-sm">This saves a draft in your project only. Check the details before sharing it.</p>}
          <p className="mt-1 text-xs text-[#6B6B6B]">Paste the listing's link, or its text. The AI fills in only empty fields ({on === "afford" ? "rent, sq ft, lease type, NNN and CAM, landlord money for renovations and lease length" : "address, sq ft, lease type, asking rent, NNN and CAM, landlord money and lease length"}) and tags each one for you to check.</p>
          <div className="mt-2 flex flex-col gap-2 sm:flex-row">
            <input className={box} type="url" placeholder="https://… link to the listing" value={url} onChange={(e) => setUrl(e.target.value)} />
            <button className={btn} disabled={busy || !/^https?:\/\//i.test(url.trim())} onClick={() => read("url")}>{busy ? "Reading…" : "Read the link"}</button>
          </div>
          {paste ? <p className="mt-2 text-xs font-semibold text-[#7a5a00]">Open the listing in your browser, select its text (Ctrl+A or Cmd+A), copy it and paste it below.</p> : null}
          <div className="mt-2"><GrowingText className={box} minRows={paste ? 4 : 2} value={text} placeholder="Or paste the listing's text here" onChange={(e) => setText(e.target.value)} /></div>
          <div className="mt-2 flex items-center gap-3">
            <button className={btn2} disabled={busy || text.trim().length < 40} onClick={() => read("text")}>{busy ? "Reading…" : "Read the pasted text"}</button>
            <button className="text-xs text-[#6B6B6B] underline" onClick={() => { setOpen(false); setMsg(null); }}>Close</button>
          </div>
        </div>
      )}
      {msg ? <div className="mt-2"><Note tone={msg.tone}>{msg.text}</Note></div> : null}
    </div>
  );
}

// ---------- what to ask for (Can we afford this space?) ----------

/** Leads the year-by-year card: what to ask the landlord for, and a way to carry it into Your offer. */
export function AskForNote({ s }: { s: FacilitiesState }) {
  const P = useContext(ProjectCtx);
  const { set, canEdit } = useContext(EditCtx);
  const a = useMemo(() => D.askFor(s), [s]);
  const changes = D.askForOfferChanges(a);
  const [done, setDone] = useState(false);
  if (!a.text) return null;
  const carry = () => {
    const mine = changes.filter((x) => { const own = s.loi.overrides[x.path.slice("loi.overrides.".length)]; return own && own.trim() && own.trim() !== String(x.value); });
    if (mine.length && !window.confirm(`Your offer already has your own wording for ${mine.map((x) => x.path.slice("loi.overrides.".length)).join(", ")}. Replace it with these numbers?`)) return;
    set(changes); setDone(true);
    P.goTo?.("loi");
  };
  return (
    <div className="mb-4">
      <Note tone={a.tone}><strong>What to ask for.</strong> {a.text}</Note>
      <div className="mt-2 flex flex-wrap items-center gap-3 text-sm">
        {canEdit && changes.length ? <button className={btn2} onClick={carry}>Use in my offer</button> : null}
        {done ? <span className="text-[#005651]">Added to Your offer.</span> : <TabLink to="loi">Review offer</TabLink>}
      </div>
    </div>
  );
}

// ---------- documents: what each one fills ----------

const SOURCE = (d: Doc) => (d.kind === "landlord_loi" ? `the landlord's letter (${d.filename})` : d.kind === "school_loi" ? `your uploaded LOI (${d.filename})` : `the signed lease (${d.filename})`);
const COLUMN: Partial<Record<Doc["kind"], D.TrackerColumn>> = { landlord_loi: "response", school_loi: "asked", signed_lease: "agreed" };

/** The changes a finished review makes by itself: empty fields only, tagged. (The landlord's letter also fills its space.) */
export function autoChanges(d: Doc, s: FacilitiesState, c: Computed): Change[] {
  if (d.reviewStatus !== "done" || !d.review) return [];
  const col = COLUMN[d.kind];
  const tracker = col && !(col !== "agreed" && D.trackerColumnBusy(s, d.review.tracker, col)) ? D.trackerDocChanges(s, d.review.tracker, col, SOURCE(d)) : [];
  const space = d.kind === "landlord_loi" ? aiFill(s, D.letterFills(d.review.numbers, c.lease.selectedIndex, `${SOURCE(d)}, read by AI`)) : [];
  return [...space, ...tracker];
}

/** Under a review: what it filled (or can fill), and for the landlord's letter, the affordability result with its numbers. */
export function DocFills({ d, s, c }: { d: Doc; s: FacilitiesState; c: Computed }) {
  const { set, canEdit } = useContext(EditCtx);
  const [msg, setMsg] = useState<Msg>(null);
  const col = COLUMN[d.kind];
  if (!col || d.reviewStatus !== "done" || !d.review) return null;
  const rows: D.TrackerRead[] = d.review.tracker ?? [];
  const i = c.lease.selectedIndex;
  const spaceFills = d.kind === "landlord_loi" ? aiFill(s, D.letterFills(d.review.numbers, i, `${SOURCE(d)}, read by AI`)) : [];
  const busy = col !== "agreed" && D.trackerColumnBusy(s, rows, col);
  const trackerNow = D.trackerDocChanges(s, rows, col, SOURCE(d));
  const n = fieldsIn(spaceFills) + fieldsIn(trackerNow);
  const colName = col === "asked" ? "What we asked" : col === "response" ? "Landlord's response" : "Agreed";
  const fill = (newRound: boolean) => {
    const t = D.trackerDocChanges(s, rows, col, SOURCE(d), { newRound });
    const all = [...spaceFills, ...t];
    if (!all.length) return;
    set(all);
    setMsg({ tone: "good", text: `Filled ${fieldsIn(all)} empty ${fieldsIn(all) === 1 ? "field" : "fields"}${newRound ? `, after saving round ${D.currentRound(s)} in the tracker's history` : ""}. Each is tagged "AI · please confirm".` });
  };
  const sp = s.spaces[i];
  return (
    <div className="mt-4 rounded-lg border border-[#EAEAEA] p-3 text-sm">
      <h4 className="text-sm font-semibold">What this fills in</h4>
      {rows.length === 0 && !spaceFills.length ? <p className="mt-1 text-[#6B6B6B]">This review doesn't list any terms to fill in. Run the review again to fill the negotiation tracker.</p> : (
        <ul className="mt-1 list-disc pl-5 text-[#1A1A1A]">
          {d.kind === "landlord_loi" && sp?.address ? <li>The landlord's numbers on {tab("afford")}, for {sp.address} (empty fields only).</li> : null}
          {rows.length ? <li>The negotiation tracker's <strong>{colName}</strong> column on {tab("loi")}: {rows.length} {rows.length === 1 ? "term" : "terms"} (empty cells only).</li> : null}
        </ul>
      )}
      {msg ? <div className="mt-2"><Note tone={msg.tone}>{msg.text}</Note></div> : null}
      {canEdit ? <div className="mt-2 flex flex-wrap gap-2">
        {n > 0 ? <button className={btn2} onClick={() => fill(false)}>Fill in {n} empty {n === 1 ? "field" : "fields"}</button> : rows.length || spaceFills.length ? <span className="text-xs text-[#6B6B6B]">Nothing empty left to fill from this document.</span> : null}
        {busy ? <button className={btn2} onClick={() => { if (window.confirm(`Save round ${D.currentRound(s)} of the tracker in its history, clear What we asked and the landlord's response, and fill in this ${d.kind === "school_loi" ? "LOI" : "letter"}?`)) fill(true); }}>This is a new round: save round {D.currentRound(s)} and fill in from this {d.kind === "school_loi" ? "LOI" : "letter"}</button> : null}
      </div> : null}
      {d.kind === "landlord_loi" && c.lease.status ? (
        <p className="mt-3 rounded-md bg-[#F7F7F7] p-2">With the numbers currently in {tab("afford")}, {c.lease.rentShare == null ? c.lease.message : "base rent is " + pct(c.lease.rentShare) + " of Year 5 operating expenses at full enrollment."} <TabLink to="afford">See what to ask for</TabLink></p>
      ) : null}
    </div>
  );
}

// ---------- an LOI the school uploads for feedback ----------

export function SchoolLoiReviewView({ d, s, c }: { d: Doc; s: FacilitiesState; c: Computed }) {
  const P = useContext(ProjectCtx);
  const { set, canEdit } = useContext(EditCtx);
  const info = useDeal(P.id);
  const r = d.review;
  const math = useMemo(() => D.loiAgainstGuideline(s, r.numbers), [s, r.numbers]);
  const items: any[] = C.lease.items;
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<Msg>(null);
  const counter = aiFill(s, D.counterFills(r.numbers, `${SOURCE(d)}, read by AI`));
  const send = async () => {
    if (!confirmSupportShare(info?.supportEmail, P.shareWithWildflower, `We’ll save ${d.filename} as the newest letter for ${c.lease.selectedName} and send a link to it.`)) return;
    setBusy(true); setMsg(null);
    try {
      const x = await api.shareUploadedLoi(P.id, d.id, P.propertyId);
      refreshLois(P.id, x.lois, P.propertyId); P.onShared();
      setMsg({ tone: "good", text: x.emailed ? "Sent. Facilities support has an email with the link, and the LOI is saved as the newest version of your letter above." : "Shared, and saved as the newest version of your letter above. Send facilities support a note too, because the email didn't go out." });
    } catch (e: any) { setMsg({ tone: "bad", text: e.message }); } finally { setBusy(false); }
  };
  const tone = (k: string) => (k === "Meets" || k === "Covered" ? "good" : k === "Gap" || k === "Unclear" ? "warn" : "bad");
  return (
    <div className="space-y-3 text-sm">
      <p>{r.summary}</p>
      {r.fixFirst?.length ? <Note tone="good"><strong>Change these before the landlord sees it:</strong><ol className="mt-1 list-decimal pl-5">{r.fixFirst.map((x: string) => <li key={x}>{x}</li>)}</ol></Note> : null}
      <div className="rounded-lg border border-[#EAEAEA] p-3">
        <strong>Base rent at full enrollment</strong>
        {math?.rentShare != null ? <p className="mt-2">{math.message}</p>
          : <p className="mt-2 text-xs text-[#6B6B6B]">Check the letter’s rent, the floor area and the projected expenses in Planning.</p>}
        {canEdit && counter.length ? <button className={`${btn2} mt-2`} onClick={() => { set(counter); P.goTo?.("afford"); }}>Try these numbers on {tab("afford")}</button> : null}
      </div>
      {r.mustHaves?.length ? (
        <div><strong>Your must-haves</strong>
          <ul className="mt-1 divide-y divide-[#F0F0F0]">{r.mustHaves.map((m: any, k: number) => <li key={k} className="py-1.5"><span className="font-medium">{m.item}</span> <Badge tone={tone(m.status)}>{m.status}</Badge><div>{m.note}</div>{m.quote ? <blockquote className="mt-0.5 border-l-2 border-[#EAEAEA] pl-2 text-xs italic text-[#6B6B6B]">"{m.quote}"</blockquote> : null}</li>)}</ul>
        </div>
      ) : null}
      {r.dealBreakers?.length ? (
        <div><strong>Deal-breakers from the lease checklist</strong>
          <ul className="mt-1 divide-y divide-[#F0F0F0]">{r.dealBreakers.filter((x: any) => items.some((it) => it.n === x.n)).map((x: any) => {
            const it = items.find((i) => i.n === x.n);
            return <li key={x.n} className="py-2"><div className="flex flex-wrap items-center gap-2"><strong>{x.n}. {it.term}</strong><Badge tone={tone(x.status)}>{x.status}</Badge></div>
              <p className="mt-1">{x.note}</p>
              {x.quote ? <blockquote className="mt-1 border-l-2 border-[#EAEAEA] pl-2 text-xs italic text-[#6B6B6B]">"{x.quote}"</blockquote> : null}
              {x.suggested ? <p className="mt-1"><strong>Add:</strong> {x.suggested}</p> : null}</li>;
          })}</ul>
        </div>
      ) : null}
      {msg ? <Note tone={msg.tone}>{msg.text}</Note> : null}
      {canEdit ? <div className="flex flex-wrap items-center gap-3"><button className={btn} disabled={busy} onClick={send}>{busy ? "Sending…" : "Send to Wildflower facilities support"}</button><span className="text-xs text-[#6B6B6B]">Send it to facilities support before the landlord sees it.</span></div> : null}
    </div>
  );
}

// ---------- the negotiation tracker ----------

export function Tracker({ s, c }: { s: FacilitiesState; c: Computed }) {
  const { set, canEdit } = useContext(EditCtx);
  const asked = useMemo(() => D.askedFromOffer(s, c), [s, c]);
  const round = D.currentRound(s), past = D.rounds(s);
  const askCh = D.askedChanges(s, c), agreeCh = D.agreedChanges(s), saveCh = D.saveRoundChanges(s);
  const T = C.loi;
  return (
    <Card title="Negotiation tracker" right={<Badge tone="plain">Round {round}</Badge>}
      intro="It fills itself in: What we asked from Your offer (when you send your letter) or the LOI you upload, the landlord's response from their letter, and Agreed from the signed lease. Values the AI read carry the AI tag; check each one.">
      <div className="overflow-x-auto"><table className="w-full min-w-[720px] table-fixed border-collapse"><colgroup><col className="w-[19%]" /><col className="w-[27%]" /><col className="w-[27%]" /><col className="w-[27%]" /></colgroup><thead><tr className="border-b border-[#EAEAEA]"><th className={th}>Term</th><th className={th}>What we asked</th><th className={th}>Landlord's response</th><th className={th}>Agreed</th></tr></thead>
        <tbody className="divide-y divide-[#e6eeeb]">{s.loi.tracker.map((x, k) => (
          <tr key={k}><td className={`${td} font-medium`}>{T.tracker[k]}</td>
            <td className={td}><TextField path={`loi.tracker.${k}.asked`} value={x.asked} placeholder={asked[k] ? `From Your offer: ${asked[k]}` : ""} /></td>
            <td className={td}><TextField path={`loi.tracker.${k}.response`} value={x.response} /></td>
            <td className={td}><TextField path={`loi.tracker.${k}.agreed`} value={x.agreed} /></td></tr>
        ))}</tbody></table></div>
      {canEdit ? <div className="mt-3 flex flex-wrap gap-2">
        <button className={btn2} disabled={!askCh.length} onClick={() => set(askCh)}>Fill What we asked from Your offer{askCh.length ? ` (${askCh.length})` : ""}</button>
        <button className={btn2} disabled={!agreeCh.length} title="Once you and the landlord agree: the landlord's response where there is one, else what you asked" onClick={() => set(agreeCh)}>Fill Agreed from the latest round{fieldsIn(agreeCh) ? ` (${fieldsIn(agreeCh)})` : ""}</button>
        <button className={btn2} disabled={!saveCh.length} onClick={() => { if (window.confirm(`Save round ${round} in the history below, and clear What we asked and the landlord's response for round ${round + 1}? Agreed stays.`)) set(saveCh); }}>Save round {round} and start the next</button>
      </div> : null}
      <p className="mt-2 text-xs text-[#6B6B6B]">Agreed terms show on the lease checklist (<TabLink to={"lease" as StepKey}>{tab("lease")}</TabLink>), so you can check the lease says what you agreed.</p>
      {past.length ? (
        <details className="mt-3 border-t border-[#F0F0F0] pt-3 text-sm">
          <summary className="cursor-pointer font-semibold text-[#007E77]">Earlier rounds ({past.length})</summary>
          {past.map((p) => (
            <div key={p.round} className="mt-3">
              <p className="font-semibold">Round {p.round}{p.at ? <span className="font-normal text-[#6B6B6B]"> · saved {new Date(p.at).toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" })}</span> : null}</p>
              <div className="overflow-x-auto"><table className="mt-1 w-full min-w-[640px] border-collapse text-xs"><thead><tr className="border-b border-[#EAEAEA]"><th className={th}>Term</th><th className={th}>Asked</th><th className={th}>Response</th><th className={th}>Agreed</th></tr></thead>
                <tbody className="divide-y divide-[#F0F0F0]">{p.rows.map((r, k) => <tr key={k}><td className="px-2 py-1 font-medium">{r.term}</td><td className="px-2 py-1">{r.asked || "–"}</td><td className="px-2 py-1">{r.response || "–"}</td><td className="px-2 py-1">{r.agreed || "–"}</td></tr>)}</tbody></table></div>
            </div>
          ))}
        </details>
      ) : null}
    </Card>
  );
}

/** On a lease checklist item: what was agreed in the negotiation, to check the lease against. */
export function AgreedTerms({ s, n }: { s: FacilitiesState; n: number }) {
  const all = useMemo(() => D.agreedForChecklist(s), [s]);
  const rows = all[n];
  if (!rows?.length) return null;
  return (
    <div className="mt-2 rounded-md border border-[#EAEAEA] bg-[#f4faf8] p-2 text-sm">
      <p className="text-xs font-semibold uppercase tracking-wide text-[#6B6B6B]">Agreed in your negotiation</p>
      <ul className="mt-1 space-y-1">{rows.map((r) => <li key={r.term}><strong>{r.term}:</strong> {r.agreed}{r.ai ? <> <AiTag check="It came from a document the AI read; tick it in the tracker once checked." /></> : null}</li>)}</ul>
      <p className="mt-1 text-xs text-[#6B6B6B]">Check the lease says this. From the negotiation tracker on <TabLink to="loi">{tab("loi")}</TabLink>.</p>
    </div>
  );
}

/** Apply a document's own fills once, when its review finishes while the team is watching. */
export function useAutoFill(s: FacilitiesState, c: Computed) {
  const { set, canEdit } = useContext(EditCtx);
  const seen = useRef(new Map<string, string>());
  const mounted = useRef(false);
  useEffect(() => { mounted.current = true; return () => { mounted.current = false; }; }, []);
  const { propertyId, propertyVersion } = useContext(ProjectCtx);
  const latest = useRef({ s, c, set, canEdit, propertyId, propertyVersion });
  latest.current = { s, c, set, canEdit, propertyId, propertyVersion };
  return (docs: Doc[]) => {
    if (!mounted.current) return;
    for (const d of docs) {
      const before = seen.current.get(d.id);
      seen.current.set(d.id, d.reviewStatus);
      if (before === "running" && d.reviewStatus === "done" && latest.current.canEdit &&
          d.propertyId && d.propertyId === latest.current.propertyId &&
          d.reviewRevision != null && d.reviewRevision === latest.current.propertyVersion) {
        const ch = autoChanges(d, latest.current.s, latest.current.c);
        if (ch.length) latest.current.set(ch);
      }
    }
  };
}

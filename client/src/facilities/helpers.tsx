// AI helpers and ready-made text around the toolkit's steps:
//   Prework 2: fill empty licensing answers from the city's licensing guide.
//   Search and screen: the CDFI map for this address, and a first read of its zoning.
//   Visit and check: read a contractor quote into required to open and nice to have; the zoning letter and
//     licensing office emails.
//   Renovations: local funding sources.
//   Lease checklist: what the draft lease check found beyond the checklist, and sharing it with facilities support.
//   After we sign: the key lease dates as a calendar file.
// Every value the AI puts in a field goes through aiFill: empty fields only, tagged "AI · please confirm".
import { useContext, useEffect, useRef, useState, type ReactNode } from "react";
import type { Computed } from "@shared/facilities/calc";
import { CONTENT } from "@shared/facilities/content";
import { aiFill } from "@shared/facilities/aiMarks";
import { leaseCalendar, leaseEvents, licensingFills, licensingOfficeEmail, nextQuoteSlot, quoteFills, zoningLetterEmail, type Email, type QuoteSplit } from "@shared/facilities/helpers";
import { jurisdictionParts, searchJurisdiction, zoningSubject } from "@shared/facilities/jurisdiction";
import type { FacilitiesState } from "@shared/facilities/model";
import { tab } from "@shared/facilities/steps";
import { api, type Doc, type Helper, type HelperSource, type LocalFunding, type ZoningRead } from "./api";
import { Closing, TalkFirst, confirmSupportShare, useDeal } from "./deal";
import { AiTag, Badge, Card, EditCtx, Note, ProjectCtx, TabLink, money } from "./ui";

const C: any = CONTENT;
const btn = "rounded-md bg-[#007E77] px-4 py-2 text-sm font-semibold text-[#FFFFFF] hover:bg-[#005651] disabled:opacity-50";
const btn2 = "rounded-md border border-[#EAEAEA] bg-white px-3 py-1.5 text-sm font-semibold text-[#007E77] hover:bg-[#F7F7F7] disabled:opacity-50";
const link = "font-semibold text-[#007E77] underline";
const muted = "text-sm text-[#6B6B6B]";

const useAi = () => { const P = useContext(ProjectCtx); return !!useDeal(P.id)?.features.ai; };

function Sources({ list, title = "Sources" }: { list: HelperSource[]; title?: string }) {
  if (!list?.length) return null;
  return <details className="text-xs"><summary className="cursor-pointer font-semibold text-[#007E77]">{title} ({list.length})</summary>
    <ol className="mt-1 list-decimal space-y-0.5 pl-5">{list.map((s, k) => <li key={k}><a className="underline" href={s.url} target="_blank" rel="noreferrer">{s.title || s.url}</a>{s.official ? "" : " (not a government site)"}</li>)}</ol></details>;
}
const cite = (ids: number[], list: HelperSource[]) => ids.filter((i) => list[i]).map((i) => <a key={i} href={list[i].url} target="_blank" rel="noreferrer" className="ml-1 align-super text-[10px] font-semibold text-[#007E77] underline" title={list[i].title}>[{i + 1}]</a>);

// ---------- Prework 2: licensing answers from the city guide ----------
export function LicensingFromGuide({ s }: { s: FacilitiesState }) {
  const P = useContext(ProjectCtx);
  const { set, canEdit } = useContext(EditCtx);
  const ai = useAi();
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ tone: "good" | "bad" | "warn"; text: string } | null>(null);
  const current = useRef<FacilitiesState | null>(s);
  const { city, state } = jurisdictionParts(s);
  useEffect(() => { setMsg(null); }, [city, state]);
  useEffect(() => { current.current = s; return () => { current.current = null; }; }, [s]);
  if (!city || !state) return null;
  if (!ai || !canEdit) return null;
  const empty = s.prework2.licensing.filter((l) => !l.answer.trim()).length;
  const run = async () => {
    setBusy(true); setMsg(null);
    try {
      const r = await api.licensingFromGuide(P.id, P.propertyVersion);
      const name = `the licensing guide for ${r.guide.city}, ${r.guide.state}${r.guide.reviewed ? "" : " (draft, not yet reviewed by Wildflower)"}`;
      const latest = current.current;
      if (!latest || searchJurisdiction(latest) !== searchJurisdiction(s)) return;
      const fills = licensingFills(latest, r.reads, name);
      if (fills.length) set(aiFill(latest, fills));
      const said = r.reads.filter((x) => x.answer.trim()).length;
      setMsg(fills.length
        ? { tone: "good", text: `Filled ${fills.length} empty answer${fills.length === 1 ? "" : "s"} from ${name}. Each is tagged "AI · please confirm": check it with your licensing office, then tick "I checked this".${said > fills.length ? " Answers you had already filled in were kept." : ""}` }
        : { tone: "warn", text: said ? `The guide's answers are all for rows you have already filled in, so nothing was changed.` : "The guide doesn't give these answers. Ask your licensing office." });
    } catch (e: any) { setMsg({ tone: "bad", text: e.message }); } finally { setBusy(false); }
  };
  return (
    <div className="mb-4 rounded-lg border border-[#f0d58a] bg-[#fffdf3] p-3 text-sm">
      <div className="flex flex-wrap items-center gap-3">
        <button className={btn2} disabled={busy || !empty || P.propertyVersion === undefined} onClick={run}>{busy ? "Reading the guide…" : "Fill empty answers from my city's licensing guide"}</button>
        <span className="text-xs text-[#6B6B6B]">{empty ? `AI reads the guide below and fills only the ${empty} empty answer${empty === 1 ? "" : "s"}. It never changes an answer you typed.` : "Every answer is filled in."}</span>
      </div>
      {msg ? <div className="mt-2"><Note tone={msg.tone}>{msg.text}</Note></div> : null}
    </div>
  );
}

// ---------- background lookups (zoning reads, local funding), shared by every card on the page ----------
type Store = { list: Helper[] | null; subs: Set<() => void>; loading: boolean; err: string | null };
const stores = new Map<string, Store>();
const storeOf = (id: string) => { let s = stores.get(id); if (!s) { s = { list: null, subs: new Set(), loading: false, err: null }; stores.set(id, s); } return s; };
const notify = (st: Store) => st.subs.forEach((f) => f());
async function loadHelpers(id: string) {
  const st = storeOf(id);
  if (st.loading) return;
  st.loading = true;
  try { st.list = await api.helpers(id); st.err = null; } catch (e: any) { st.err = e.message; } finally { st.loading = false; notify(st); }
}
function useHelpers(on: boolean) {
  const P = useContext(ProjectCtx);
  const [, force] = useState(0);
  const st = storeOf(P.id);
  useEffect(() => {
    if (!on || !P.id) return;
    const f = () => force((x) => x + 1);
    st.subs.add(f);
    if (!st.list) void loadHelpers(P.id);
    return () => { st.subs.delete(f); };
  }, [on, P.id, st]);
  const running = !!st.list?.some((h) => h.status === "running");
  useEffect(() => {
    if (!running) return;
    const t = setInterval(() => { void loadHelpers(P.id); }, 5000);
    return () => clearInterval(t);
  }, [running, P.id]);
  const start = async (kind: Helper["kind"], space?: number) => {
    if (P.propertyVersion === undefined) throw new Error("Wait for the search to finish saving, then try again.");
    const h = await api.startHelper(P.id, kind, space, P.propertyVersion);
    st.list = [h, ...(st.list ?? []).filter((x) => !(x.kind === h.kind && x.subject === h.subject))];
    notify(st);
  };
  return { list: st.list, err: st.err, start };
}

// ---------- Search and screen: the CDFI map and a first read of zoning ----------
/** The CDFI Fund's map has no public lookup the toolkit can call, so this opens the map and copies the address for it. */
export function CdfiCheck({ address }: { address: string }) {
  const [copied, setCopied] = useState(false);
  const copy = async () => { try { await navigator.clipboard.writeText(address); setCopied(true); setTimeout(() => setCopied(false), 2000); } catch { setCopied(false); } };
  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-[#6B6B6B]">
      <span><strong>CDFI investment area:</strong> not checked automatically. Open the map, paste the address, and choose the answer above.</span>
      <a className={link} href={C.search.cdfiUrl} target="_blank" rel="noreferrer">Open the CDFI map</a>
      <button type="button" className={link} onClick={copy}>{copied ? "Address copied" : "Copy the address"}</button>
    </div>
  );
}

const ZONING_VALUE: Record<ZoningRead["allowed"], string> = { "Allowed": "Yes", "Needs a permit or hearing": "Needs a hearing", "Not allowed": "No", "Unclear": "Don't know" };
export function ZoningFirstRead({ s, i }: { s: FacilitiesState; i: number }) {
  const { set, canEdit } = useContext(EditCtx);
  const ai = useAi();
  const { list, start } = useHelpers(ai);
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  if (!ai) return null;
  const sp = s.spaces[i], address = sp.address.trim();
  const { city, state } = jurisdictionParts(s);
  if (!city || !state) return <p className={muted}>Add a city and state under <TabLink to="prework2">local rules</TabLink> to look up zoning.</p>;
  const subject = zoningSubject(s, i);
  const h = list?.find((x) => x.kind === "zoning_read" && x.subject === subject);
  const r: ZoningRead | null = h?.status === "done" ? h.result : null;
  const go = async () => { setBusy(true); setErr(null); try { await start("zoning_read", i); } catch (e: any) { setErr(e.message); } finally { setBusy(false); } };
  const path = `spaces.${i}.zoning`;
  return (
    <details className="mt-3 rounded-lg border border-[#EAEAEA] p-3 text-sm" open={!!h}>
      <summary className="cursor-pointer font-semibold">First read of zoning (AI)</summary>
      <div className="mt-2 space-y-2">
        {err ? <Note tone="bad">{err}</Note> : null}
        {!h ? <div className="flex flex-wrap items-center gap-3">{canEdit ? <button className={btn2} disabled={busy} onClick={go}>{busy ? "Starting…" : "Read the zoning for this address"}</button> : null}<span className="text-xs text-[#6B6B6B]">AI looks up the city's zoning map and code. It is a starting point for your call to the zoning office, not an answer.</span></div>
          : h.status === "running" ? <Note tone="warn">Reading the city's zoning map and code for {address}. It takes a minute or three; this fills in by itself.</Note>
            : h.status === "failed" ? <div className="flex flex-wrap items-center gap-3"><Note tone="bad">{h.error ?? "That didn't work."}</Note>{canEdit ? <button className={btn2} disabled={busy} onClick={go}>Try again</button> : null}</div>
              : r ? (
                <>
                  <AiTag source="the city's zoning map and code, read by AI" check="Confirm with the zoning office." />
                  <TalkFirst e={r.escalate ?? { needed: false, reasons: [] }} />
                  <div className="flex flex-wrap items-center gap-2"><Badge tone={r.allowed === "Allowed" ? "good" : r.allowed === "Not allowed" ? "bad" : "warn"}>{r.allowed}</Badge>{r.district ? <span>District: <strong>{r.district}</strong></span> : <span className="text-[#6B6B6B]">District not found for this address.</span>}</div>
                  <p>{r.summary}</p>
                  {r.points.length ? <ul className="list-disc space-y-1 pl-5">{r.points.map((p, k) => <li key={k}>{p.text}{cite(p.sources, r.sources)}</li>)}</ul> : null}
                  {r.askTheZoningOffice.length ? <div><strong>Ask the zoning office</strong><ul className="mt-1 list-disc space-y-1 pl-5">{r.askTheZoningOffice.map((q, k) => <li key={k}>{q}</li>)}</ul></div> : null}
                  <Sources list={r.sources} />
                  <Note tone="warn">This is AI's first read, not a zoning decision. Confirm with the zoning office, and get it in writing: Sunlight and most lenders need the zoning office's letter before a loan. The email to ask for it is on <TabLink to="visit">{tab("visit")}</TabLink>.</Note>
                  {canEdit && !sp.zoning ? <button className={btn2} onClick={() => set(aiFill(s, [{ path, value: ZONING_VALUE[r.allowed], source: `a first read of the city's zoning map and code, by AI${r.district ? ` (district ${r.district})` : ""}. Confirm with the zoning office` }]))}>Put "{ZONING_VALUE[r.allowed]}" in "Zoning: is a school already allowed?"</button> : null}
                  {canEdit ? <button className="ml-3 text-xs underline" disabled={busy} onClick={go}>Read it again</button> : null}
                  <Closing text={h.disclaimer} />
                </>
              ) : null}
      </div>
    </details>
  );
}

// ---------- Visit and check: contractor quotes and the two emails ----------
export function QuoteReader({ s, i }: { s: FacilitiesState; i: number }) {
  const P = useContext(ProjectCtx);
  const { set, canEdit } = useContext(EditCtx);
  const ai = useAi();
  const input = useRef<HTMLInputElement>(null);
  const latest = useRef({ s, i, canEdit, site: P.propertyId, version: P.propertyVersion });
  latest.current = { s, i, canEdit, site: P.propertyId, version: P.propertyVersion };
  const mounted = useRef(false);
  useEffect(() => { mounted.current = true; return () => { mounted.current = false; }; }, []);
  const free = nextQuoteSlot(s, i);
  const [slot, setSlot] = useState<number>(free ?? 0);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [got, setGot] = useState<(QuoteSplit & { filename: string; slot: number; filled: number }) | null>(null);
  if (!ai || !canEdit) return null;
  const read = async (f: File | undefined) => {
    if (!f) return;
    setBusy(true); setErr(null); setGot(null);
    try {
      const r = await api.splitQuote(P.id, i, f, P.propertyId);
      const live = latest.current;
      if (!mounted.current || !live.canEdit) return;
      if (live.i !== i || live.site !== P.propertyId || live.version !== P.propertyVersion || live.s.spaces[i].address !== s.spaces[i].address) {
        setErr("The project changed while we read the quote. Check the address and try again.");
        return;
      }
      const fills = quoteFills(live.s, i, slot, r, r.filename);
      if (fills.length) set(aiFill(live.s, fills));
      setGot({ ...r, slot, filled: fills.length });
    } catch (e: any) { setErr(e.message); } finally { setBusy(false); if (input.current) input.current.value = ""; }
  };
  const box = s.spaces[i].quotes[slot];
  return (
    <div className="mt-3 rounded-lg border border-[#f0d58a] bg-[#fffdf3] p-3 text-sm">
      <div className="flex flex-wrap items-center gap-3">
        <input ref={input} type="file" accept=".pdf,.docx,.txt,application/pdf" className="hidden" onChange={(e) => read(e.target.files?.[0])} />
        <button className={btn2} disabled={busy} onClick={() => input.current?.click()}>{busy ? "Reading the quote…" : "Read a contractor quote (AI)"}</button>
        <label className="text-xs text-[#6B6B6B]">into <select className="rounded border border-[#EAEAEA] px-1 py-0.5" value={slot} onChange={(e) => setSlot(Number(e.target.value))}>{s.spaces[i].quotes.map((_, k) => <option key={k} value={k}>Contractor {k + 1}</option>)}</select></label>
        <span className="text-xs text-[#6B6B6B]">AI splits the quote into required to open and nice to have, and fills {box && (box.required !== null || box.nice !== null) ? "only the empty amounts (this contractor already has numbers)" : "this contractor's two amounts"}. PDF or Word.</span>
      </div>
      {err ? <div className="mt-2"><Note tone="bad">{err}</Note></div> : null}
      {got ? (
        <div className="mt-3 space-y-2">
          <AiTag source={`${got.filename}, split by AI`} check="Check the split with the contractor and against the quote." />
          <p>{got.contractor ? <strong>{got.contractor}: </strong> : null}required to open {money(got.required)}, nice to have {money(got.nice)}{got.total !== null ? `, quote total ${money(got.total)}` : ""}. {got.filled ? `Filled ${got.filled} empty amount${got.filled === 1 ? "" : "s"} for contractor ${got.slot + 1}.` : `Contractor ${got.slot + 1} already had both amounts, so nothing was changed.`}</p>
          {got.note ? <p className="text-[#6B6B6B]">{got.note}</p> : null}
          {got.lines.length ? <details><summary className="cursor-pointer text-xs font-semibold text-[#007E77]">How AI split it ({got.lines.length} lines)</summary>
            <table className="mt-1 w-full text-xs"><tbody className="divide-y divide-[#F0F0F0]">{got.lines.map((l, k) => <tr key={k} className="align-top"><td className="py-1 pr-2">{l.text}<div className="text-[#6B6B6B]">{l.why}</div></td><td className="whitespace-nowrap pr-2">{money(l.amount)}</td><td className="whitespace-nowrap"><Badge tone={l.kind === "Required to open" ? "warn" : l.kind === "Nice to have" ? "good" : "plain"}>{l.kind}</Badge></td></tr>)}</tbody></table></details> : null}
        </div>
      ) : null}
    </div>
  );
}

function CopyEmail({ title, email, to = "" }: { title: string; email: Email; to?: string }) {
  const [copied, setCopied] = useState(false);
  const all = `Subject: ${email.subject}\n\n${email.body}`;
  const copy = async () => { try { await navigator.clipboard.writeText(all); setCopied(true); setTimeout(() => setCopied(false), 2000); } catch { setCopied(false); } };
  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center justify-between gap-2"><h5 className="font-semibold">{title}</h5>
        <div className="flex gap-3 text-xs"><button type="button" className={link} onClick={copy}>{copied ? "Copied" : "Copy the email"}</button><a className={link} href={`mailto:${encodeURIComponent(to)}?subject=${encodeURIComponent(email.subject)}&body=${encodeURIComponent(email.body)}`}>Open in my email</a></div></div>
      <div className="whitespace-pre-wrap rounded-md border border-[#EAEAEA] bg-white p-3 text-xs leading-relaxed"><strong>Subject:</strong> {email.subject}{"\n\n"}{email.body}</div>
    </div>
  );
}

/** The zoning letter request and the licensing office email, written from the project's own numbers. No AI. */
export function DraftEmails({ s, c, i }: { s: FacilitiesState; c: Computed; i: number }) {
  return (
    <details className="mt-3 rounded-lg border border-[#EAEAEA] p-3 text-sm">
      <summary className="cursor-pointer font-semibold">Emails to send: the zoning letter and the licensing office</summary>
      <p className="mt-2 text-xs text-[#6B6B6B]">Written from your numbers in the toolkit. Fill in the [brackets], read them over, and send them from your own email.</p>
      <div className="mt-3 space-y-5">
        <CopyEmail title="Ask the zoning office to confirm zoning in writing" email={zoningLetterEmail(s, c, i)} />
        <CopyEmail title="Ask the licensing office before you sign" email={licensingOfficeEmail(s, c, i)} />
      </div>
    </details>
  );
}

// ---------- Renovations: local funding sources ----------
const LOCAL_ROW = (C.reno.funding as any[]).findIndex((f) => /state and local/i.test(f.source));
export function LocalFundingCard({ s }: { s: FacilitiesState }) {
  const { set, canEdit } = useContext(EditCtx);
  const ai = useAi();
  const { list, start } = useHelpers(ai);
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  if (!ai) return null;
  const place = searchJurisdiction(s);
  const h = list?.filter((x) => x.kind === "local_funding" && x.subject === place).sort((a, b) => b.startedAt.localeCompare(a.startedAt))[0];
  const r: LocalFunding | null = h?.status === "done" ? h.result : null;
  const go = async () => { setBusy(true); setErr(null); try { await start("local_funding"); } catch (e: any) { setErr(e.message); } finally { setBusy(false); } };
  const notes = r ? r.programs.map((p) => `${p.name} (${p.who})${p.amount ? `: ${p.amount}` : ""}${p.sources[0] !== undefined && r.sources[p.sources[0]] ? ` ${r.sources[p.sources[0]].url}` : ""}`).join("\n").slice(0, 1900) : "";
  const notesPath = `reno.funding.${LOCAL_ROW}.notes`;
  return (
    <Card title="Local funding sources" intro={<>AI looks for city, county and state programs and local funders{place ? ` for ${place}` : ""} that could help pay for your building. Programs open and close: confirm that each is available and that your school qualifies before you count on it.</>}>
      {err ? <div className="mb-3"><Note tone="bad">{err}</Note></div> : null}
      {!place ? <p className={muted}>Add a city and state under <TabLink to="prework2">local rules</TabLink> first.</p>
        : !h ? (canEdit ? <button className={btn} disabled={busy} onClick={go}>{busy ? "Starting…" : `Find local funding for ${place}`}</button> : <p className={muted}>No search yet.</p>)
          : h.status === "running" ? <Note tone="warn">Looking for local funding for {h.subject}. It takes a minute or three; this fills in by itself.</Note>
            : h.status === "failed" ? <div className="flex flex-wrap items-center gap-3"><Note tone="bad">{h.error ?? "That didn't work."}</Note>{canEdit ? <button className={btn2} disabled={busy} onClick={go}>Try again</button> : null}</div>
              : r ? (
                <div className="space-y-3 text-sm">
                  <AiTag source={`web sources found by AI for ${h.subject}`} check="Confirm availability and that you qualify." />
                  <TalkFirst e={r.escalate ?? { needed: false, reasons: [] }} />
                  <p>{r.summary}</p>
                  {r.programs.length ? <ul className="divide-y divide-[#F0F0F0]">{r.programs.map((p, k) => (
                    <li key={k} className="py-2"><strong>{p.name}</strong>{cite(p.sources, r.sources)} <span className="text-[#6B6B6B]">· {p.who}</span>
                      <p>{p.what}{p.amount ? ` Amount: ${p.amount}.` : ""}</p>{p.howToApply ? <p className="text-xs text-[#6B6B6B]">How to apply: {p.howToApply}</p> : null}</li>
                  ))}</ul> : <p className={muted}>AI didn't find a local program it could point to a source for. Ask Wildflower facilities support and your city's community development office.</p>}
                  <Sources list={r.sources} />
                  <div className="flex flex-wrap items-center gap-3">
                    {canEdit && r.programs.length && LOCAL_ROW >= 0 && !s.reno.funding[LOCAL_ROW]?.notes.trim() ? <button className={btn2} onClick={() => set(aiFill(s, [{ path: notesPath, value: notes, source: `local funding sources found by AI for ${h.subject}. Confirm availability` }]))}>Add these to the notes for "{C.reno.funding[LOCAL_ROW].source}"</button> : null}
                    {canEdit ? <button className="text-xs underline" disabled={busy} onClick={go}>Search again</button> : null}
                  </div>
                  <Closing text={h.disclaimer} />
                </div>
              ) : null}
    </Card>
  );
}

// ---------- Lease checklist: beyond the checklist, and sharing the check ----------
function List<T>({ title, items, render, empty }: { title: string; items: T[] | undefined; render: (x: T) => ReactNode; empty: string }) {
  if (!items) return null;
  return <div><h4 className="font-semibold">{title}</h4>{items.length ? <ul className="mt-1 space-y-2">{items.map((x, k) => <li key={k} className="rounded-md border border-[#F0F0F0] p-2">{render(x)}</li>)}</ul> : <p className="mt-1 text-[#6B6B6B]">{empty}</p>}</div>;
}
const Quote = ({ q }: { q: string }) => (q ? <blockquote className="mt-1 border-l-2 border-[#EAEAEA] pl-2 text-xs italic text-[#6B6B6B]">"{q}"</blockquote> : null);

/** What the draft lease check found beyond the 16 checklist terms. Older checks (made before these were added) show nothing here. */
export function DraftLeaseExtras({ r }: { r: any }) {
  if (!r || r.plainSummary === undefined) return null;
  return (
    <div className="mt-4 space-y-4 border-t border-[#F0F0F0] pt-4 text-sm">
      {r.plainSummary ? <div><h4 className="font-semibold">The lease in plain words</h4><p className="mt-1 whitespace-pre-wrap">{r.plainSummary}</p></div> : null}
      <List title="Different from what you offered or agreed" items={r.notAgreed} empty="Nothing found that differs from your offer and negotiation tracker." render={(x: any) => <><strong>{x.term}</strong><p>Agreed: {x.agreed || "–"}</p><p>Lease: {x.lease || "–"}</p><Quote q={x.quote} /></>} />
      <List title="Unusual or one-sided clauses" items={r.oneSided} empty="Nothing unusual found." render={(x: any) => <><strong>{x.clause}</strong><p>{x.why}</p><Quote q={x.quote} /></>} />
      <List title="Costs beyond rent that are easy to miss" items={r.hiddenCosts} empty="No extra costs found beyond the checklist." render={(x: any) => <><strong>{x.cost}</strong><p>{x.note}</p><Quote q={x.quote} /></>} />
      <List title="Dates and numbers that don't add up" items={r.doesntAddUp} empty="The dates and numbers found agree with each other and with your toolkit." render={(x: any) => <><p>{x.issue}</p><Quote q={x.quote} /></>} />
      {r.lawyerQuestions?.length ? <div><h4 className="font-semibold">Questions for your lawyer</h4><ol className="mt-1 list-decimal space-y-1 pl-5">{r.lawyerQuestions.map((q: string, k: number) => <li key={k}>{q}</li>)}</ol></div> : null}
    </div>
  );
}

/** "Share with Wildflower facilities support": the same as sharing a letter of intent (shares the project, emails support). */
export function ShareCheck({ d, onShared }: { d: Doc; onShared: () => void }) {
  const P = useContext(ProjectCtx);
  const { canEdit } = useContext(EditCtx);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ tone: "good" | "bad"; text: string } | null>(null);
  const info = useDeal(P.id);
  const sharedAt: string | undefined = d.review?.sharedAt;
  const share = async () => {
    if (!confirmSupportShare(info?.supportEmail, P.shareWithWildflower, `They’ll get the file name ${d.filename} and the AI review summary.`)) return;
    setBusy(true); setMsg(null);
    try {
      const r = await api.shareDocument(P.id, d.id, P.propertyId);
      P.onShared(); onShared();
      setMsg({ tone: "good", text: r.emailed ? "Sent. Facilities support has an email with the link, and can see this project." : "Shared. Facilities support can see this project; send them a note too, because the email didn't go out." });
    } catch (e: any) { setMsg({ tone: "bad", text: e.message }); } finally { setBusy(false); }
  };
  return (
    <div className="mt-4 flex flex-wrap items-center gap-3">
      {canEdit ? <button className={btn} disabled={busy} onClick={share}>{busy ? "Sharing…" : sharedAt ? "Share with Wildflower facilities support again" : "Share with Wildflower facilities support"}</button> : null}
      {sharedAt ? <span className="text-xs text-[#6B6B6B]">Shared {new Date(sharedAt).toLocaleDateString(undefined, { month: "short", day: "numeric" })}{d.review?.sharedBy ? ` by ${d.review.sharedBy}` : ""}.</span> : null}
      {msg ? <div className="w-full"><Note tone={msg.tone}>{msg.text}</Note></div> : null}
    </div>
  );
}

// ---------- After we sign: the key dates as a calendar file ----------
export function LeaseCalendar({ s, c }: { s: FacilitiesState; c: Computed }) {
  const events = leaseEvents(s, c);
  const name = (s.prework1.schoolName.trim() || "lease").replace(/[^A-Za-z0-9]+/g, "-").replace(/^-|-$/g, "").toLowerCase() || "lease";
  const download = () => {
    const text = leaseCalendar(events, { until: c.after.leaseEnd });
    const url = URL.createObjectURL(new Blob([text], { type: "text/calendar;charset=utf-8" }));
    const a = document.createElement("a"); a.href = url; a.download = `${name}-lease-dates.ics`; document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };
  return (
    <div className="mt-4 rounded-lg border border-[#EAEAEA] p-3 text-sm">
      <div className="flex flex-wrap items-center gap-3">
        <button className={btn2} disabled={!events.length} onClick={download}>Add these dates to my calendar (.ics)</button>
        <span className="text-xs text-[#6B6B6B]">{events.length ? `${events.length} event${events.length === 1 ? "" : "s"}, each with a reminder: ${events.slice(0, 3).map((e) => e.title.replace(/^[^:]*: /, "")).join(", ")}${events.length > 3 ? " and more" : ""}. Opens in Google Calendar, Outlook or Apple Calendar.` : "Fill in the lease start date, the length of the lease and the months of renewal notice first, so the renewal notice deadline can be worked out."}</span>
      </div>
      {!c.after.renewalDeadline && events.length ? <p className="mt-2 text-xs text-[#8a5a00]">No renewal notice deadline yet: add the lease start date, length and months of notice above to include it.</p> : null}
    </div>
  );
}

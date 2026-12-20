// The parts of steps 6 to 8 that keep their own records: the letter of intent with its versions and status,
// uploaded documents with their reviews, and the question box. The toolkit's numbers still come from
// computeAll; a review only ever proposes changes, and the team confirms them before anything is saved.
import { useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import type { Computed } from "@shared/facilities/calc";
import { CONTENT } from "@shared/facilities/content";
import { LOI_STATUSES, blanksIn, buildLoiLetter } from "@shared/facilities/letter";
import type { FacilitiesState } from "@shared/facilities/model";
import { tab } from "@shared/facilities/steps";
import { api, type Asked, type DealInfo, type Doc, type DocKind, type DocNumbers, type Escalate, type Loi } from "./api";
import { AiTag, Badge, Card, EditCtx, GrowingText, Note, ProjectCtx, money, since, useNow } from "./ui";
import { aiFill } from "@shared/facilities/aiMarks";
import { DraftLeaseExtras, ShareCheck } from "./helpers";
import { askedChanges } from "@shared/facilities/dealFlow";
import { DocFills, SchoolLoiReviewView, useAutoFill } from "./dealFlow";

const btn = "rounded-md bg-[#007E77] px-4 py-2 text-sm font-semibold text-[#FFFFFF] hover:bg-[#005651] disabled:opacity-50";
const btn2 = "rounded-md border border-[#EAEAEA] bg-white px-4 py-2 text-sm font-semibold text-[#007E77] hover:bg-[#F7F7F7] disabled:opacity-50";
const link = "text-sm font-semibold text-[#007E77] underline";
const box = "w-full rounded-md border border-[#EAEAEA] bg-[#fffbe8] px-2.5 py-1.5 text-sm text-[#1A1A1A] focus:outline-none focus:ring-2 focus:ring-[#007E77]/40";
const when = (iso: string) => new Date(iso).toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" });

/** What this person can use here (cached separately for every address). */
const dealCache = new Map<string, Promise<DealInfo>>();
const cacheKey = (id: string, site?: string) => id + "/" + (site ?? "unlinked");
export function useDeal(id: string) {
  const { propertyId, propertyVersion } = useContext(ProjectCtx);
  const key = cacheKey(id, propertyId);
  const [info, setInfo] = useState<{ key: string; data: DealInfo } | null>(null);
  useEffect(() => {
    if (!id) return;
    let p = dealCache.get(key);
    if (!p) { p = api.deal(id, propertyId); dealCache.set(key, p); p.catch(() => dealCache.delete(key)); }
    let on = true;
    p.then((d) => { if (on) setInfo({ key, data: d }); }).catch(() => {});
    return () => { on = false; };
  }, [id, key, propertyId, propertyVersion]);
  return info?.key === key ? info.data : null;
}

/** Each send needs confirmation even when support already has access. */
export function SupportAccess({ children }: { children: ReactNode }) {
  const { role, shareWithWildflower } = useContext(ProjectCtx);
  return role === "owner" || shareWithWildflower
    ? <>{children}</>
    : <p className="text-xs text-[#6B6B6B]">The Teacher Leader who first opened this search in MyWildflower can turn on sharing with facilities support.</p>;
}

export function confirmSupportShare(email: string | undefined, shared: boolean, what: string) {
  if (email == null) { window.alert("Wait for the sharing details to load before sending."); return false; }
  const access = "Wildflower staff " + (shared ? "can already" : "will be able to") +
    " read all letters, uploaded documents, reviews and questions for every space in this search. This includes any financial details in those materials. Your comparison notes and Planning stay private.";
  if (!email) return window.confirm("Share with staff without sending an email? No support address is configured.\n\n" + access);
  return window.confirm(`Email Wildflower facilities support (${email})?

${what} The email includes your email address and a link to the shared materials.

${access} The landlord receives nothing.`);
}

/** New letter versions saved elsewhere on the page (an uploaded LOI sent to facilities support): the letter card picks them up. */
export function refreshLois(id: string, lois: Loi[], propertyId?: string) {
  dealCache.delete(cacheKey(id, propertyId));
  window.dispatchEvent(new CustomEvent("facilities-lois", { detail: { id, lois, propertyId } }));
}

/** The letter with its [blanks] highlighted. */
function Highlighted({ text }: { text: string }) {
  const parts = text.split(/(\[[^\]\n]{1,120}\])/g);
  return <div className="whitespace-pre-wrap break-words rounded-md border border-[#EAEAEA] bg-white p-4 text-sm leading-relaxed">{parts.map((p, i) => (/^\[[^\]\n]+\]$/.test(p) ? <mark key={i} className="rounded bg-[#fff200] px-0.5">{p}</mark> : p))}</div>;
}

export function TalkFirst({ e }: { e: Escalate | { needed: boolean; reasons: string[] } }) {
  if (!e?.needed) return null;
  return (
    <Note tone="bad">
      <strong>Talk to Wildflower facilities support and your lawyer before you go further.</strong>
      {e.reasons.length ? <ul className="mt-1 list-disc pl-5">{e.reasons.map((r) => <li key={r}>{r}</li>)}</ul> : null}
    </Note>
  );
}
export const Closing = ({ text }: { text: string }) => <p className="mt-3 border-t border-[#F0F0F0] pt-3 text-xs text-[#6B6B6B]">{text}</p>;

// ---------- step 6: the letter of intent ----------
export function LoiLetter({ s, c }: { s: FacilitiesState; c: Computed }) {
  const P = useContext(ProjectCtx);
  const { canEdit } = useContext(EditCtx);
  const info = useDeal(P.id);
  const [lois, setLois] = useState<Loi[] | null>(null);
  const [draft, setDraft] = useState("");
  const [editing, setEditing] = useState(false);
  const [viewing, setViewing] = useState<Loi | null>(null);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ tone: "good" | "bad" | "warn"; text: string } | null>(null);
  useEffect(() => { if (info && lois === null) { setLois(info.lois); setDraft(info.lois[0]?.body ?? ""); } }, [info, lois]);
  useEffect(() => {
    const on = (e: Event) => { const d = (e as CustomEvent).detail; if (d?.id === P.id && d.propertyId === P.propertyId && Array.isArray(d.lois)) { setLois(d.lois); setDraft(d.lois[0]?.body ?? ""); setViewing(null); setEditing(false); } };
    window.addEventListener("facilities-lois", on); return () => window.removeEventListener("facilities-lois", on);
  }, [P.id, P.propertyId]);
  const { set } = useContext(EditCtx);
  /** When the offer goes out, the negotiation tracker's What we asked fills itself from Your offer (empty cells only). */
  const fillAsked = () => { const ch = askedChanges(s, c); if (ch.length) set(ch); };
  const latest = lois?.[0] ?? null;
  const dirty = !!draft.trim() && draft.trim() !== (latest?.body ?? "");
  const blanks = useMemo(() => blanksIn(draft), [draft]);
  const run = async (fn: () => Promise<void>) => { setBusy(true); setMsg(null); try { await fn(); } catch (e: any) { setMsg({ tone: "bad", text: e.message }); } finally { setBusy(false); } };
  const got = (list: Loi[]) => { setLois(list); dealCache.delete(cacheKey(P.id, P.propertyId)); };

  const create = () => run(async () => {
    if (draft.trim() && !window.confirm("Fill the letter in again from the toolkit? What is in the box now is replaced. Saved versions are kept.")) return;
    const text = buildLoiLetter(s, c);
    setDraft(text); setViewing(null); setEditing(false);
    if (text.trim() !== (latest?.body ?? "")) got(await api.saveLoi(P.id, text, "Filled in from the toolkit", P.propertyId));
  });
  const save = () => run(async () => { got(await api.saveLoi(P.id, draft, "", P.propertyId)); setMsg({ tone: "good", text: "Saved as a new version." }); });
  const googleDoc = () => run(async () => {
    if (P.shareWithWildflower && (dirty || !latest?.googleDocUrl) && !window.confirm(`Create a Google Doc of this letter? You and Wildflower facilities support (${info?.supportEmail ?? "support team"}) will have edit access to it.`)) return;
    const list = dirty ? await api.saveLoi(P.id, draft, "", P.propertyId) : lois!;
    got(list);
    const next = await api.loiGoogleDoc(P.id, P.propertyId);
    got(next);
    if (next[0]?.googleDocUrl) window.open(next[0].googleDocUrl, "_blank", "noopener");
  });
  const share = () => run(async () => {
    if (!confirmSupportShare(info?.supportEmail, P.shareWithWildflower, `They’ll get the latest letter link for ${c.lease.selectedName} and a Google Doc link if one exists.`)) return;
    if (dirty) got(await api.saveLoi(P.id, draft, "", P.propertyId));
    const r = await api.shareLoi(P.id, P.propertyId);
    got(r.lois); P.onShared(); fillAsked();
    setMsg({ tone: "good", text: r.emailed ? "Sent. Facilities support has a link to the shared materials." : "Staff access is on. The notification email was not sent." });
  });
  const copy = () => { void navigator.clipboard?.writeText(viewing?.body ?? draft).then(() => setMsg({ tone: "good", text: "Copied." })); };

  if (!P.propertyId) return <Note tone="warn">Open a property before preparing its letter.</Note>;
  if (!lois) return <Card title="Your letter of intent"><p className="text-sm text-[#6B6B6B]">Loading the saved letter for this property…</p></Card>;
  const shown = viewing?.body ?? draft;
  return (
    <Card title="Your letter of intent" right={latest ? <Badge tone={latest.status === "Draft" ? "plain" : latest.status === "Signed" || latest.status === "Agreed" ? "good" : "warn"}>{latest.status}</Badge> : null}
      intro="The sample letter filled in with your school's numbers and your offer below. Anything the toolkit doesn't know is left as a highlighted blank for you to fill in. Every version you save is kept.">
      {msg ? <div className="mb-3"><Note tone={msg.tone}>{msg.text}</Note></div> : null}
      {!draft && !latest ? (
        <div className="flex flex-wrap items-center gap-3">
          {canEdit ? <button className={btn} disabled={busy} onClick={create}>Create my LOI</button> : <p className="text-sm text-[#6B6B6B]">No letter has been made yet.</p>}
          <a className={link} href={(CONTENT as any).loi.sampleLoiUrl} target="_blank" rel="noreferrer">See the sample letter</a>
        </div>
      ) : (
        <>
          <ol className="mb-4 flex flex-wrap gap-1.5 text-xs" aria-label="Where the letter stands">
            {LOI_STATUSES.map((st, i) => {
              const at = LOI_STATUSES.indexOf(latest?.status ?? "Draft");
              return <li key={st}><button disabled={!canEdit || busy || !latest || st === latest.status} onClick={() => run(async () => { got(await api.setLoiStatus(P.id, st, P.propertyId)); if (st === "Sent to landlord") fillAsked(); })}
                className={`rounded-full border px-2.5 py-1 font-semibold ${i === at ? "border-[#007E77] bg-[#007E77] text-white" : i < at ? "border-[#7AD1CC] bg-[#E0F4F3] text-[#005651]" : "border-[#EAEAEA] bg-white text-[#6B6B6B]"} ${canEdit ? "hover:border-[#007E77]" : ""}`}>{i + 1}. {st}</button></li>;
            })}
          </ol>
          {viewing ? <div className="mb-3"><Note tone="warn">You are looking at version {viewing.n}, saved {when(viewing.at)}. <button className="underline" onClick={() => setViewing(null)}>Back to the current letter</button>{canEdit ? <> · <button className="underline" onClick={() => { setDraft(viewing.body); setViewing(null); setEditing(true); }}>Start again from this version</button></> : null}</Note></div> : null}
          {editing && !viewing
            ? <GrowingText className={box} minRows={12} value={draft} onChange={(e) => setDraft(e.target.value)} />
            : <Highlighted text={shown} />}
          {!viewing ? <p className="mt-2 text-xs text-[#6B6B6B]">{blanks.length ? `${blanks.length} highlighted ${blanks.length === 1 ? "blank" : "blanks"} left to fill in.` : "No blanks left."}{dirty ? " You have changes that aren't saved as a version yet." : ""}</p> : null}
          <div className="mt-4 flex flex-wrap items-center gap-2">
            {canEdit && !viewing ? <button className={btn2} onClick={() => setEditing(!editing)}>{editing ? "Done editing" : "Edit the letter"}</button> : null}
            {canEdit && dirty ? <button className={btn} disabled={busy} onClick={save}>Save as a new version</button> : null}
            {latest?.googleDocUrl && !dirty ? <a className={btn2} href={latest.googleDocUrl} target="_blank" rel="noreferrer">Open the Google Doc</a>
              : canEdit && info?.features.googleDocs ? <button className={btn2} disabled={busy} onClick={googleDoc}>Make an editable Google Doc</button> : null}
            <button className={btn2} onClick={copy}>Copy the letter</button>
            {canEdit ? <SupportAccess><button className={btn} disabled={busy} onClick={share}>Share with facilities support</button></SupportAccess> : null}
            {canEdit ? <button className="ml-auto text-xs text-[#6B6B6B] underline" disabled={busy} onClick={create}>Fill in again from the toolkit</button> : null}
          </div>
          <p className="mt-3 text-xs text-[#6B6B6B]">Send the letter to Wildflower facilities support before the landlord sees it. If you finish it in Google Docs, paste the final wording back here and save, to keep a copy of what you sent.</p>
          {lois.length > 1 || viewing ? (
            <details className="mt-4 border-t border-[#F0F0F0] pt-3 text-sm">
              <summary className="cursor-pointer font-semibold text-[#007E77]">Saved versions ({lois.length})</summary>
              <ul className="mt-2 divide-y divide-[#F0F0F0]">
                {lois.map((l) => <li key={l.id} className="flex flex-wrap items-center justify-between gap-2 py-1.5"><span>Version {l.n}{l.note ? ` · ${l.note}` : ""} <span className="text-[#6B6B6B]">· {l.by} · {when(l.at)}</span></span>
                  <span className="flex gap-3">{l.googleDocUrl ? <a className="text-xs underline" href={l.googleDocUrl} target="_blank" rel="noreferrer">Google Doc</a> : null}<button className="text-xs underline" onClick={() => { setViewing(l.id === latest?.id && !dirty ? null : l); }}>View</button></span></li>)}
              </ul>
            </details>
          ) : null}
        </>
      )}
    </Card>
  );
}

// ---------- uploads and their reviews ----------
const UPLOAD: Record<DocKind, { title: string; intro: string; button: string }> = {
  landlord_loi: { title: "The landlord's letter or counter", intro: "Upload what the landlord sent back. The review compares it with your offer above: what changed, what is missing, and what to push on.", button: "Upload the landlord's letter" },
  draft_lease: { title: "Check a draft lease", intro: "Upload the draft lease. AI goes through the checklist above, quotes the lease on each term, marks it Meets, Gap or Missing, and suggests wording for the gaps. Then it reads the whole lease for what the checklist doesn't catch: terms that differ from what you offered or agreed, unusual or one-sided clauses, costs beyond rent, dates and numbers that don't add up, the lease in plain words, and questions for your lawyer. It is made by AI and it is not legal advice: your lawyer still reviews the lease before you sign.", button: "Upload the draft lease" },
  school_loi: { title: "Already have an LOI? Upload it for feedback", intro: "Brokers often draft one. Upload it and the review checks the proposed rent, your must-haves and the lease checklist's deal-breakers, before the landlord sees it. Its terms fill the negotiation tracker's What we asked column.", button: "Upload your LOI" },
  signed_lease: { title: "Pull the dates from your signed lease", intro: "Upload the signed lease. The review finds the key dates and numbers (rent start, rent steps, renewal notice, end date) for you to check and save below.", button: "Upload the signed lease" },
};
const NUMBER_ROWS: { key: keyof DocNumbers; label: string; field: string; kind: "num" | "money" | "pct" | "text" }[] = [
  { key: "sqft", label: "Size (sq ft)", field: "sqft", kind: "num" },
  { key: "rentPerSqft", label: "Rent per sq ft per year", field: "rentOffered", kind: "money" },
  { key: "yearlyIncreasePct", label: "Yearly rent increase", field: "rentIncrease", kind: "pct" },
  { key: "nnnPerSqft", label: "NNN per sq ft per year", field: "nnn", kind: "money" },
  { key: "camPerSqft", label: "CAM per sq ft per year", field: "cam", kind: "money" },
  { key: "freeMonths", label: "Free rent (months)", field: "freeMonths", kind: "num" },
  { key: "leaseYears", label: "Length of lease (years)", field: "leaseYears", kind: "num" },
  { key: "tiDollars", label: "Landlord money for renovations", field: "ti", kind: "money" },
  { key: "depositDollars", label: "Security deposit", field: "deposit", kind: "money" },
  { key: "personalGuarantee", label: "Personal guarantee", field: "personalGuarantee", kind: "text" },
];
const show = (v: unknown, kind: string) => (v === null || v === undefined || v === "" ? "–" : kind === "money" ? money(Number(v), Number(v) % 1 ? 2 : 0) : kind === "pct" ? `${+(Number(v) * 100).toFixed(2)}%` : String(v));

/** "Here is what would change on step 4. Save it?" Nothing is saved until the team says so. */
function NumbersToStep4({ n, s, c, source }: { n: DocNumbers; s: FacilitiesState; c: Computed; source: string }) {
  const { set, canEdit } = useContext(EditCtx);
  const i = c.lease.selectedIndex, sp: any = s.spaces[i];
  const rows = NUMBER_ROWS.map((r) => {
    const raw = n?.[r.key];
    const next = raw === null || raw === undefined ? null : r.key === "yearlyIncreasePct" ? Number(raw) / 100 : raw;
    return { ...r, now: sp[r.field], next };
  }).filter((r) => r.next !== null && r.next !== r.now && !(typeof r.next === "number" && typeof r.now === "number" && Math.abs(r.next - r.now) < 1e-9));
  const [picked, setPicked] = useState<Record<string, boolean>>({});
  const [done, setDone] = useState(false);
  if (!n) return null;
  const on = (k: string) => picked[k] ?? true;
  return (
    <div className="mt-4 rounded-lg border border-[#EAEAEA] p-3">
      <h4 className="text-sm font-semibold">Numbers for {tab("afford")}{sp.address ? `: ${sp.address}` : ""}</h4>
      {n.rentStart ? <p className="mt-1 text-sm">Rent starts: {n.rentStart}</p> : null}
      {done ? <p className="mt-2 text-sm text-[#005651]">Saved to {tab("afford")}.</p> : rows.length === 0 ? <p className="mt-2 text-sm text-[#6B6B6B]">Nothing in the document differs from what {tab("afford")} already has.</p> : (
        <>
          <p className="mt-1 text-xs text-[#6B6B6B]">Check each one against the document. Only the ticked rows are saved.</p>
          <table className="mt-2 w-full text-sm"><thead><tr className="text-left text-xs uppercase tracking-wide text-[#6B6B6B]"><th className="py-1"></th><th>Number</th><th>Now</th><th>In the document</th></tr></thead>
            <tbody className="divide-y divide-[#F0F0F0]">{rows.map((r) => <tr key={r.key}><td className="py-1.5 pr-2"><input type="checkbox" aria-label={`Save ${r.label}`} disabled={!canEdit} checked={on(r.key)} onChange={(e) => setPicked({ ...picked, [r.key]: e.target.checked })} /></td><td>{r.label}</td><td className="text-[#6B6B6B]">{show(r.now, r.kind)}</td><td className="font-semibold">{show(r.next, r.kind)}</td></tr>)}</tbody></table>
          {canEdit ? <button className={`${btn} mt-3`} disabled={!rows.some((r) => on(r.key))} onClick={() => { set(aiFill(s, rows.filter((r) => on(r.key)).map((r) => ({ path: `spaces.${i}.${r.field}`, value: r.next, source })), { replace: true })); setDone(true); }}>Save the ticked numbers to {tab("afford")}</button> : null}
        </>
      )}
    </div>
  );
}

function LoiReviewView({ r }: { r: any }) {
  const tone = (k: string) => (k === "Same" ? "good" : k === "Missing" ? "bad" : "warn");
  return (
    <div className="space-y-3 text-sm">
      <p>{r.summary}</p>
      {r.pushOn?.length ? <Note tone="good"><strong>What to push on:</strong><ol className="mt-1 list-decimal pl-5">{r.pushOn.map((x: string) => <li key={x}>{x}</li>)}</ol></Note> : null}
      <div className="overflow-x-auto"><table className="w-full min-w-[640px] border-collapse"><thead><tr className="border-b border-[#EAEAEA] text-left text-xs uppercase tracking-wide text-[#6B6B6B]"><th className="px-2 py-2">Term</th><th className="px-2">Your offer</th><th className="px-2">The landlord</th><th className="px-2">What to do</th></tr></thead>
        <tbody className="divide-y divide-[#F0F0F0]">{(r.changes ?? []).map((x: any, k: number) => <tr key={k} className="align-top"><td className="px-2 py-2 font-medium">{x.term}<div className="mt-1"><Badge tone={tone(x.kind)}>{x.kind}</Badge></div></td><td className="px-2 py-2">{x.ours || "–"}</td><td className="px-2 py-2">{x.theirs || "–"}{x.quote ? <blockquote className="mt-1 border-l-2 border-[#EAEAEA] pl-2 text-xs italic text-[#6B6B6B]">"{x.quote}"</blockquote> : null}</td><td className="px-2 py-2">{x.advice}</td></tr>)}</tbody></table></div>
    </div>
  );
}

function LeaseReviewView({ r, s }: { r: any; s?: FacilitiesState }) {
  const { set, canEdit } = useContext(EditCtx);
  const [done, setDone] = useState(false);
  const items: any[] = (CONTENT as any).lease.items;
  const tone = (k: string) => (k === "Meets" ? "good" : k === "Gap" ? "warn" : "bad");
  const found = (r.items ?? []).filter((x: any) => items.some((it) => it.n === x.n));
  const apply = () => {
    if (!window.confirm(`Put the review's result on all ${found.length} checklist terms below? It replaces the status and notes you have there now.`)) return;
    set(found.flatMap((x: any) => {
      const k = items.findIndex((it) => it.n === x.n);
      const notes = [x.note, x.quote ? `Lease says: "${x.quote}"` : "", x.suggested ? `Ask for: ${x.suggested}` : ""].filter(Boolean).join("\n").slice(0, 1900);
      return [{ path: `lease.items.${k}.status`, value: x.status === "Meets" ? "OK" : x.status === "Gap" ? "Problem" : "Not in the draft" }, { path: `lease.items.${k}.notes`, value: notes }];
    }));
    setDone(true);
  };
  return (
    <div className="space-y-3 text-sm">
      <p>{r.summary}</p>
      <ul className="divide-y divide-[#F0F0F0]">{found.map((x: any) => {
        const it = items.find((i) => i.n === x.n);
        return <li key={x.n} className="py-2.5"><div className="flex flex-wrap items-center gap-2"><strong>{x.n}. {it.term}</strong><Badge tone={tone(x.status)}>{x.status}</Badge>{it.priority === "Deal-breaker" ? <Badge tone="bad">Deal-breaker</Badge> : null}</div>
          <p className="mt-1">{x.note}</p>
          {x.quote ? <blockquote className="mt-1 border-l-2 border-[#EAEAEA] pl-2 text-xs italic text-[#6B6B6B]">"{x.quote}"</blockquote> : null}
          {x.suggested ? <p className="mt-1"><strong>Ask for:</strong> {x.suggested}</p> : null}</li>;
      })}</ul>
      {done ? <p className="text-[#005651]">The checklist above now shows these results.</p> : canEdit && found.length ? <button className={btn2} onClick={apply}>Put these results in the checklist above</button> : null}
      {!s || s.lease.deal ? null : <p className="text-xs text-[#6B6B6B]">Tip: name the deal you're checking at the top of this tab, so everyone knows which draft this was.</p>}
      <DraftLeaseExtras r={r} />
    </div>
  );
}

function SignedReviewView({ r, s, filename }: { r: any; s: FacilitiesState; filename: string }) {
  const { set, canEdit } = useContext(EditCtx);
  const labels = new Set(((CONTENT as any).after.fields as any[]).map((f) => f.label));
  const rows = (r.fields ?? []).filter((f: any) => labels.has(f.label) && f.value && f.value !== (s.after.fields[f.label] ?? ""));
  const [picked, setPicked] = useState<Record<string, boolean>>({});
  const [done, setDone] = useState(false);
  const on = (k: string) => picked[k] ?? true;
  return (
    <div className="space-y-3 text-sm">
      <p>{r.summary}</p>
      {r.rentSteps?.length ? <div><strong>Rent steps</strong><ul className="mt-1 list-disc pl-5">{r.rentSteps.map((x: string) => <li key={x}>{x}</li>)}</ul></div> : null}
      {done ? <p className="text-[#005651]">Saved. Check the dates below against your lease.</p> : rows.length === 0 ? <p className="text-[#6B6B6B]">Nothing new to add to the dates and numbers below.</p> : (
        <>
          <p className="text-xs text-[#6B6B6B]">Check each one against the lease. Only the ticked rows are saved.</p>
          <table className="w-full"><thead><tr className="text-left text-xs uppercase tracking-wide text-[#6B6B6B]"><th></th><th className="py-1">Field</th><th>Now</th><th>From the lease</th></tr></thead>
            <tbody className="divide-y divide-[#F0F0F0]">{rows.map((f: any) => <tr key={f.label} className="align-top"><td className="py-1.5 pr-2"><input type="checkbox" aria-label={`Save ${f.label}`} disabled={!canEdit} checked={on(f.label)} onChange={(e) => setPicked({ ...picked, [f.label]: e.target.checked })} /></td><td className="py-1.5">{f.label}</td><td className="text-[#6B6B6B]">{s.after.fields[f.label] || "–"}</td><td><span className="font-semibold">{f.value}</span>{f.quote ? <blockquote className="mt-0.5 border-l-2 border-[#EAEAEA] pl-2 text-xs italic text-[#6B6B6B]">"{f.quote}"</blockquote> : null}</td></tr>)}</tbody></table>
          {canEdit ? <button className={btn} disabled={!rows.some((f: any) => on(f.label))} onClick={() => { set(aiFill(s, rows.filter((f: any) => on(f.label)).map((f: any) => ({ path: `after.fields.${f.label}`, value: String(f.value).slice(0, 1900), source: `the signed lease (${filename}), read by AI. Check it against the lease` })), { replace: true })); setDone(true); }}>Save the ticked dates and numbers</button> : null}
        </>
      )}
    </div>
  );
}

export function DocReviews({ kind, s, c }: { kind: DocKind; s: FacilitiesState; c: Computed }) {
  const P = useContext(ProjectCtx);
  const { canEdit } = useContext(EditCtx);
  const info = useDeal(P.id);
  const [docs, setDocs] = useState<Doc[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const input = useRef<HTMLInputElement>(null);
  const ai = !!info?.features.ai;
  const autoFill = useAutoFill(s, c);
  const load = useCallback(() => api.documents(P.id, P.propertyId).then((d) => { const mine = d.filter((x) => x.kind === kind && x.propertyId === P.propertyId); autoFill(mine); setDocs(mine); }).catch((e) => setErr(e.message)), [P.id, P.propertyId, kind]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (ai && P.propertyId) void load(); }, [ai, load]);
  const running = !!docs?.some((d) => d.reviewStatus === "running" && !d.stuck);
  // Check on a running review every 4 seconds; after three failed checks in a row, stop (the error shows) until the next action.
  const [pollOff, setPollOff] = useState(false);
  useEffect(() => {
    if (!running || pollOff) return;
    let misses = 0;
    const t = setInterval(() => { void api.documents(P.id, P.propertyId).then((d) => { misses = 0; setErr(null); const mine = d.filter((x) => x.kind === kind && x.propertyId === P.propertyId); autoFill(mine); setDocs(mine); }).catch((e) => {
      if (++misses >= 3) { setErr(`MyWildflower couldn't check on the review: ${e?.message ?? "no answer"}. Reload the page to try again.`); setPollOff(true); }
    }); }, 4000);
    return () => clearInterval(t);
  }, [running, pollOff, P.id, P.propertyId, kind]);
  const now = useNow(running);
  if (!ai || !P.propertyId) return null;
  const U = UPLOAD[kind];
  const upload = async (f: File | undefined) => {
    if (!f) return;
    setBusy(true); setErr(null);
    try { await api.uploadDocument(P.id, kind, f, P.propertyId); await load(); } catch (e: any) { setErr(e.message); } finally { setBusy(false); if (input.current) input.current.value = ""; }
  };
  const act = async (fn: () => Promise<unknown>) => { setErr(null); setPollOff(false); try { await fn(); await load(); } catch (e: any) { setErr(e.message); } };
  return (
    <Card title={U.title} intro={U.intro}>
      {err ? <div className="mb-3"><Note tone="bad">{err}</Note></div> : null}
      {canEdit ? <div className="flex flex-wrap items-center gap-3">
        <input ref={input} type="file" accept=".pdf,.docx,.txt,application/pdf" className="hidden" onChange={(e) => upload(e.target.files?.[0])} />
        <button className={btn} disabled={busy} onClick={() => input.current?.click()}>{busy ? "Reading the file…" : U.button}</button>
        <span className="text-xs text-[#6B6B6B]">PDF or Word, up to 20 MB. MyWildflower keeps the words, not the file.</span>
      </div> : null}
      {(docs ?? []).map((d, k) => (
        <details key={d.id} open={k === 0} className="mt-4 rounded-lg border border-[#EAEAEA] p-3">
          <summary className="cursor-pointer text-sm"><strong>{d.filename}</strong> <span className="text-[#6B6B6B]">· {d.by} · {when(d.at)}</span></summary>
          <div className="mt-3">
            {d.reviewStatus === "running" && d.stuck ? <Note tone="bad">The review is taking longer than it should ({since(d.reviewStartedAt, now)} so far), so it has probably stopped. Run it again.</Note>
              : d.reviewStatus === "running" ? <Note tone="warn">Reading it now{d.reviewStartedAt ? ` (${since(d.reviewStartedAt, now)} so far)` : ""}. A long lease takes a minute or two; this fills in by itself.</Note> : null}
            {d.reviewStatus === "failed" ? <Note tone="bad">{d.reviewError ?? "The review didn't work."}</Note> : null}
            {d.reviewStatus === "done" && d.review ? (
              <>
                {P.propertyId && d.reviewRevision !== P.propertyVersion ? <Note tone="warn">This review used an earlier saved copy. Check the current terms before applying anything.</Note> : null}
                <div className="mb-2"><AiTag source={`${d.filename}, read by AI`} check={kind === "signed_lease" ? "Check every date against the lease." : "Check it against the document and with facilities support."} /></div>
                <div className="mb-3"><TalkFirst e={d.review.escalate} /></div>
                {d.review.audit?.rules === "document-escalation-v1" && <details className="mb-3 text-sm">
                  <summary className="cursor-pointer">How this review was checked</summary>
                  <p>The AI read the document. The labels below show which warnings also came from fixed checks.</p>
                  {d.review.escalate.reasons.map((reason: string, i: number) => {
                    const source = d.review.audit.sources[i];
                    return <p key={i}><strong>{source.rule ? source.model ? "AI and fixed check" : "Fixed check" : "AI"}</strong> · {reason}</p>;
                  })}
                  {d.review.audit.trace && <p className="break-words">Model · {d.review.audit.trace.model} · Reference {d.review.audit.trace.reference}</p>}
                  <p>Rules · {d.review.audit.rules}</p>
                </details>}
                {kind === "landlord_loi" ? <LoiReviewView r={d.review} /> : kind === "school_loi" ? <SchoolLoiReviewView d={d} s={s} c={c} /> : kind === "draft_lease" ? <LeaseReviewView r={d.review} s={s} /> : <SignedReviewView r={d.review} s={s} filename={d.filename} />}
                <DocFills d={d} s={s} c={c} />
                {kind !== "school_loi" ? <NumbersToStep4 n={d.review.numbers} s={s} c={c} source={`${d.filename}, read by AI`} /> : null}
                <Closing text={d.disclaimer} />
                {kind === "draft_lease" ? <ShareCheck d={d} onShared={() => { void load(); }} /> : null}
              </>
            ) : null}
            {canEdit ? <div className="mt-3 flex gap-4 text-xs">
              {d.reviewStatus !== "running" || d.stuck ? <button className="underline" onClick={() => act(() => api.reviewDocument(P.id, d.id, P.propertyId))}>{d.reviewStatus === "done" ? "Review it again" : d.reviewStatus === "none" ? "Review it" : "Try again"}</button> : null}
              <button className="text-[#8a2a1f] underline" onClick={() => { if (window.confirm(`Remove ${d.filename} and its review from this search?`)) void act(() => api.removeDocument(P.id, d.id, P.propertyId)); }}>Remove</button>
            </div> : null}
          </div>
        </details>
      ))}
    </Card>
  );
}

// ---------- the question box ----------
const SAMPLE_QUESTIONS = ["What should I push on?", "Is there a personal guarantee?", "Who pays for HVAC and repairs?", "When should rent start?", "What does my lawyer still need to check?"];

export function AnswerView({ a, onFlag, head }: { a: Asked; onFlag?: (flagged: boolean, note: string) => void; head?: ReactNode }) {
  return (
    <li className="rounded-lg border border-[#EAEAEA] p-3 text-sm">
      {head}
      <p className="font-semibold">{a.question}</p>
      {a.escalated ? <div className="mt-2"><TalkFirst e={{ needed: true, reasons: a.reasons }} /></div> : null}
      <div className="mt-1"><AiTag check="Check it against the sources below." /></div>
      <p className="mt-2 whitespace-pre-wrap">{a.answer}</p>
      {(a.sources ?? a.quotes.map((text) => ({ text, source: "" }))).length ? (
        <div className="mt-2">
          <p className="text-xs font-semibold uppercase tracking-wide text-[#6B6B6B]">Where this comes from</p>
          {(a.sources ?? a.quotes.map((text) => ({ text, source: "" }))).map((q, i) => <blockquote key={i} className="mt-1 border-l-2 border-[#EAEAEA] pl-2 text-xs text-[#6B6B6B]"><span className="italic">"{q.text}"</span>{q.source ? <span className="ml-1 font-semibold not-italic text-[#1A1A1A]">{q.source}</span> : null}</blockquote>)}
        </div>
      ) : <p className="mt-2 text-xs text-[#6B6B6B]">This answer doesn't name a source. Check it with facilities support before you act on it.</p>}
      <Closing text={a.disclaimer} />
      <div className="mt-2 flex flex-wrap items-center justify-between gap-2 text-xs text-[#6B6B6B]">
        <span>{a.by} · {when(a.at)}</span>
        {a.flagged ? <span><Badge tone="warn">Flagged for facilities support</Badge>{a.flagNote ? ` ${a.flagNote}` : ""} {onFlag ? <button className="underline" onClick={() => onFlag(false, "")}>Undo</button> : null}</span>
          : onFlag ? <button className="underline" onClick={() => { const note = window.prompt("What was wrong with this answer? Wildflower facilities support will see this question, the answer and your note."); if (note !== null) onFlag(true, note); }}>This answer wasn't right</button> : null}
      </div>
    </li>
  );
}

export function QuestionBox({ step }: { step: "loi" | "lease" }) {
  const P = useContext(ProjectCtx);
  const info = useDeal(P.id);
  const [list, setList] = useState<Asked[]>([]);
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const ai = !!info?.features.ai;
  useEffect(() => { if (ai && P.propertyId) api.questions(P.id, step, P.propertyId).then(setList).catch(() => {}); }, [ai, P.id, P.propertyId, step]);
  if (!ai || !P.propertyId) return null;
  const ask = async (q: string) => {
    if (!q.trim() || busy) return;
    setBusy(true); setErr(null);
    try { const a = await api.ask(P.id, step, q, P.propertyId); setList((l) => [a, ...l]); setText(""); } catch (e: any) { setErr(e.message); } finally { setBusy(false); }
  };
  const flag = async (a: Asked, flagged: boolean, note: string) => {
    try { await api.flagAnswer(P.id, a.id, flagged, note, P.propertyId); setList((l) => l.map((x) => (x.id === a.id ? { ...x, flagged, flagNote: flagged ? note : "" } : x))); } catch (e: any) { setErr(e.message); }
  };
  return (
    <Card title="Questions about your LOI or lease? Ask here." intro="Answers use your toolkit numbers and quote your uploaded letter or lease. They are short on purpose.">
      {err ? <div className="mb-3"><Note tone="bad">{err}</Note></div> : null}
      <div className="mb-3 flex flex-wrap gap-2">{SAMPLE_QUESTIONS.map((q) => <button key={q} disabled={busy} onClick={() => ask(q)} className="rounded-full border border-[#7AD1CC] bg-[#E0F4F3] px-3 py-1 text-xs font-semibold text-[#005651] hover:bg-[#c9ecea] disabled:opacity-50">{q}</button>)}</div>
      <div className="flex flex-col gap-2 sm:flex-row sm:items-start">
        <div className="flex-1"><GrowingText className={box} minRows={2} value={text} placeholder="Type your question" onChange={(e) => setText(e.target.value)} /></div>
        <button className={btn} disabled={busy || !text.trim()} onClick={() => ask(text)}>{busy ? "Thinking…" : "Ask"}</button>
      </div>
      {list.length ? <ul className="mt-4 space-y-3">{list.map((a) => <AnswerView key={a.id} a={a} onFlag={(f, n) => flag(a, f, n)} />)}</ul> : null}
    </Card>
  );
}

// Earlier records have no reliable address. Let people consult them at the
// project level without feeding them into any property's forms or AI reviews.
export function UnlinkedDealHistory({ id }: { id: string }) {
  const [open, setOpen] = useState(false);
  return <details className="rounded-lg border border-[#EAEAEA] bg-white p-4 text-sm" onToggle={e => setOpen(e.currentTarget.open)}>
    <summary className="cursor-pointer font-semibold">Earlier records without a property</summary>
    {open && <SharedMaterials key={id} id={id} />}
  </details>;
}

export function SharedMaterials({ id, site, step }: { id: string; site?: string; step?: "lease" | "loi" }) {
  const [data, setData] = useState<{ lois: Loi[]; docs: Doc[]; questions: Asked[] } | null>(null);
  const [error, setError] = useState("");
  useEffect(() => {
    let active = true;
    Promise.all([api.deal(id, site), api.documents(id, site), api.questions(id, "loi", site), api.questions(id, "lease", site)])
      .then(([deal, docs, first, second]) => {
        if (active) setData({ lois: deal.lois, docs, questions: [...first, ...second] });
      })
      .catch(e => { if (active) setError(e.message); });
    return () => { active = false; };
  }, [id, site]);
  if (error) return <Note tone="warn">{error}</Note>;
  if (!data) return <p role="status">Loading materials…</p>;
  if (!data.lois.length && !data.docs.length && !data.questions.length) return <p className="mt-3">{site ? "There are no shared materials for this space." : "No earlier records."}</p>;
  return <div className="mt-3 space-y-3">
    {!site && <p>We couldn’t verify which property these records belong to. They stay here for reference. Check the address before using an older letter or uploading a file again.</p>}
    {data.lois.map((l,i) => <details key={l.id} open={step === "loi" && i === 0}>
      <summary className="cursor-pointer text-[#007E77]">Letter {l.n} · {when(l.at)} · {l.status}</summary>
      <Highlighted text={l.body} />
      {l.googleDocUrl && <a className={link} href={l.googleDocUrl} target="_blank" rel="noreferrer">Open the saved Google Doc</a>}
    </details>)}
    {data.docs.map(d => <details key={d.id} open={step === "lease" && d.kind === "draft_lease"}>
      <summary className="cursor-pointer text-[#007E77]">{d.filename} · {when(d.at)}</summary>
      {site && d.review && d.kind === "draft_lease" ? <LeaseReviewView r={d.review} /> :
        site && d.review && d.kind === "landlord_loi" ? <LoiReviewView r={d.review} /> :
        <p>{d.review?.plainSummary || d.review?.summary || d.reviewError || "No summary is available."}</p>}
      {d.review?.escalate && <TalkFirst e={d.review.escalate} />}
    </details>)}
    {data.questions.length > 0 && <details>
      <summary className="cursor-pointer text-[#007E77]">Earlier questions and answers</summary>
      <ul className="mt-2 space-y-2">{data.questions.map(a => <AnswerView key={a.id} a={a} />)}</ul>
    </details>}
  </div>;
}

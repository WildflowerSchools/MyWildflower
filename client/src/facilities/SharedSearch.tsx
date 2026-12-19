// Only listing fields cross the school boundary. The comparisons and deal editors
// continue to use the project's versioned property keys, even when names change.
import { createContext, useContext, useEffect, useState, type ReactNode } from "react";
import { Plus } from "lucide-react";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { sharedStatuses, type EditableStatus, type SearchCandidate, type SearchChange, type SearchPreview, type SharedSearch } from "@shared/facilities/sharedSearch";
import { api, ApiError } from "./api";
import { Label, Note } from "./ui";
import type { useProject } from "./useProject";

const primary = "inline-flex items-center gap-1 rounded-md bg-[#007E77] px-4 py-2 text-sm font-semibold text-white hover:bg-[#00645e] disabled:opacity-50";
const link = "text-left text-sm font-semibold text-[#007E77] hover:underline disabled:opacity-50";
const field = "mt-1 w-full min-w-0 rounded-md border border-[#d6d6d6] bg-white px-3 py-2 text-sm";
const addressOf = (c: SearchCandidate) => [c.street, c.city, c.state, c.postalCode].filter(Boolean).join(", ");
const selected = (c: SearchCandidate) => c.status === "Selected" || !!c.selectedLocationId;
const normalized = (v: string) => v.trim().toLowerCase().replace(/\s+/g, " ");

type Session = ReturnType<typeof useProject>;
type Choice = { action: "add" } | { action: "edit" | "select"; candidate: SearchCandidate };

export function useBeforeSearch(schoolKey: string | null) {
  const [count, update] = useState(0);
  const [data, save] = useState<SharedSearch>();
  const [error, report] = useState("");
  useEffect(() => {
    if (!schoolKey) return;
    let active = true;
    api.sharedSearch(schoolKey).then(result => {
      if (active) save(result);
    }, e => {
      if (active) report(e instanceof ApiError ? e.message : "Field Guide is unavailable.");
    });
    return () => { active = false; };
  }, [schoolKey, count]);
  const refresh = () => { save(undefined); report(""); update(n => n + 1); };
  return { data, error, refresh };
}

type Before = ReturnType<typeof useBeforeSearch>;
export function SearchStart({ school, search, start, busy }: {
  school: string; search: Before; start: (windowId: string | null, schoolRef: string) => Promise<void>; busy: boolean;
}) {
  const [review, show] = useState(false);
  const data = search.data;
  if (search.error) return null;
  if (!data) return <span role="status" className="text-sm">Checking Field Guide…</span>;
  const submit = () => { show(false); void start(data.window?.id ?? null, data.schoolRef); };
  if (data.window) return <button className={primary} disabled={busy} onClick={submit}>{busy ? "Opening…" : "Open our search"}</button>;
  return <>
    <button className={primary} disabled={busy} onClick={() => show(true)}>{busy ? "Opening…" : "Start our search"}</button>
    <Dialog open={review} onOpenChange={show}>
      <DialogContent className="w-[94vw] rounded-xl">
        <DialogTitle>Start a lease search for {school}?</DialogTitle>
        <DialogDescription>This opens a search in Field Guide starting today. Your school and Wildflower support team will see the same listings.</DialogDescription>
        <div className="flex flex-wrap items-center gap-4">
          <button className={primary} disabled={busy} onClick={submit}>Start lease search</button>
          <button className={link} onClick={() => show(false)}>Cancel</button>
        </div>
      </DialogContent>
    </Dialog>
  </>;
}

function SearchSummary({ data, refresh }: { data: SharedSearch; refresh: () => void }) {
  const w = data.window;
  const path = w?.pursuingLease && w.pursuingPurchase ? "Lease or purchase" : w?.pursuingPurchase ? "Purchase" : w?.pursuingLease ? "Lease" : null;
  const date = w?.openedOn && new Date(w.openedOn + "T12:00:00").toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });
  return <div className="flex flex-wrap items-center justify-between gap-2 pb-2 text-sm text-[#555]">
    <span>{w ? ["Field Guide", ...w.geographies, path, date && "Started " + date].filter(Boolean).join(" · ")
      : "No open search in Field Guide."}</span>
    <button type="button" className={link} onClick={refresh}>Refresh</button>
  </div>;
}

function CandidateRow({ c, children }: { c: SearchCandidate; children?: ReactNode }) {
  return <div className="flex flex-wrap items-center justify-between gap-3 py-3 text-sm">
    <div className="min-w-0 break-words"><strong>{c.name}</strong> · {c.status}
      {addressOf(c) && addressOf(c) !== c.name && <p className="text-[#555]">{addressOf(c)}</p>}
    </div>{children}
  </div>;
}

export function BeforeSearch({ search }: { search: Before }) {
  if (!search.data) return null;
  return <>
    <SearchSummary data={search.data} refresh={search.refresh} />
    {search.data.candidates.map(c => <CandidateRow key={c.id} c={c} />)}
    <p className="text-sm">{search.data.window
      ? "Open our search to compare spaces or add another."
      : "Start our search to add your first address. You can enter the size and rent later."}</p>
  </>;
}

interface Context {
  session: Session; data: SharedSearch; canEdit: boolean;
  choose: (choice: Choice) => void; refresh: () => void;
}
const Shared = createContext<Context | null>(null);
const useShared = () => useContext(Shared)!;

export function SharedSearchProvider({ session, openProperty, children }: {
  session: Session; openProperty: (site: string) => void; children: ReactNode;
}) {
  // GET returns the active Field Guide window, candidates and matching
  // analysis together. Never fetch a second list or merge by address.
  const data = session.project!.search;
  const [choice, choose] = useState<Choice>();
  const [notice, tell] = useState("");
  const [busy, wait] = useState(false);
  const [unavailable, block] = useState(false);
  const refresh = async () => {
    if (busy) return;
    wait(true); tell("");
    const fresh = await session.reload();
    block(!fresh); wait(false);
  };
  const canEdit = session.canEdit && data.canEdit && !unavailable && !busy;
  return <Shared.Provider value={{ session, data, canEdit, choose, refresh }}>
    {notice && <div role="status" className="mb-3 flex items-center justify-between gap-3 rounded-md bg-[#e5f5f3] px-4 py-2 text-sm">
      {notice}<button className={link} onClick={() => tell("")}>Dismiss</button></div>}
    {busy && <p className="mb-3 text-sm" role="status">Refreshing Field Guide…</p>}
    {unavailable && <Note tone="warn">Refresh to see the current search and make changes. <button className={link} onClick={refresh}>Try again</button></Note>}
    {children}
    {choice && <ChangeDialog choice={choice} close={() => choose(undefined)} done={(site, message) => {
      choose(undefined); tell(message ?? "");
      if (site) openProperty(site);
    }} />}
  </Shared.Provider>;
}

export function AddSpace() {
  const { canEdit, choose } = useShared();
  return canEdit ? <button className={primary} onClick={() => choose({action:"add"})}>
    <Plus className="h-4 w-4" aria-hidden />Add a space
  </button> : null;
}

function CandidateActions({ candidate }: { candidate: SearchCandidate }) {
  const { data, choose, canEdit } = useShared();
  if (selected(candidate)) return <span>This is the school’s planned site.</span>;
  if (!canEdit) return null;
  const eligible = !data.candidates.some(selected) && candidate.status !== "Dropped";
  const hasAddress = candidate.street || (candidate.city && candidate.state);
  return <div className="flex flex-wrap items-center gap-x-5 gap-y-2">
    <button className={link} onClick={() => choose({action:"edit", candidate})}>Edit listing or status</button>
    {eligible && (hasAddress
      ? <button className={link} onClick={() => choose({action:"select", candidate})}>Review as planned site</button>
      : <span className="text-xs text-[#555]">Add a street or city and state before selecting this site.</span>)}
  </div>;
}

export function SharedListings() {
  const { data, refresh } = useShared();
  return <SearchSummary data={data} refresh={refresh} />;
}

// The analysis has a finite number of slots. The search never drops a
// Field Guide candidate just because all comparison rows are occupied.
export function AdditionalListings() {
  const { data } = useShared();
  const mapped = new Set(Object.values(data.links));
  const others = data.candidates.filter(c => !mapped.has(c.id));
  return others.length ? <div className="divide-y divide-[#d1e6e3] text-sm">
    <p className="py-2 text-[#555]">Additional spaces in this search have listing details only.</p>
    {others.map(c => <CandidateRow key={c.id} c={c}><CandidateActions candidate={c} /></CandidateRow>)}
  </div> : null;
}

export function SharedStatus({ site }: { site: string }) {
  const { data } = useShared();
  const c = data.candidates.find(x => x.id === data.links[site]);
  return c ? <>
    <span className="inline-block rounded-md bg-[#ebf5f4] px-2 text-xs text-[#005651]">{c.status}</span>
    {addressOf(c) && addressOf(c) !== c.name && <span className="mt-1 block break-words text-sm text-[#555]">{addressOf(c)}</span>}
  </> : null;
}

export function PropertyAddress({ address }: { address: string }) {
  return <Label label="Address or name"><span className="break-words text-sm">{address}</span></Label>;
}

export function SharedProperty({ site }: {site: string}) {
  const { data, refresh } = useShared();
  const candidate = data.candidates.find(c => c.id === data.links[site]);
  if (!candidate) return <Note tone="warn">This space is no longer in the current search. <button className={link} onClick={refresh}>Refresh</button></Note>;
  return <div className="rounded-lg bg-[#f1f8f7] px-4 pb-3 text-sm">
    <div className="flex flex-wrap items-center justify-between gap-3 py-3">
      <span className="break-words">{[candidate.status, addressOf(candidate)].filter(Boolean).join(" · ")}</span>
      <button className={link} onClick={refresh}>Refresh</button>
    </div>
    <CandidateActions candidate={candidate} />
  </div>;
}

const addressFields = [
  ["street", "Street", 300], ["city", "City", 120], ["state", "State", 40], ["postalCode", "ZIP code", 20],
] as const;

// Pin the window, candidate revision and school throughout review.
function ChangeDialog({ choice, close, done }: {
  choice: Choice; close: () => void; done: (site?: string, message?: string) => void;
}) {
  const { session, data, refresh } = useShared();
  const [windowId] = useState(data.window!.id);
  const { action } = choice;
  const candidate = choice.action === "add" ? undefined : choice.candidate;
  const [name, setName] = useState(candidate?.name || "");
  const [area, setArea] = useState("");
  const [rent, setRent] = useState("");
  const [status, setStatus] = useState<EditableStatus>(candidate && candidate.status !== "Selected" ? candidate.status : "Considering");
  const [preview, review] = useState<SearchPreview>();
  const [error, report] = useState("");
  const [busy, working] = useState(false);
  const [stale, expired] = useState(false);
  const duplicate = action !== "select" && data.candidates.some(c => c.id !== candidate?.id && normalized(c.name) === normalized(name));
  const titles = { add: "Add a space", edit: "Edit listing or status", select: "Review as planned site" };
  const description = action === "select"
    ? "Confirming creates the school’s planned location in Field Guide. It leaves your financial plan unchanged."
    : "Field Guide saves the name, address and status for your school and support team. Costs and notes stay in MyWildflower.";
  const submit = async (form: HTMLFormElement) => {
    if (busy || stale || duplicate) return;
    const values = new FormData(form);
    working(true); report("");
    try {
      if (preview) {
        const result = await api.confirmSearch(session.project!.id, preview.token);
        const fresh = await session.reload();
        done(fresh && action === "add" ? result.propertyId : undefined, fresh ? result.message : "Saved. Refresh to see the latest search.");
        return;
      }
      if (!await session.flush()) { report("Finish saving your changes before reviewing this listing."); return; }
      const current = session.current().project!;
      if (current.search.window?.id !== windowId) { expired(true); report("Your school’s search changed. Refresh before continuing."); return; }
      const base = { windowId, expectedVersion: current.version };
      const listing = { name:name.trim(), ...Object.fromEntries(addressFields.flatMap(([key]) => {
        const value = String(values.get(key) ?? "").trim();
        return value ? [[key,value]] : [];
      })) };
      let change: SearchChange;
      if (choice.action === "add") change = { ...base, action:"add", ...listing, sqft:area ? Number(area) : undefined, monthlyRent:rent ? Number(rent) : undefined };
      else {
        const ref = { candidateId:choice.candidate.id, revision:choice.candidate.revision };
        change = choice.action === "edit" ? { ...base, action:"edit", ...ref, ...listing, status } : { ...base, action:"select", ...ref };
      }
      review(await api.previewSearch(current.id, change));
    } catch (e) {
      // A used confirmation cannot be replayed if the response was lost.
      if (preview || (e instanceof ApiError && [403,409,410,503].includes(e.status))) expired(true);
      if (preview && (!(e instanceof ApiError) || e.status >= 500)) {
        report("We couldn’t verify the save. Refresh Our search to check the latest listing before trying again.");
      } else report(e instanceof Error ? e.message : "Could not reach Field Guide. Try again.");
    } finally { working(false); }
  };
  return <Dialog open onOpenChange={open => { if (!open && !busy) close(); }}>
    <DialogContent className="max-h-[88vh] w-[94vw] overflow-y-auto rounded-xl">
      <DialogTitle>{preview?.title ?? titles[action]}</DialogTitle>
      <DialogDescription className="whitespace-pre-line break-words">{preview?.description ?? description}</DialogDescription>
      <form autoComplete="off" className="space-y-4 text-sm" onSubmit={e => { e.preventDefault(); void submit(e.currentTarget); }}>
        <fieldset disabled={busy || stale || !!preview} hidden={!!preview} className="min-w-0 space-y-3">
          {candidate && action === "select" && <CandidateRow c={candidate} />}
          {action !== "select" && <>
            <label className="block font-medium">Street address or building name
              <input autoFocus required maxLength={200} className={field} value={name} onChange={e => setName(e.target.value)} />
            </label>
            {duplicate && <Note tone="warn">That address is already in Our search.</Note>}
            {action === "edit" && <label className="block">Status
              <select aria-label="Status" className={field} value={status} onChange={e => setStatus(e.target.value as EditableStatus)}>
                {sharedStatuses.map(item => <option key={item}>{item}</option>)}
              </select>
            </label>}
            <details open={action === "edit"}>
              <summary className={link}>Address details</summary>
              <div className="mt-2 grid gap-2 sm:grid-cols-2">
                {addressFields.map(([key,label,max]) => <label key={key}>{label}
                  <input name={key} className={field} maxLength={max} defaultValue={candidate?.[key] ?? ""} />
                </label>)}
              </div>
            </details>
            {action === "add" && <details><summary className={link}>I know the size or rent</summary>
              <div className="mt-2 grid gap-3 sm:grid-cols-2">
                <label>Rentable area (sq ft)<input type="number" min="1" max="1000000" className={field} value={area} onChange={e => setArea(e.target.value)} /></label>
                <label>Monthly base rent ($)<input type="number" min="0" max="1000000" step=".01" className={field} value={rent} onChange={e => setRent(e.target.value)} /></label>
              </div>
              {rent && !area && <p>Enter the area to convert rent to a yearly price per square foot.</p>}
            </details>}
          </>}
        </fieldset>
        {error && <div role="alert"><Note tone="bad">{error}</Note></div>}
        <div className="flex flex-wrap items-center gap-4">
          {stale ? <button type="button" className={primary} onClick={() => { refresh(); close(); }}>Refresh search</button> :
            <button className={primary} disabled={busy || duplicate || !name.trim() || (!!rent && !area)}>
              {busy ? "Working…" : preview?.confirmLabel ?? (action === "select" ? "Review location" : "Review listing")}
            </button>}
          {preview && !stale && <button type="button" disabled={busy} className={link} onClick={() => { review(undefined); report(""); }}>Back</button>}
        </div>
      </form>
    </DialogContent>
  </Dialog>;
}

// Only listing fields cross the school boundary. The comparisons and deal editors
// continue to use the project's versioned property keys, even when names change.
import { createContext, useContext, useEffect, useState, type ReactNode } from "react";
import { Plus } from "lucide-react";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { propertyId, propertyIndex } from "@shared/facilities/property";
import { sharedStatuses, type EditableStatus, type SearchCandidate, type SearchChange, type SearchPreview, type SharedSearch } from "@shared/facilities/sharedSearch";
import { api, ApiError } from "./api";
import { Label, Note, TextField } from "./ui";
import type { useProject } from "./useProject";

const primary = "inline-flex items-center gap-1 rounded-md bg-[#007E77] px-4 py-2 text-sm font-semibold text-white hover:bg-[#00645e] disabled:opacity-50";
const link = "text-left text-sm font-semibold text-[#007E77] hover:underline disabled:opacity-50";
const field = "mt-1 w-full min-w-0 rounded-md border border-[#d6d6d6] bg-white px-3 py-2 text-sm";
const addressOf = (c: SearchCandidate) => [c.street, c.city, c.state, c.postalCode].filter(Boolean).join(", ");
const selected = (c: SearchCandidate) => c.status === "Selected" || !!c.selectedLocationId;
const wrongWindow = (s?: SharedSearch) => !!s?.linkedWindowId && s.linkedWindowId !== s.window?.id;
const normalized = (v: string) => v.trim().toLowerCase().replace(/\s+/g, " ");

type Session = ReturnType<typeof useProject>;
type Choice =
  | { action: "open" }
  | { action: "add"; site?: string }
  | { action: "link"; candidate: SearchCandidate; site?: string }
  | { action: "edit" | "select"; candidate: SearchCandidate };

function useSearch(schoolKey: string | null, projectId?: string) {
  const [count, update] = useState(0);
  const [data, save] = useState<SharedSearch>();
  const [error, report] = useState("");
  const [loading, wait] = useState(!!schoolKey);
  useEffect(() => {
    let active = true;
    save(undefined); report(""); wait(!!schoolKey);
    if (!schoolKey) return;
    api.sharedSearch(schoolKey, projectId).then(result => {
      if (active) save(result);
    }, e => {
      if (active) report(e instanceof ApiError ? e.message : "Field Guide is unavailable.");
    }).finally(() => { if (active) wait(false); });
    return () => { active = false; };
  }, [schoolKey, projectId, count]);
  return { data, error, loading, refresh: () => update(n => n + 1) };
}

type Context = ReturnType<typeof useSearch> & { session: Session; choose: (choice: Choice) => void; canShare: boolean };
const Shared = createContext<Context | null>(null);
const useShared = () => useContext(Shared)!;

export function SharedSearchProvider({ session, openProperty, children }: {
  session: Session; openProperty: (site: string) => void; children: ReactNode;
}) {
  const p = session.project!;
  const search = useSearch(p.sample || p.archived ? null : p.schoolKey, p.id);
  const [choice, choose] = useState<Choice>();
  const [notice, tell] = useState<string>();
  const canShare = !!search.data?.canEdit && session.canEdit && !wrongWindow(search.data);
  return <Shared.Provider value={{ ...search, session, choose, canShare }}>
    {notice && <div role="status" className="mb-3 flex items-center justify-between gap-3 rounded-md bg-[#e5f5f3] px-4 py-2 text-sm">
      {notice}<button className={link} onClick={() => tell("")}>Dismiss</button></div>}
    {children}
    {choice && <ChangeDialog choice={choice} close={() => choose(undefined)} done={(site, message) => {
      choose(undefined); tell(message);
      if (site) openProperty(site);
    }} />}
  </Shared.Provider>;
}

function SearchSummary({ data, error, loading, refresh }: ReturnType<typeof useSearch>) {
  if (loading) return <p role="status" className="py-2 text-sm">Checking the school’s search…</p>;
  if (error) return <Note tone="warn">{error} <button className={link} onClick={refresh}>Try again</button></Note>;
  if (!data) return null;
  if (wrongWindow(data)) return <Note tone="warn">This project belongs to an earlier search. Use All projects to start a new project for the current search. Your earlier work stays here.</Note>;
  const w = data.window;
  const path = w?.pursuingLease && w.pursuingPurchase ? "Lease or purchase" : w?.pursuingPurchase ? "Purchase" : w?.pursuingLease ? "Lease" : null;
  return <div className="flex flex-wrap items-center justify-between gap-2 pb-2 text-sm text-[#555]">
    <span>{w ? ["Shared with Field Guide", ...w.geographies, path, w.openedOn && "Started " + new Date(w.openedOn + "T12:00:00").toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" })].filter(Boolean).join(" · ")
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

export function BeforeSearch({ schoolKey }: { schoolKey: string }) {
  const search = useSearch(schoolKey);
  return <>
    <SearchSummary {...search} />
    {search.data?.candidates.map(c => <CandidateRow key={c.id} c={c} />)}
    <p className="text-sm">{search.data?.window
      ? "Choose Start our search to compare these spaces or add another. Your costs and notes stay in MyWildflower."
      : "Choose Start our search to add your first address. You can enter the size and rent later."}</p>
  </>;
}

export function AddSpace() {
  const { session, choose, loading } = useShared();
  return session.canEdit ? <button className={primary} disabled={loading} onClick={() => choose({action:"add"})}>
    <Plus className="h-4 w-4" aria-hidden />Add a space
  </button> : null;
}

export function SharedListings() {
  const ctx = useShared();
  const { data, canShare, choose } = ctx;
  const linked = new Set(Object.values(data?.links ?? {}));
  const available = data?.candidates.filter(c => !linked.has(c.id)) ?? [];
  return <div className="text-sm">
    <SearchSummary {...ctx} />
    {canShare && !data?.window && <button className={link} onClick={() => choose({action:"open"})}>Start a shared search</button>}
    {!!available.length && !wrongWindow(data) && <div className="my-2 divide-y divide-[#d1e6e3] rounded-lg bg-[#f1f8f7] px-4">
      {available.map(c => <CandidateRow key={c.id} c={c}>
        {canShare && <button className={link} onClick={() => choose({action:"link", candidate:c})}>Add to project</button>}
      </CandidateRow>)}
    </div>}
  </div>;
}

export function SharedStatus({ site, name }: { site: string; name: string }) {
  const { data } = useShared();
  if (!data || wrongWindow(data)) return null;
  const c = data.candidates.find(x => x.id === data.links[site]);
  return <>
    <span className="inline-block rounded-md bg-[#ebf5f4] px-2 text-xs text-[#005651]">
      {c?.status ?? (data.links[site] ? "Unavailable" : "Project only")}
    </span>
    {c && c.name !== name && <span className="mt-1 block break-words text-sm text-[#005651]">Now called {c.name} in Field Guide</span>}
  </>;
}

export function PropertyAddress({ index, address }: { index: number; address: string }) {
  const ctx = useContext(Shared);
  const site = ctx && propertyId(ctx.session.state!, index);
  return site && (ctx.data?.links[site] || ctx.session.project?.linkedPropertyIds?.includes(site))
    ? <Label label="Address or name"><span className="break-words text-sm">{address}</span></Label>
    : <TextField path={`spaces.${index}.address`} value={address} label="Address or name" />;
}

export function SharedProperty({ site }: {site: string}) {
  const ctx = useShared();
  const { data, session, choose, canShare } = ctx;
  if (!data || wrongWindow(data)) return <SearchSummary {...ctx} />;
  const candidate = data.candidates.find(c => c.id === data.links[site]);
  if (!candidate && (data.links[site] || session.project?.linkedPropertyIds?.includes(site))) return <Note tone="warn">
    This listing is no longer available in the shared search. <button className={link} onClick={ctx.refresh}>Refresh</button>
  </Note>;
  if (!candidate) return <div className="text-sm text-[#555]">Only in this project. {canShare &&
    <button className={link} onClick={() => choose({action:"add", site})}>Share or match in Field Guide</button>}</div>;
  const oldName = session.state!.spaces[propertyIndex(session.state!,site)]?.address;
  const eligible = !data.candidates.some(selected) && candidate.status !== "Dropped";
  const hasAddress = candidate.street || (candidate.city && candidate.state);
  return <div className="rounded-lg bg-[#f1f8f7] px-4 pb-3 text-sm">
    <CandidateRow c={candidate}><button className={link} onClick={ctx.refresh}>Refresh</button></CandidateRow>
    <div className="flex flex-wrap items-center gap-x-5 gap-y-2">
      {canShare && oldName !== candidate.name &&
        <button className={link} onClick={() => choose({action:"link", candidate, site})}>Use this name and keep my notes</button>}
      {canShare && !selected(candidate) &&
        <button className={link} onClick={() => choose({action:"edit", candidate})}>Edit listing or status</button>}
      {canShare && eligible && (hasAddress
        ? <button className={link} onClick={() => choose({action:"select", candidate})}>Review as planned site</button>
        : <span className="text-xs text-[#555]">Add a street or city and state before selecting this site.</span>)}
      {selected(candidate) && <span>This is the school’s planned site.</span>}
    </div>
  </div>;
}

const addressFields = [
  ["street", "Street", 300], ["city", "City", 120], ["state", "State", 40], ["postalCode", "ZIP code", 20],
] as const;

// Pin the window, candidate revision and existing local site throughout review.
// A stale response must never silently apply this form to another search.
function ChangeDialog({ choice, close, done }: {
  choice: Choice; close: () => void; done: (site?: string, message?: string) => void;
}) {
  const ctx = useShared();
  const { session } = ctx;
  const [data] = useState(ctx.data);
  const [shared, share] = useState(ctx.canShare);
  const initial = "candidate" in choice ? choice.candidate : undefined;
  const [site, pickSite] = useState("site" in choice ? choice.site ?? "" : "");
  const state = session.state!;
  const index = site ? propertyIndex(state,site) : state.spaces.findIndex(s => !s.address);
  const original = site && state.spaces[index]?.address;
  const [match, pickMatch] = useState("");
  const candidate = initial ?? data?.candidates.find(c => c.id === match);
  const [name, setName] = useState(original || initial?.name || "");
  const [area, setArea] = useState("");
  const [rent, setRent] = useState("");
  const [status, setStatus] = useState<EditableStatus>(initial && initial.status !== "Selected" ? initial.status : "Considering");
  const [preview, review] = useState<SearchPreview>();
  const [error, report] = useState("");
  const [busy, working] = useState(false);
  const [stale, expired] = useState(false);
  const action = match ? "link" : choice.action;
  const newSpace = choice.action === "add" && !choice.site;
  const needsSlot = action === "add" || action === "link";
  const full = needsSlot && index < 0;
  const fields = action === "add" || action === "edit";
  const duplicate = action === "add" && state.spaces.some((sp, i) => i !== index && !!name.trim() && normalized(sp.address) === normalized(name));
  const attached = new Set(Object.values(data?.links ?? {}));
  const options = data?.candidates.filter(c => !attached.has(c.id)) ?? [];
  const local = state.spaces.flatMap((sp,i) => {
    const id = propertyId(state,i);
    return sp.address && !data?.links[id] ? [{id, name:sp.address}] : [];
  });
  const titles = { add: newSpace ? "Add a space" : "Share a space", open: "Start a shared search", edit: "Edit listing or status",
    link: "Use this listing", select: "Review as planned site" };
  const description = !shared ? "This space stays in your MyWildflower project." :
    action === "select" ? "Confirming creates the school’s planned location in Field Guide. It leaves your financial plan unchanged." :
    action === "link" ? "Use the Field Guide listing in this project. Existing work on the matching space stays here." :
    action === "open" ? "Start a lease search today with your Wildflower team. Existing spaces stay in this project until you share them." :
    "Your Wildflower team sees the name, address and status. Costs and notes stay in MyWildflower.";
  const submit = async (form: HTMLFormElement) => {
    if (busy || stale || full || duplicate) return;
    const values = new FormData(form);
    working(true); report("");
    try {
      if (preview) {
        const result = await api.confirmSearch(session.project!.id, preview.token);
        const fresh = await session.reload();
        ctx.refresh();
        done(fresh && needsSlot ? result.propertyId : undefined, fresh ? result.message : "Saved. Refresh this project to see the change.");
        return;
      }
      if (!shared) {
        const siteKey = propertyId(state, index);
        session.set([{path:`spaces.${index}.address`, value:name.trim()},
          ...(area ? [{path:`spaces.${index}.sqft`, value:Number(area)}] : []),
          ...(rent ? [{path:`spaces.${index}.askingRent`, value:Number(rent) * 12 / Number(area)}] : [])]);
        if (session.current().state?.spaces[index].address === name.trim()) done(siteKey);
        else report("Check the listing and try again.");
        return;
      }
      if (!await session.flush()) { report("Finish saving changes to your project before reviewing this listing."); return; }
      const current = session.current();
      if (needsSlot && (propertyId(current.state!, index) !== propertyId(state, index) || current.state!.spaces[index].address !== state.spaces[index].address)) {
        expired(true); report("This space changed. Refresh your project and try again."); return;
      }
      const base = { windowId:data?.window?.id ?? null, expectedVersion:current.project!.version };
      const ref = () => ({ candidateId:candidate!.id, revision:candidate!.revision });
      const listing = { name:name.trim(), ...Object.fromEntries(addressFields.flatMap(([key]) => {
        const value = String(values.get(key) ?? "").trim();
        return value ? [[key,value]] : [];
      })) };
      let change: SearchChange;
      switch (action) {
        case "add": change = { ...base, action, ...listing, propertyId:site || undefined, sqft:area ? Number(area) : undefined, monthlyRent:rent ? Number(rent) : undefined }; break;
        case "open": change = { ...base, action }; break;
        case "link": change = { ...base, action, ...ref(), propertyId:site || undefined }; break;
        case "edit": change = { ...base, action, ...ref(), ...listing, status }; break;
        case "select": change = { ...base, action, ...ref() }; break;
      }
      review(await api.previewSearch(session.project!.id, change));
    } catch (e) {
      // The one-use confirmation can be spent even if the browser never receives
      // the result. Read the current search before offering another review.
      if (preview || (e instanceof ApiError && [403,409,410].includes(e.status))) expired(true);
      if (preview && (!(e instanceof ApiError) || e.status >= 500)) {
        report("We couldn’t verify the save. Refresh Our search before retrying. If your listing appears, use Add to project to match it to your space.");
      } else report(e instanceof Error ? e.message : "Could not reach Field Guide. Try again.");
    } finally { working(false); }
  };
  return <Dialog open onOpenChange={open => { if (!open && !busy) close(); }}>
    <DialogContent className="max-h-[88vh] w-[94vw] overflow-y-auto rounded-xl">
      <DialogTitle>{preview?.title ?? titles[action]}</DialogTitle>
      <DialogDescription className="whitespace-pre-line break-words">{preview?.description ?? description}</DialogDescription>
      <form className="space-y-4 text-sm" onSubmit={e => { e.preventDefault(); void submit(e.currentTarget); }}>
        <fieldset disabled={busy || stale || !!preview} hidden={!!preview} className="min-w-0 space-y-3">
          {choice.action === "link" && !choice.site && !!local.length && <label className="block">Compare in this project
            <select className={field} value={site} onChange={e => pickSite(e.target.value)}>
              <option value="">Add a new space</option>
              {local.map(s => <option key={s.id} value={s.id}>Match with {s.name}</option>)}
            </select>
          </label>}
          {choice.action === "add" && choice.site && !!options.length && <label className="block">Field Guide listing
            <select className={field} value={match} onChange={e => pickMatch(e.target.value)}>
              <option value="">Share as a new listing</option>
              {options.map(c => <option key={c.id} value={c.id}>{c.name} · {addressOf(c) || c.status}</option>)}
            </select>
          </label>}
          {candidate && action !== "edit" && <CandidateRow c={candidate} />}
          {site && action === "link" && original && candidate?.name !== original &&
            <p>In this project, “{original}” will be renamed “{candidate?.name}”.</p>}
          {full && <Note tone="warn">This project has used all available spaces. Your saved work is safe.</Note>}
          {fields && !full && <>
            <label className="block font-medium">Street address or building name
              <input autoFocus required maxLength={shared ? 200 : 240} className={field} value={name} onChange={e => setName(e.target.value)} />
            </label>
            {duplicate && <Note tone="warn">That address is already in Our search.</Note>}
            {shared && <>
              {action === "edit" && <label className="block">Status
                <select aria-label="Status" className={field} value={status} onChange={e => setStatus(e.target.value as EditableStatus)}>
                  {sharedStatuses.map(item => <option key={item}>{item}</option>)}
                </select>
              </label>}
              <details open={action === "edit"}>
                <summary className={link}>Address details</summary>
                <div className="mt-2 grid gap-2 sm:grid-cols-2">
                  {addressFields.map(([key,label,max]) => <label key={key}>{label}
                    <input name={key} className={field} maxLength={max} defaultValue={initial?.[key] ?? ""} />
                  </label>)}
                </div>
              </details>
              {!data?.window && <p>This will also open the school’s lease search in Field Guide today.</p>}
            </>}
            {newSpace && <details><summary className={link}>I know the size or rent</summary>
              <div className="mt-2 grid gap-3 sm:grid-cols-2">
                <label>Rentable area (sq ft)<input type="number" min="1" max="1000000" className={field} value={area} onChange={e => setArea(e.target.value)} /></label>
                <label>Monthly base rent ($)<input type="number" min="0" max="1000000" step=".01" className={field} value={rent} onChange={e => setRent(e.target.value)} /></label>
              </div>
              {rent && !area && <p>Enter the area to convert rent to a yearly price per square foot.</p>}
            </details>}
            {newSpace && ctx.canShare && <label className="flex items-center gap-2"><input type="checkbox" checked={shared} onChange={e => share(e.target.checked)} />Share listing with Field Guide</label>}
          </>}
        </fieldset>
        {error && <div role="alert"><Note tone="bad">{error}</Note></div>}
        <div className="flex flex-wrap items-center gap-4">
          {stale ? <button type="button" className={primary} onClick={() => { ctx.refresh(); void session.reload(); close(); }}>Refresh search</button> :
            <button className={primary} disabled={busy || full || duplicate || (fields && !name.trim()) || (!!rent && !area)}>
              {busy ? "Working…" : preview?.confirmLabel ?? (action === "open" ? "Review search" : shared ? "Review listing" : "Add to search")}
            </button>}
          {preview && !stale && <button type="button" disabled={busy} className={link} onClick={() => { review(undefined); report(""); }}>Back</button>}
        </div>
      </form>
    </DialogContent>
  </Dialog>;
}

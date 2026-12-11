// Building blocks for the board pages: the page frame, loading, inputs that save on blur, checks.
import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from "react";
import { Link } from "wouter";
import { FeedbackButton } from "@/facilities/FeedbackButton";
import { Badge, Note } from "@/facilities/ui";
import { api, type Check, type Guidance } from "./api";

export const shell = "min-h-screen bg-[#f4f6f2] text-[#294844]";
export const btn = "rounded-md bg-[#137070] px-4 py-2 text-sm font-semibold text-[#fffdf8] hover:bg-[#0f5b5b] disabled:opacity-50";
export const btn2 = "rounded-md border border-[#cbdad4] bg-white px-3 py-1.5 text-sm font-semibold text-[#137070] hover:bg-[#f4f6f2] disabled:opacity-50";
export const link = "text-[#137070] hover:underline";
export const input = "w-full rounded-md border border-[#cbdad4] bg-white px-2.5 py-1.5 text-sm text-[#294844] focus:outline-none focus:ring-2 focus:ring-[#137070]/40 disabled:bg-[#f4f6f2]";
export const muted = "text-sm text-[#566c66]";

export function TopBar({ children }: { children?: ReactNode }) {
  const [me, setMe] = useState<{ email: string; isStaff: boolean } | null>(null);
  useEffect(() => { api.me().then(setMe).catch(() => {}); }, []);
  return (
    <header className="border-b border-[#cbdad4] bg-white">
      <div className="mx-auto flex max-w-6xl items-center justify-between gap-4 px-4 py-3">
        <Link href="/board" className="font-serif text-xl text-[#137070]">Wildflower Board</Link>
        <div className="flex items-center gap-4 text-sm">{children}{me ? <span className="hidden text-[#566c66] sm:inline">{me.email}{me.isStaff ? " · staff" : ""}</span> : null}<FeedbackButton source="board" /><a className={link} href="/api/logout">Sign out</a></div>
      </div>
    </header>
  );
}

/** Load data, with a reload function; errors are shown by the caller. */
export function useLoad<T>(fn: () => Promise<T>, deps: unknown[]) {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState<string | null>(null);
  const load = useCallback(() => { fn().then((d) => { setData(d); setError(null); }).catch((e) => setError(e.message)); }, deps); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(load, [load]);
  return { data, error, reload: load, setData };
}

/** Run an action, show its error, then reload. */
export function useAct(reload: () => void) {
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const act = useCallback(async (fn: () => Promise<unknown>, after?: () => void) => {
    setBusy(true); setError(null);
    try { await fn(); reload(); after?.(); } catch (e: any) { setError(e.message); } finally { setBusy(false); }
  }, [reload]);
  return { act, error, busy, clear: () => setError(null) };
}

export const GuidanceCtx = createContext<Guidance | null>(null);
export const useGuidance = () => useContext(GuidanceCtx);

/** A link to the Library resource a step comes from. */
export function Source({ k }: { k?: string | null }) {
  const g = useGuidance();
  const s = k ? g?.sources[k] : null;
  if (!s) return null;
  return <a className="text-xs text-[#137070] underline" href={s.path} target="_blank" rel="noreferrer">{s.title}</a>;
}

export function Checks({ checks, empty }: { checks: Check[]; empty?: string }) {
  if (!checks.length) return empty ? <p className={muted}>{empty}</p> : null;
  return (
    <ul className="space-y-2">
      {checks.map((c) => (
        <li key={c.key}><Note tone={c.tone === "good" ? "good" : c.tone}><span>{c.text}</span>{c.source ? <span className="ml-2"><Source k={c.source} /></span> : null}</Note></li>
      ))}
    </ul>
  );
}

export function Err({ msg, onClose }: { msg: string | null; onClose?: () => void }) {
  if (!msg) return null;
  return <div className="flex items-start justify-between gap-3"><Note tone="bad">{msg}</Note>{onClose ? <button className="text-xs text-[#566c66]" onClick={onClose}>Dismiss</button> : null}</div>;
}

/** A text input that saves when you leave it (or press Enter, for one line). */
export function Text({ value, onSave, disabled, multiline, rows = 3, type = "text", placeholder, className }: {
  value: string | null | undefined; onSave: (v: string) => void; disabled?: boolean; multiline?: boolean; rows?: number; type?: string; placeholder?: string; className?: string;
}) {
  const [v, setV] = useState(value ?? "");
  useEffect(() => setV(value ?? ""), [value]);
  const commit = () => { if (v !== (value ?? "")) onSave(v); };
  return multiline
    ? <textarea rows={rows} disabled={disabled} className={`${input} ${className ?? ""}`} value={v} placeholder={placeholder} onChange={(e) => setV(e.target.value)} onBlur={commit} />
    : <input type={type} disabled={disabled} className={`${input} ${className ?? ""}`} value={v} placeholder={placeholder} onChange={(e) => setV(e.target.value)} onBlur={commit} onKeyDown={(e) => { if (e.key === "Enter") (e.target as HTMLInputElement).blur(); }} />;
}
export function Num({ value, onSave, disabled, min = 0, max = 600 }: { value: number | null; onSave: (v: number | null) => void; disabled?: boolean; min?: number; max?: number }) {
  return <span className="block w-20 shrink-0"><Text type="number" value={value === null || value === undefined ? "" : String(value)} disabled={disabled} onSave={(t) => onSave(t === "" ? null : Math.max(min, Math.min(max, Math.round(Number(t)))))} /></span>;
}
export function Field({ label, help, children }: { label: string; help?: ReactNode; children: ReactNode }) {
  return (
    <label className="block">
      <span className="mb-1 block text-xs font-semibold uppercase tracking-wide text-[#566c66]">{label}</span>
      {children}
      {help ? <span className="mt-1 block text-xs leading-snug text-[#566c66]">{help}</span> : null}
    </label>
  );
}
export function Select<T extends string>({ value, options, onChange, disabled, blank }: { value: T | null | undefined; options: readonly (readonly [T, string])[]; onChange: (v: T | null) => void; disabled?: boolean; blank?: string }) {
  return (
    <select disabled={disabled} className={input} value={value ?? ""} onChange={(e) => onChange((e.target.value || null) as T | null)}>
      {blank !== undefined ? <option value="">{blank}</option> : null}
      {options.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
    </select>
  );
}

export const OFFICER_LABEL: Record<string, string> = { chair: "Chair", vice_chair: "Vice chair", secretary: "Secretary", treasurer: "Treasurer" };
export const KIND_LABEL: Record<string, string> = { director: "Director", teacher_leader: "Teacher leader", advisor: "Advisor (not voting)" };
export const SECTION_LABEL: Record<string, string> = { opening: "Opening", consent: "Consent agenda", report: "Report", discussion: "Discussion", decision: "Decision", closing: "Closing" };
export const RSVP_LABEL: Record<string, string> = { yes: "Coming", no: "Can't come", maybe: "Maybe" };
export const ATTEND_LABEL: Record<string, string> = { present: "Present", remote: "Remote", absent: "Absent" };

export function fmtDate(d: string | null | undefined, opts: Intl.DateTimeFormatOptions = { month: "short", day: "numeric", year: "numeric" }) {
  if (!d) return "–";
  return new Date(`${d}T12:00:00Z`).toLocaleDateString("en-US", { ...opts, timeZone: "UTC" });
}
export function fmtTime(t: string | null | undefined) {
  if (!t) return "";
  const [h, m] = t.split(":").map(Number);
  return new Date(Date.UTC(2000, 0, 1, h, m)).toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit", timeZone: "UTC" });
}
export const todayIso = () => new Date().toLocaleDateString("en-CA");
export const pct = (x: number | null) => (x === null ? "–" : `${Math.round(x * 100)}%`);
export { Badge, Note };

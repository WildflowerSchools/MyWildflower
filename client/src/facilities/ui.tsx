// Small building blocks for the toolkit screens: fields bound to a path, results, notes.
// Every field writes through set({ path, value }); nothing here computes a toolkit number.
import { createContext, useContext, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import type { Change } from "@shared/facilities/changes";
import type { StepKey } from "@shared/facilities/steps";
import { aiConfirm, aiMark } from "@shared/facilities/aiMarks";
import type { FacilitiesState } from "@shared/facilities/model";

export interface Ctx { set: (c: Change | Change[]) => void; canEdit: boolean }
export const EditCtx = createContext<Ctx>({ set: () => {}, canEdit: false });
/** The project a step belongs to, for the parts that keep their own records (letters, uploads, questions). goTo opens another tab. */
export interface ProjectInfo { reload?: () => Promise<unknown>; id: string; propertyId?: string; propertyIndex?: number; propertyVersion?: number; role: string; shareWithWildflower: boolean; onShared: () => void; goTo?: (step: StepKey) => void }
export const ProjectCtx = createContext<ProjectInfo>({ id: "", role: "viewer", shareWithWildflower: false, onShared: () => {} });

/** A link to another tab of the same project. */
export function TabLink({ to, children }: { to: StepKey; children: ReactNode }) {
  const { goTo } = useContext(ProjectCtx);
  if (!goTo) return <>{children}</>;
  return <button type="button" className="font-semibold text-[#007E77] underline hover:text-[#005651]" onClick={() => goTo(to)}>{children}</button>;
}
const useEdit = () => useContext(EditCtx);

// ---------- "AI · please confirm" ----------
/** The project's AI marks (state.ai), so any field can show its tag. */
export const AiCtx = createContext<FacilitiesState["ai"] | null>(null);

/**
 * The one tag for anything the AI produced. With `path` (a toolkit field the AI filled), it carries the
 * "I checked this" box, kept per field. Without it (an answer, a review, a city guide) it is the tag alone.
 * `source` says where the value came from; `check` says what to check it against.
 */
export function AiTag({ path, source, check }: { path?: string; source?: string; check?: string }) {
  const ai = useContext(AiCtx);
  const { set, canEdit } = useEdit();
  const mark = path ? aiMark(ai ? { ai } : null, path) : null;
  const confirmed = !!mark?.confirmed;
  const from = mark?.source ?? source;
  return (
    <span className="mt-1 inline-flex flex-wrap items-center gap-x-2 gap-y-1 text-xs">
      <span className={`inline-flex items-center rounded-full border px-2 py-0.5 font-semibold ${confirmed ? "border-[#7AD1CC] bg-[#E0F4F3] text-[#005651]" : "border-[#f0d58a] bg-[#fdf3d7] text-[#7a5a00]"}`} title="Made by AI. AI can be wrong: check it before you rely on it.">AI · {confirmed ? "confirmed" : "please confirm"}</span>
      {mark ? <label className="inline-flex items-center gap-1 text-[#1A1A1A]"><input type="checkbox" disabled={!canEdit} checked={confirmed} onChange={(e) => set(aiConfirm(mark.path, e.target.checked))} />I checked this</label> : null}
      {from ? <span className="text-[#6B6B6B]">From {from}{check ? `. ${check}` : ""}</span> : check ? <span className="text-[#6B6B6B]">{check}</span> : null}
    </span>
  );
}

/** A field with its AI tag under it, when the AI filled it. */
function WithAi({ path, children }: { path: string; children: ReactNode }) {
  const ai = useContext(AiCtx);
  if (!aiMark(ai ? { ai } : null, path)) return <>{children}</>;
  return <div>{children}<AiTag path={path} /></div>;
}

export const money = (x: number | null | undefined, d = 0) => (x === null || x === undefined || !Number.isFinite(x) ? "–" : `${x < 0 ? "-" : ""}$${Math.abs(x).toLocaleString("en-US", { minimumFractionDigits: d, maximumFractionDigits: d })}`);
export const pct = (x: number | null | undefined, d = 1) => (x === null || x === undefined || !Number.isFinite(x) ? "–" : `${(x * 100).toFixed(d)}%`);
export const num = (x: number | null | undefined) => (x === null || x === undefined || !Number.isFinite(x) ? "–" : Math.round(x).toLocaleString("en-US"));

const inputCls = "w-full rounded-md border border-[#EAEAEA] bg-[#fffbe8] px-2.5 py-1.5 text-sm text-[#1A1A1A] focus:outline-none focus:ring-2 focus:ring-[#007E77]/40 disabled:bg-white disabled:text-[#1A1A1A] disabled:border-transparent";

export function Label({ label, help, children }: { label: string; help?: string; children: ReactNode }) {
  return (
    <label className="block">
      <span className="mb-1 block text-xs font-semibold uppercase tracking-wide text-[#6B6B6B]">{label}</span>
      {children}
      {help ? <span className="mt-1 block text-xs leading-snug text-[#6B6B6B]">{help}</span> : null}
    </label>
  );
}

/** A number field. Type freely; it saves when you leave the field or press Enter. kind formats display. */
export function NumField({ path, value, label, help, kind = "num", placeholder }: { path: string; value: number | null; label?: string; help?: string; kind?: "num" | "money" | "pct"; placeholder?: string }) {
  const { set, canEdit } = useEdit();
  const shown = value === null ? "" : kind === "pct" ? String(+(value * 100).toFixed(4)) : String(value);
  const [text, setText] = useState(shown);
  useEffect(() => setText(shown), [shown]);
  const commit = () => {
    const t = text.replace(/[$,%\s]/g, "");
    if (t === "") { if (value !== null) set({ path, value: null }); return; }
    const n = Number(t);
    if (!Number.isFinite(n)) { setText(shown); return; }
    const v = kind === "pct" ? n / 100 : n;
    if (v !== value) set({ path, value: v });
  };
  const input = (
    <div className="relative">
      {kind === "money" ? <span className="pointer-events-none absolute left-2.5 top-1.5 text-sm text-[#6B6B6B]">$</span> : null}
      <input inputMode="decimal" disabled={!canEdit} className={`${inputCls} ${kind === "money" ? "pl-5" : ""} ${kind === "pct" ? "pr-6" : ""}`} value={text} placeholder={placeholder}
        onChange={(e) => setText(e.target.value)} onBlur={commit} onKeyDown={(e) => { if (e.key === "Enter") (e.target as HTMLInputElement).blur(); }} />
      {kind === "pct" ? <span className="pointer-events-none absolute right-2.5 top-1.5 text-sm text-[#6B6B6B]">%</span> : null}
    </div>
  );
  return <WithAi path={path}>{label ? <Label label={label} help={help}>{input}</Label> : input}</WithAi>;
}

/** A text box that is as tall as what is in it (or its placeholder), and wraps long lines. */
export function GrowingText({ minRows = 1, className, ...props }: { minRows?: number; autoComplete?: string; className?: string; value: string; placeholder?: string; disabled?: boolean; onChange?: (e: any) => void; onBlur?: () => void; onKeyDown?: (e: any) => void }) {
  const ref = useRef<HTMLTextAreaElement>(null);
  const fit = () => {
    const el = ref.current;
    if (!el) return;
    el.style.height = "auto";
    // With nothing typed, make room for the whole placeholder (the toolkit's suggested wording).
    const empty = !props.value && props.placeholder;
    if (empty) el.value = props.placeholder!;
    el.style.height = `${el.scrollHeight + 2}px`;
    if (empty) el.value = "";
  };
  useLayoutEffect(fit, [props.value, props.placeholder]);
  useEffect(() => { window.addEventListener("resize", fit); return () => window.removeEventListener("resize", fit); });
  return <textarea ref={ref} rows={minRows} {...props} className={`${className ?? ""} block resize-none overflow-hidden whitespace-pre-wrap break-words`} />;
}

export function TextField({ path, value, label, help, multiline, type = "text", placeholder }: { path: string; value: string; label?: string; help?: string; multiline?: boolean; type?: "text" | "date" | "url"; placeholder?: string }) {
  const { set, canEdit } = useEdit();
  const [text, setText] = useState(value);
  useEffect(() => setText(value), [value]);
  const commit = () => {
    // An empty address retires a whole property on the server. Clearing a field is not that action.
    if (/^spaces\.\d+\.address$/.test(path) && !text.trim()) { setText(value); return; }
    if (text !== value) set({ path, value: text });
  };
  const props = { disabled: !canEdit, className: inputCls, value: text, placeholder, onChange: (e: any) => setText(e.target.value), onBlur: commit };
  // Text grows to fit and wraps, so nothing typed is cut off. Dates and links keep the browser's own field.
  const input = type === "text"
    ? <GrowingText {...props} minRows={multiline ? 2 : 1} onKeyDown={multiline ? undefined : (e: any) => { if (e.key === "Enter") { e.preventDefault(); e.target.blur(); } }} />
    : <input type={type} {...props} onKeyDown={(e) => { if (e.key === "Enter") (e.target as HTMLInputElement).blur(); }} />;
  return <WithAi path={path}>{label ? <Label label={label} help={help}>{input}</Label> : input}</WithAi>;
}

export function SelectField({ path, value, options, label, help }: { path: string; value: string; options: readonly string[]; label?: string; help?: string }) {
  const { set, canEdit } = useEdit();
  const input = (
    <select disabled={!canEdit} className={inputCls} value={value} onChange={(e) => set({ path, value: e.target.value })}>
      <option value="">—</option>
      {options.map((o) => <option key={o} value={o}>{o}</option>)}
    </select>
  );
  return <WithAi path={path}>{label ? <Label label={label} help={help}>{input}</Label> : input}</WithAi>;
}

const TONES: Record<string, string> = {
  good: "bg-[#E0F4F3] text-[#005651] border-[#7AD1CC]",
  warn: "bg-[#fdf3d7] text-[#7a5a00] border-[#f0d58a]",
  bad: "bg-[#fbe4e1] text-[#8a2a1f] border-[#efb3aa]",
  plain: "bg-[#F7F7F7] text-[#1A1A1A] border-[#EAEAEA]",
};
export function toneOf(result: string | null | undefined): keyof typeof TONES {
  if (!result) return "plain";
  if (/^(Go|Visit|Fits|Ready for an offer|Within the guideline|OK)$/.test(result)) return "good";
  if (/^(Stop|Skip|Too small|Over|Above the guideline|Above guideline|Not zoned|Problem)$/.test(result)) return "bad";
  return "warn";
}
export function Badge({ children, tone }: { children: ReactNode; tone?: keyof typeof TONES }) {
  const t = tone ?? toneOf(typeof children === "string" ? children : null);
  return <span className={`inline-block rounded-full border px-2.5 py-0.5 text-xs font-semibold ${TONES[t]}`}>{children}</span>;
}

/** A result. `source` says where the number came from (for example "Estimate"), under the number. */
export function Stat({ label, value, help, big, source }: { label: string; value: ReactNode; help?: string; big?: boolean; source?: ReactNode }) {
  return (
    <div className="rounded-lg border border-[#EAEAEA] bg-white p-3" title={help}>
      <div className="text-xs font-semibold uppercase tracking-wide text-[#6B6B6B]">{label}</div>
      <div className={`${big ? "text-2xl" : "text-lg"} mt-1 font-semibold text-[#007E77]`}>{value}</div>
      {source ? <div className="mt-0.5 text-xs font-semibold text-[#1A1A1A]">{source}</div> : null}
      {help ? <div className="mt-1 text-xs leading-snug text-[#6B6B6B]">{help}</div> : null}
    </div>
  );
}

export function Card({ title, children, intro, right }: { title?: string; intro?: ReactNode; children?: ReactNode; right?: ReactNode }) {
  return (
    <section className="rounded-xl border border-[#EAEAEA] bg-white p-5 shadow-sm">
      {title ? <div className="mb-3 flex items-start justify-between gap-3"><h3 className="font-semibold text-xl text-[#007E77]">{title}</h3>{right}</div> : null}
      {intro ? <div className="mb-4 text-sm leading-relaxed text-[#6B6B6B]">{intro}</div> : null}
      {children}
    </section>
  );
}

export function Note({ children, tone = "plain" }: { children: ReactNode; tone?: keyof typeof TONES }) {
  return <div className={`rounded-lg border px-4 py-3 text-sm leading-relaxed ${TONES[tone]}`}>{children}</div>;
}

export function Grid({ children, cols = 3 }: { children: ReactNode; cols?: 2 | 3 | 4 }) {
  const c = cols === 2 ? "sm:grid-cols-2" : cols === 4 ? "sm:grid-cols-2 lg:grid-cols-4" : "sm:grid-cols-2 lg:grid-cols-3";
  return <div className={`grid grid-cols-1 gap-4 ${c}`}>{children}</div>;
}

/** Text that may hold links in plain form. */
export function Linkify({ text }: { text: string }) {
  const parts = text.split(/(https?:\/\/\S+)/g);
  return <>{parts.map((p, i) => (/^https?:\/\//.test(p) ? <a key={i} className="text-[#007E77] underline" href={p} target="_blank" rel="noreferrer">{p}</a> : p))}</>;
}

/** The time now, ticking every second while `on` (for "running for 2 min 10 s"). */
export function useNow(on: boolean): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!on) return;
    setNow(Date.now());
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, [on]);
  return now;
}
/** "45 s", "2 min 05 s", since an ISO time. */
export function since(iso: string | null | undefined, now: number): string {
  if (!iso) return "";
  const s = Math.max(0, Math.floor((now - new Date(iso).getTime()) / 1000));
  return s < 60 ? `${s} s` : `${Math.floor(s / 60)} min ${String(s % 60).padStart(2, "0")} s`;
}

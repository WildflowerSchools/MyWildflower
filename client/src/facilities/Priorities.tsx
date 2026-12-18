import { useContext, useRef, useState } from "react";
import { CONTENT } from "@shared/facilities/content";
import { requirementExamples, type FacilitiesState } from "@shared/facilities/model";
import { propertyId } from "@shared/facilities/property";
import { readPlanning } from "@shared/facilities/planning";
import {
  answers, answerPath, brokerSuggestion, detailPath, MUST, priorityError, priorityResult, priorityRows,
  priorityText, revisePriorities, walkIndex, walkPath, walkResult, WISH,
  type Answer, type BriefOptions, type PriorityText,
} from "@shared/facilities/priorities";
import { aiMark } from "@shared/facilities/aiMarks";
import { AiTag, Badge, EditCtx, Grid, Label, money, Note, num, NumField, ProjectCtx, TabLink, TextField } from "./ui";

export { prioritySummary, priorityFit, priorityConcerns, priorityReview } from "@shared/facilities/priorities";

const field = "rounded-md border border-[#d7dfdd] bg-[#fffbe8] px-2.5 py-2 text-sm text-[#1A1A1A] focus:outline-none focus:ring-2 focus:ring-[#007E77]/40 disabled:bg-white";
const link = "cursor-pointer text-sm font-semibold text-[#007E77] hover:underline";
const muted = "text-sm leading-relaxed text-[#626262]";
const groups = [{ kind: MUST, label: "Must-haves" }, { kind: WISH, label: "Wish list" }];
const checks = CONTENT.visit.checks;
const examples = requirementExamples();
type Props = { s: FacilitiesState };

export function PriorityEditor({ s, planningHref }: Props & { planningHref?: string }) {
  const { canEdit, set } = useContext(EditCtx);
  const school = readPlanning(s)?.schoolKey;
  const planning = planningHref ?? (school ? `/school/${encodeURIComponent(school)}/profile?step=facilities` : "");
  const rows = priorityRows(s);
  const saved = priorityText(s);
  const [edit, setEdit] = useState<{ text: PriorityText; revision: number } | null>(null);
  const [error, showError] = useState("");
  const current = edit?.text ?? saved;
  const revision = s.priorities?.revision ?? 0;
  const stale = edit && edit.revision !== revision;
  const update = (field: keyof PriorityText, value: string) => {
    showError("");
    setEdit({ text: { ...current, [field]: value }, revision: edit?.revision ?? revision });
  };
  const finish = () => {
    if (!edit || !canEdit || stale) return;
    if (current.must !== saved.must || current.wish !== saved.wish) {
      const issue = priorityError(s, current);
      if (issue) { showError(issue); return; }
      set(revisePriorities(s, current));
    }
    setEdit(null);
  };
  const history = s.priorities?.history.filter(q => q.sqft !== null || q.notes);
  const total = rows.filter(q => q.kind === MUST).reduce((sum, q) => sum + (q.sqft ?? 0), 0);
  return <div className="space-y-3">
    <p className={muted}>One idea per line. Each becomes a question on a visit and in Compare spaces.</p>
    {/* Commit both fields together. Cutting a line from one box and pasting it into
        the other keeps the evidence, even when the teacher moves several lines. */}
    <div onBlur={e => { if (!e.currentTarget.contains(e.relatedTarget)) finish(); }}>
      <Grid cols={2}>
        <Label label="Must-haves"><textarea rows={5} disabled={!canEdit} className={field + " w-full"} value={current.must}
          placeholder="A quiet place for drop-off" onChange={e => update("must", e.target.value)} /></Label>
        <Label label="Wish list"><textarea rows={5} disabled={!canEdit} className={field + " w-full"} value={current.wish}
          placeholder="Windows looking onto trees" onChange={e => update("wish", e.target.value)} /></Label>
      </Grid>
    </div>
    {error && <div role="alert"><Note tone="warn">{error} Your changes haven’t saved yet.</Note></div>}
    {stale && <Note tone="warn">The list changed while you were typing. Copy your changes before
      {" "}<button type="button" className={link} onClick={() => setEdit(null)}>loading the latest list</button>.</Note>}
    <p className="text-xs text-[#626262]">New questions start at “To check” unless the same visit question is already answered. Earlier answers stay in the visit history.</p>
    <details>
      <summary className={link}>Ideas from other schools</summary>
      <p className={muted + " my-2"}>Picture arrival, a work cycle and pickup. Where will children change shoes? Where will you rotate materials or talk privately with families?</p>
      <ul className="flex flex-wrap gap-2">{examples.map(q => <li key={q.name} className="rounded-md bg-[#eef6f5] px-2 py-1 text-sm">{q.name}</li>)}</ul>
    </details>
    {(rows.length || history?.length) ? <details>
      <summary className={link}>Space and notes for individual items</summary>
      <p className={muted + " my-2"}>You’ve noted {num(total)} sq ft for must-haves. Count shared rooms once.
        {planning && <> <a className={link} href={planning} target="_blank" rel="noopener noreferrer">Review shared space in Planning</a></>}</p>
      {rows.map((q, i) => <details key={q.id} className="border-t py-2">
        <summary className="cursor-pointer break-words text-sm font-medium">{q.name || "Unnamed room"}{q.sqft != null && <span className="ml-2 text-[#626262]">{num(q.sqft)} sq ft</span>}</summary>
        <div className="mt-2 grid gap-3 sm:grid-cols-[9rem_1fr]">
          <NumField label="Area (sq ft)" path={detailPath(q, "sqft")} value={q.sqft} />
          <TextField label="Notes" path={detailPath(q, "notes")} value={q.notes} multiline />
        </div>
        {["name", "kind", "notes", "sqft"].map(f => {
          const path = `prework2.requirements.${i}.${f}`;
          return aiMark(s, path) ? <AiTag key={path} path={path} check={f} /> : null;
        })}
      </details>)}
      {!!history?.length && <details className="border-t pt-2"><summary className={link}>Earlier room estimates and notes</summary>
        {history.map(q => <div key={q.id + "." + q.revision} className="mt-2 break-words text-sm">
          <strong>{q.name || "Unnamed room"}</strong>{q.sqft != null && <> · {num(q.sqft)} sq ft</>}
          <p className="whitespace-pre-wrap">{q.notes}</p>
        </div>)}
      </details>}
    </details> : null}
  </div>;
}

function Observation({ label, help, value, path, mark, required }: {
  label: string; help?: string; value: Answer; path: string; mark?: string; required?: boolean;
}) {
  const { canEdit, set } = useContext(EditCtx);
  return <div>
    <label className="flex items-center justify-between gap-3 border-b border-[#eaeaea] py-2 text-sm">
      <span className="min-w-0 break-words">{label}
        {help && <span className="block text-xs text-[#626262]">{help}</span>}
      </span>
      <select className={field + " w-28 shrink-0" + (required && ["No", "Partly"].includes(value) ? " font-semibold text-[#8a2a1f]" : "")}
        disabled={!canEdit} value={value} onChange={e => set({ path, value: e.target.value })}>
        {answers.map(a => <option key={a}>{a}</option>)}
      </select>
    </label>
    {mark && <AiTag path={mark} />}
  </div>;
}

/** One control per observation. A matched walk-through question retains the original help. */
export function VisitPriorities({ s, i }: Props & { i: number }) {
  const site = propertyId(s, i), space = s.spaces[i];
  const items = priorityRows(s).filter(q => q.name.trim());
  const linked = new Set<number>();
  const old = s.priorities?.history.filter(q => q.observations[site] && q.observations[site] !== "To check");
  const mark = (j: number) => {
    const path = `spaces.${i}.checks.${j}`;
    return aiMark(s, path) ? path : undefined;
  };
  return <div className="space-y-4">
    {groups.map(({ kind, label }) => {
      const list = items.filter(q => q.kind === kind);
      if (!list.length) return null;
      return <section key={kind}><h4 className="font-semibold">{label}</h4>
        {list.map(q => {
          const j = walkIndex(q.name);
          if (j >= 0 && linked.has(j)) return null;
          if (j >= 0) linked.add(j);
          return <Observation key={q.id} path={answerPath(s, i, q)} value={priorityResult(s, i, q)}
            label={q.name} help={checks[j]?.help} required={kind === MUST} mark={j >= 0 ? mark(j) : undefined} />;
        })}
      </section>;
    })}
    <div className="text-sm"><TabLink to="prework2">{items.length ? "Edit school priorities" : "Add your must-haves and wish list"}</TabLink></div>
    <section><h4 className="font-semibold">Walk-through checks</h4>
      {!!linked.size && <p className={muted}>{linked.size} of the {checks.length} checks appear with your priorities above.</p>}
      {checks.map((q, j) => linked.has(j) ? null : <Observation key={j} label={q.label} help={q.help}
        value={walkResult(space.checks[j])} path={walkPath(s, i, j)} mark={mark(j)} />)}
    </section>
    {(old?.length || space.mustHaves) ? <details>
      <summary className={link}>Earlier visit answers</summary>
      {space.mustHaves && <p className={muted}>Earlier overall assessment of must-haves · {space.mustHaves}</p>}
      {old?.map(q => <div className="mt-2 flex justify-between gap-3 break-words text-sm" key={q.id + "." + q.revision}>
        <span>{q.name}</span><strong>{q.observations[site]}</strong>
      </div>)}
    </details> : null}
  </div>;
}

export function ComparePriorities({ s, indices }: Props & { indices: number[] }) {
  const rows = priorityRows(s).filter(q => q.name.trim());
  return <div className="space-y-4">
    {!rows.length && <p className={muted}>Add what matters to your school and check it at each visit.</p>}
    {groups.map(({ kind, label }) => {
      const group = rows.filter(q => q.kind === kind);
      if (!group.length) return null;
      return <div key={kind} className="overflow-x-auto">
        <table className="w-full table-fixed text-left text-sm" style={{ minWidth: (indices.length + 1) * 100 }}>
          <thead><tr><th className="w-2/5 py-2 pr-2">{label}</th>
            {indices.map(i => <th key={i} className="break-words px-1 py-2">{s.spaces[i].address}</th>)}
          </tr></thead>
          <tbody>{group.map(q => <tr key={q.id} className="border-t">
            <th scope="row" className="break-words py-2 pr-2 font-normal">{q.name}</th>
            {indices.map(i => {
              const a = priorityResult(s, i, q);
              return <td className="px-1 py-2" key={i}><Badge tone={a === "Yes" ? "good" : a === "To check" || kind === WISH ? "plain" : a === "No" ? "bad" : "warn"}>{a}</Badge></td>;
            })}
          </tr>)}</tbody>
        </table>
      </div>;
    })}
    <div className="text-sm"><TabLink to="prework2">Edit school priorities</TabLink></div>
  </div>;
}

type Draft = { basis: string; text: string };
type LocalBrief = { options: BriefOptions; draft: Draft | null };
// Retain manual wording when moving between views in this tab. Never persist
// broker text to the toolkit, browser storage, the clipboard or a mail service.
const previews = new Map<string, LocalBrief>();
type BrokerProps = Props & { targetRent?: number | null; description?: string };
export function BrokerBrief(props: BrokerProps) {
  const { id } = useContext(ProjectCtx);
  return <Preview key={id} projectId={id} {...props} />;
}
function Preview({ s, targetRent, description, projectId }: BrokerProps & { projectId: string }) {
  const [state, setState] = useState<LocalBrief>(() => previews.get(projectId) ?? { options: { must: false, wish: false, rent: false }, draft: null });
  const { options, draft } = state;
  const update = (next: LocalBrief) => {
    if (projectId) previews.set(projectId, next);
    setState(next);
  };
  const rentAvailable = targetRent != null && Number.isFinite(targetRent) && targetRent >= 0;
  const suggestion = brokerSuggestion(s, options, targetRent, description);
  const changed = draft && draft.basis !== suggestion;
  const textarea = useRef<HTMLTextAreaElement>(null);
  const choice = (field: keyof BriefOptions, label: string, disabled = false) => <label className="flex items-center gap-2 text-sm">
    <input type="checkbox" checked={options[field]} disabled={disabled && !options[field]}
      onChange={e => update({ ...state, options: { ...options, [field]: e.target.checked } })} />
    {label}
  </label>;
  return <div className="space-y-3">
    <p className={muted}>Choose what to include for a broker or community contact. Review the wording before you copy it.</p>
    {choice("must", "Include our must-haves")}
    {choice("wish", "Include our wish list")}
    {choice("rent", rentAvailable ? `Include a starting base rent target of ${money(targetRent)} per month` : "Add a base rent target in Planning to include it here", !rentAvailable)}
    {changed && <Note tone="warn">Your edits are still here. The draft may include details you’ve unchecked.
      <details className="mt-2"><summary className={link}>Review the new suggestion</summary>
        <p className="mt-2 whitespace-pre-wrap break-words">{suggestion}</p>
      </details>
    </Note>}
    <Label label="Draft for review">
      <textarea ref={textarea} rows={12} className={field + " w-full"} value={draft?.text ?? suggestion}
        onChange={e => update({ options, draft: e.target.value === suggestion ? null : { basis: draft?.basis ?? suggestion, text: e.target.value } })} />
    </Label>
    <div className="flex flex-wrap justify-between gap-3">
      <button type="button" className={link} onClick={() => textarea.current?.select()}>Select text</button>
      {draft && <button type="button" className={link} onClick={() => update({ options, draft: null })}>Replace draft with current suggestion</button>}
    </div>
    <p className={muted}>This draft stays in this browser tab until you reload. Nothing is sent.</p>
  </div>;
}

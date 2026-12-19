import { useEffect, useState, type ReactNode } from "react";
import { Link, useSearch } from "wouter";
import type { PacketDesk } from "../../../server/platform/finance/boardPackets";
import type { BoardReportPreview } from "@shared/board/financialUpdate";
import type { FinancialInputs, MonthFields } from "@shared/board/financialInputs";
import { FinancialReport } from "./FinancialReport";
import { TopBar, btn, btn2, input, link, muted, pageBody, pageTitle, shell } from "./shared";

const date = (value: string) => new Date(value.length === 7 ? value + "-01" : value)
  .toLocaleDateString("en-US", { timeZone: "UTC", month: "long", year: "numeric", ...(value.length > 7 && { day: "numeric" }) });
const today = () => new Intl.DateTimeFormat("en-CA", { timeZone: "America/Chicago", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());
const latest = () => {
  const [y, m] = today().split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, 0)).toISOString().slice(0, 7);
};
const card = "space-y-3 rounded-xl border border-[#EAEAEA] bg-white p-4";
const label = "block space-y-1 text-sm font-medium";
const grid = "grid grid-cols-2 gap-2";
async function request<T>(url: string, body?: unknown): Promise<T> {
  const r = await fetch(url, {
    cache: "no-store",
    ...(body ? { method: "POST", body: JSON.stringify(body), headers: { "Content-Type": "application/json" } } : {}),
  });
  const value = await r.json();
  if (!r.ok) throw new Error(value?.message || "Couldn’t load the financial update.");
  return value;
}

export function PrepareFinancialUpdate() {
  const query = new URLSearchParams(useSearch());
  const school = query.get("school");
  const period = query.get("period") || latest();
  return <div className={shell}>
    <TopBar />
    <main className={`mx-auto max-w-[1320px] space-y-5 ${pageBody} !pb-24 print:!pb-0`}>
      {!school ? <p>Open Finance → Month-end at your school to prepare an update.</p>
        : <Prepare key={school + "/" + period} school={school} period={period} />}
    </main>
  </div>;
}

function Prepare({ school, period }: {school: string; period: string}) {
  const key = encodeURIComponent(school);
  const root = "/api/finance/board-updates/schools/" + key;
  const finance = "/school/" + key + "/finance";
  const [desk, setDesk] = useState<PacketDesk | null>(null);
  const [preview, setPreview] = useState<BoardReportPreview>();
  const [base, setBase] = useState<BoardReportPreview>();
  const [draft, setDraft] = useState<FinancialInputs>({ period });
  const [changed, setChanged] = useState(false);
  const [busy, setBusy] = useState(true);
  const [confirm, setConfirm] = useState(false);
  const [error, setError] = useState("");
  const [month, setMonth] = useState(period);
  const [newPeriod, setNewPeriod] = useState(period);

  useEffect(() => {
    let live = true;
    Promise.all([request<PacketDesk | null>(root), request<BoardReportPreview>(root + "/preview", { period })])
      .then(([d, p]) => { if (live) { setDesk(d); setPreview(p); setBase(p); } })
      .catch(e => { if (live) setError(e.message); })
      .finally(() => { if (live) setBusy(false); });
    return () => { live = false; };
  }, [root, period]);
  useEffect(() => {
    if (!changed) return;
    const warn = (e: BeforeUnloadEvent) => { e.preventDefault(); e.returnValue = true; };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [changed]);

  const reviewUrl = `/board/${desk?.boardId}/financial-updates?period=${encodeURIComponent(period)}`;
  const last = desk?.revisions.find(r => r.period === period);
  const update = (patch: Partial<FinancialInputs>) => {
    setDraft(d => ({ ...d, ...("months" in patch || "fundraising" in patch || "facilities" in patch
      ? { categoriesChecked: false } : {}), ...patch }));
    setConfirm(false); setChanged(true); setError("");
  };
  const refresh = async () => {
    setBusy(true); setError("");
    try {
      const p = await request<BoardReportPreview>(root + "/preview", draft);
      setPreview(p); setChanged(false); setConfirm(false);
    } catch (e: any) { setError(e.message); }
    finally { setBusy(false); }
  };
  const prepare = async () => {
    if (!preview || changed || !confirm || !desk || busy || preview.blockers.length) return;
    setBusy(true); setError("");
    try {
      await request(root + "/prepare", { ...draft, previewKey: preview.previewKey, expectedRevision: last?.revision ?? 0, confirmed: true });
      window.location.assign(reviewUrl);
    } catch (e: any) { setError(e.message); setBusy(false); setConfirm(false); }
  };
  const report = preview?.summary;
  const mm = draft.months?.[month] ?? {};
  const original = base?.summary.months.find(m => m.month === month);
  const changeMonth = (patch: MonthFields) => update({ months: { ...draft.months, [month]: { ...mm, ...patch } } });
  const field = (title: string, value: number | undefined, edit: (n: number | undefined) => void, source?: number | null, count = false) =>
    <label className={label}><span>{title}</span><input className={input} type="number" step={count ? 1 : "0.01"} inputMode={count ? "numeric" : "decimal"}
      value={value ?? ""} placeholder={source == null ? "Unknown" : String(source)}
      onChange={e => edit(Number.isFinite(e.target.valueAsNumber) ? e.target.valueAsNumber : undefined)} /></label>;
  const forMonth = (k: keyof MonthFields, title: string) =>
    field(title, mm[k], v => changeMonth({ [k]: v }), k === "young" || k === "primary" || k === "older" ? null : original?.[k],
      ["students", "young", "primary", "older"].includes(k));
  const entry = (k: keyof FinancialInputs, title: string, source?: number | null) =>
    field(title, draft[k] as number | undefined, v => update({ [k]: v }), source);
  const when = (k: "booksThrough" | "nextDue" | "lowDate", title: string) =>
    <label className={label}>{title}<input type="date" className={input} value={draft[k] ?? ""} max={k === "booksThrough" ? today() : undefined}
      onChange={e => update({ [k]: e.target.value || undefined })} /></label>;
  const bookkeeper = (topic: string) => <a className={`text-sm ${link}`} target="_blank" rel="noreferrer"
    href={`${finance}/bookkeeper?period=${period}&topic=${topic}`}>Ask a bookkeeper</a>;
  const narrative = draft.narrative ?? { purpose: "update", context: "", actions: "", request: "" };
  const write = (k: "context" | "actions" | "request", question: string) =>
    <label className={label}>{question}<textarea rows={2} maxLength={650} className={input} value={narrative[k]}
      onChange={e => update({ narrative: { ...narrative, [k]: e.target.value } })} /></label>;
  const showError = error && <p className="text-sm text-red-800" role="alert">{error}</p>;
  const old = base?.summary;
  return <>
    <div className="flex flex-wrap items-end justify-between gap-3 print:hidden">
      <div>
        <a className={`text-sm ${link}`} href={finance + "/month-end"}>← Finance · Month-end</a>
        <h1 className={`mt-1 ${pageTitle}`}>Prepare a board update</h1>
        {desk && <Link className={`text-sm ${link}`} href={reviewUrl}>Review and attach updates</Link>}
      </div>
      <form className="flex flex-wrap items-end gap-2" onSubmit={e => {
        e.preventDefault();
        if (newPeriod !== period) window.location.assign(`/board/financial-update?school=${key}&period=${newPeriod}`);
      }}>
        <label className={label}>Report through<input className={input} type="month" required min="2000-01" max={latest()}
          value={newPeriod} onChange={e => setNewPeriod(e.target.value)} /></label>
        {newPeriod !== period && <button className={btn2}>Open month</button>}
      </form>
    </div>
    {newPeriod !== period ? <p>Open the selected month to start a separate update. Your unsaved changes will be lost.</p>
    : !report || !preview ? showError || <p role="status">Reading the school’s records…</p>
    : <div className="grid items-start gap-5 xl:grid-cols-[350px_minmax(0,1fr)] print:block">
      <fieldset disabled={busy} className="min-w-0 space-y-4 print:hidden">
        <legend className="sr-only">Check and explain the figures</legend>
        {last && <div className={card}>
          <p className="text-sm font-semibold">Version {last.revision} · {last.status === "returned" ? "Changes requested" : last.status}</p>
          {last.note && <p className="whitespace-pre-wrap break-words text-sm">{last.note}</p>}
          {last.supporting.overrides && <button className={btn2} onClick={() => {
            if (changed && !window.confirm("Replace your edits with the previous entries?")) return;
            setDraft({ ...last.supporting.overrides!, period, categoriesChecked: false, booksThrough: undefined });
            setChanged(true); setConfirm(false); setError("");
          }}>Reuse previous entries</button>}
        </div>}
        <div className={card}>
          <h2 className="text-lg font-semibold">Check the numbers</h2>
          <p className={muted}>{report.refreshedAt ? `QuickBooks read ${date(report.refreshedAt.slice(0,10))}.` : "No QuickBooks figures connected."} Use verified totals. Leave unknowns blank.</p>
          <div className="flex flex-wrap justify-between gap-2">
            {bookkeeper("accounts")}
            <a className={`text-sm ${link}`} href={finance} target="_blank" rel="noreferrer">Open Finance</a>
          </div>
          {(preview.forecastChoices.length > 0 || draft.forecastId) && <label className={label}>Full-year forecast
            <select className={input} value={draft.forecastId ?? ""} onChange={e => update({ forecastId: e.target.value || undefined })}>
              <option value="">Leave out the forecast</option>
              {preview.forecastChoices.map(f => <option value={f.id} key={f.id}>{f.label}</option>)}
            </select>
          </label>}
          <Fold title="Monthly figures and enrollment" open={report.position.cash == null}>
            <label className={label}>Month to check<select className={input} value={month} onChange={e => setMonth(e.target.value)}>
              {report.months.filter(m => m.state !== "future").reverse().map(m => <option value={m.month} key={m.month}>{date(m.month)}</option>)}
            </select></label>
            <p className={muted}>Use income earned and expenses incurred in this month. A prepayment counts as income when the school earns it.</p>
            <div className={grid}>
              {forMonth("income","Income ($)")}{forMonth("expenses","Expenses ($)")}
              {forMonth("cashEnd","Closing cash ($)")}{forMonth("studentEarnings","From students ($)")}
            </div>
            <p className={muted}>Student earnings include tuition, per-pupil funding and care. Exclude gifts, teacher grants and reimbursements.</p>
            {bookkeeper("student")}
            {forMonth("students","Students at month end")}
            <details className="text-sm">
              <summary className="cursor-pointer font-medium">Or enter counts by age</summary>
              <p className={muted}>Clear the total and fill all three groups, including zeros.</p>
              <div className="mt-2 grid grid-cols-3 gap-1">
                {forMonth("young","Under 3")}{forMonth("primary","3–5")}{forMonth("older","6 and up")}
              </div>
            </details>
          </Fold>
          <Fold title="Cash, bills and loans">
            {entry("restricted","Cash reserved for restricted uses ($)")}
            <p className={muted}>Enter 0 if all cash is available. Check payroll and payment dates before estimating your lowest upcoming balance.</p>
            {entry("lowAmount","Expected lowest cash balance ($)")}{when("lowDate","Expected date")}
            <div className={grid}>
              {entry("receivables","Unpaid invoices ($)",old?.position.receivables)}
              {entry("accountsPayable","Unpaid bills ($)",old?.position.accountsPayable)}
              {entry("creditCards","Credit cards ($)",old?.position.creditCards)}
              {entry("loans","Loan balance ($)",old?.position.loans)}
            </div>
            {entry("nextPayment","Next loan payment ($)")}{when("nextDue","Due date")}
            {bookkeeper("cash")}
          </Fold>
          <Fold title="Staffing, tuition support and costs">
            {entry("fte","Full-time equivalents at month end",old?.ytd.fte)}
            {entry("supportPct","Students receiving tuition support (%)",old?.ytd.supportPct)}
            {entry("fundraising","Fundraising this fiscal year to date ($)",old?.ytd.fundraising)}
            {entry("facilities","Facilities this fiscal year to date ($)",old?.ytd.facilities)}
            <p className={muted}>Include rent, utilities and work expensed this year. Leave out improvements recorded as assets.</p>
            {bookkeeper("facilities")}
          </Fold>
          {when("booksThrough","Books reconciled through")}
          <p className={muted}>Confirm with your bookkeeper through at least {date(report.through)}. A sync alone doesn’t close the books.</p>
          <label className="flex items-start gap-2 text-sm">
            <input type="checkbox" className="mt-1" checked={!!draft.categoriesChecked} onChange={e => update({ categoriesChecked: e.target.checked })}/>
            I checked enrollment, income categories and statement totals against our records.
          </label>
        </div>
        <div className={card}>
          <h2 className="text-lg font-semibold">Add the team’s perspective</h2>
          <p className={muted}>Use school totals. Leave out names, individual pay, tuition agreements and bank details.</p>
          {write("context","What stands out or needs explaining?")}
          {write("actions","What is the team doing?")}
          <label className={label}>What do you need from the board?
            <select className={input} value={narrative.purpose}
              onChange={e => update({ narrative: { ...narrative, purpose: e.target.value as typeof narrative.purpose } })}>
              <option value="update">Just sharing an update</option>
              <option value="advice">Advice</option>
              <option value="support">Support</option>
              <option value="ratification">Ratification</option>
            </select>
          </label>
          {write("request", narrative.purpose === "update" ? "Anything else? (optional)" : "What are you asking for?")}
        </div>
        <div className={card}>
          {showError}
          <button className={changed ? btn : btn2} onClick={refresh}>{busy ? "Working…" : "Refresh preview"}</button>
          {!desk && <p className={muted}>Link an active board to this school to prepare a version for review.</p>}
          {!changed && preview.blockers.length > 0 && <ul className="list-disc space-y-1 pl-4 text-sm text-amber-900">
            {preview.blockers.map(line => <li key={line}>{line}</li>)}
          </ul>}
          {!changed && desk && !preview.blockers.length && <>
            <label className="flex items-start gap-2 text-sm">
              <input type="checkbox" className="mt-1" checked={confirm} onChange={e => setConfirm(e.target.checked)} />
              I checked this preview. It contains only information appropriate for the full board.
            </label>
            <button className={btn} disabled={!confirm} onClick={prepare}>Prepare version {(last?.revision ?? 0) + 1} for review</button>
            <p className={muted}>Saves a fixed copy for private review. Tell your reviewer separately. You choose a meeting after review.</p>
          </>}
        </div>
      </fieldset>
      <div className="min-w-0 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-[#E4F4F3] px-4 py-3 text-sm font-medium text-[#005651]" role="status">
          <span>{changed ? "Earlier preview · changes pending" : "Private preview"}</span>
          {changed ? <button disabled={busy} className={btn} onClick={refresh}>Refresh preview</button>
            : <button className={`${btn2} print:hidden`} onClick={() => window.print()}>Print preview</button>}
        </div>
        <FinancialReport report={report} />
      </div>
    </div>}
  </>;
}

function Fold({ title, children, open }: {title: string; children: ReactNode; open?: boolean}) {
  const [expanded, setExpanded] = useState(!!open);
  return <details className="space-y-3 border-t border-[#EAEAEA] pt-3" open={expanded} onToggle={e => setExpanded(e.currentTarget.open)}>
    <summary className="cursor-pointer text-sm font-semibold text-[#005651]">{title}</summary>
    {children}
  </details>;
}

import { useContext, useState } from "react";
import { Dialog, DialogContent, DialogDescription, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import type { PlanningSummary } from "@shared/facilities/planning";
import type { FacilityPreview } from "@shared/facilities/workingPreview";
import { api, ApiError } from "./api";
import { EditCtx, money, ProjectCtx } from "./ui";

const primary = "rounded-lg bg-[#00756d] px-4 py-2 font-semibold text-white hover:bg-[#005651] disabled:opacity-50";
const summary = "cursor-pointer font-semibold text-[#005651]";

function Impact({ preview }: { preview: FacilityPreview }) {
  const { before, after, proposed } = preview;
  if (!proposed) return null;
  const row = (label: string, from: number, to: number) => (
    <tr className="border-t" key={label}>
      <th scope="row" className="py-2 pr-1 text-left font-medium">{label}</th>
      <td className="pr-2">{money(from)}</td><td className="font-semibold">{money(to)}</td>
    </tr>
  );
  return <>
    {after.missing.length > 0 && <p className="rounded-lg bg-amber-50 px-3 py-2 text-amber-950">
      These numbers are incomplete. Check {after.missing.join(", ")} in Planning.
    </p>}
    <table className="w-full text-right tabular-nums">
      <thead><tr><th scope="col" className="text-left">School plan</th><th scope="col" className="pr-2">Today</th><th scope="col">With this space</th></tr></thead>
      <tbody>
        {row("Cash needed to open", before.peakStartupFundingNeed, after.peakStartupFundingNeed)}
        {row("Year 1 space costs", before.years[0].facility, after.years[0].facility)}
        {row("Year 1 cash change", before.years[0].cashChange, after.years[0].cashChange)}
        {row("Five-year cash change", before.years[4].cumulativeCash, after.years[4].cumulativeCash)}
      </tbody>
    </table>
    <p>Opening cash includes {money(proposed.beforeOpening)} for rent and charges, {money(proposed.requiredWork)} for required work and a {money(proposed.deposit)} deposit.
      {proposed.temporaryFloat > 0 && <> We expect {money(proposed.temporaryFloat)} back from the landlord in Year 1.</>}</p>
    <details>
      <summary className={summary}>Year by year and assumptions</summary>
      <div className="mt-2 overflow-x-auto">
        <table className="w-full text-right tabular-nums">
          <thead><tr><th scope="col" className="text-left">Year</th><th scope="col">Cash change now</th><th scope="col">With this space</th><th scope="col">Income less expenses</th></tr></thead>
          <tbody>{after.years.map((y, i) => <tr key={i} className="border-t">
            <th scope="row" className="py-2 pr-1 text-left">{i + 1}</th>
            <td>{money(before.years[i].cashChange)}</td><td>{money(y.cashChange)}</td><td>{money(y.net)}</td>
          </tr>)}</tbody>
        </table>
      </div>
      <p className="mt-2">The deposit uses cash and stays out of expenses. Check the timing of bills and payments separately.</p>
      <ul className="ml-4 mt-2 list-disc">{proposed.assumptions.map(a => <li key={a}>{a}</li>)}</ul>
    </details>
  </>;
}

/** The only values a teacher submits are the chosen property, any overlap
 * and the exact preview they reviewed. Costs are always recomputed on save. */
export function ApplySpace({ plan, missing }: { plan: PlanningSummary; missing: string[] }) {
  const { id, propertyId, propertyVersion, reload, goTo } = useContext(ProjectCtx);
  const { canEdit } = useContext(EditCtx);
  const [preview, setPreview] = useState<FacilityPreview | null>(null);
  const [error, setError] = useState("");
  const [saved, setSaved] = useState("");
  const [amount, setAmount] = useState("0");
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState<"review" | "apply" | null>(null);
  const current = plan.activeSpace;
  const same = current?.projectId === id && current.propertyId === propertyId;
  const link = <a className="font-semibold text-[#00756d] underline" href={`/school/${encodeURIComponent(plan.schoolKey)}/profile?step=facilities`}>Open Planning</a>;
  if (!canEdit || !plan.canApplySpace || !propertyId) {
    return <p>A teacher leader who can edit this search can use a space in the working plan.</p>;
  }
  if (!plan.updatedAt) return <p>Save the school’s first estimates in Planning to use this space. {link}</p>;
  if (missing.length) return <div className="space-y-1">
    <p>Before using this space in the plan, enter {missing.join(", ")}. Enter zero if there’s no cost.</p>
    {missing.includes("cost of required work") && <button type="button" className={summary} onClick={() => goTo?.("reno")}>Estimate the work</button>}
  </div>;

  const review = async (value: number, opening = false) => {
    setError(""); setBusy("review");
    try {
      let result = await api.previewSpace(id, propertyId, value);
      // Reuse the school’s existing allowance only if the new space can absorb it.
      // Read both limits from the server, including changes in another tab.
      if (opening && result.proposed && result.current?.startupOverlap) {
        const prior = result.current.startupOverlap;
        const { beforeOpening, requiredWork, deposit } = result.proposed;
        if (prior <= Math.min(result.startupCosts, beforeOpening + requiredWork + deposit)) {
          result = await api.previewSpace(id, propertyId, prior);
          setAmount(String(prior));
        } else {
          setError("The previous allowance no longer fits. Check how much is already budgeted for this space.");
        }
      }
      if (result.projectVersion !== propertyVersion || result.schoolKey !== plan.schoolKey ||
          result.proposed?.propertyId !== propertyId) {
        setPreview(null);
        setError("This search has changed. Refresh Facilities and check the terms again.");
      } else setPreview(result);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not preview the working plan. Try again.");
    } finally { setBusy(null); }
  };
  const apply = async () => {
    if (busy || !preview || !preview.proposed || !ready) return;
    setError(""); setBusy("apply");
    try {
      const result = await api.applySpace(id, propertyId, preview);
      const refreshed = await reload?.();
      setSaved((result.changed ? "Updated the working plan." : "These terms are already in your working plan.") +
        (refreshed ? "" : " Refresh to see the change here."));
      setOpen(false);
    } catch (e) {
      if (e instanceof ApiError && e.status === 409) setPreview(null);
      setError(e instanceof Error ? e.message : "Could not update Planning. Check your connection and try again.");
    } finally { setBusy(null); }
  };
  const value = Number(amount);
  const valid = amount.trim() !== "" && Number.isFinite(value) && value >= 0 && Math.abs(value * 100 - Math.round(value * 100)) < 1e-6;
  const ready = valid && preview?.proposed?.startupOverlap === value && preview?.projectVersion === propertyVersion;
  return <div className="space-y-2 border-t pt-3">
    {saved && <p role="status" className="font-medium text-[#005651]">{saved} {link}</p>}
    {same && <p>Planning uses the terms saved on {new Date(current.appliedAt).toLocaleDateString("en-US")}. Later edits stay here until you apply them.</p>}
    <Dialog open={open} onOpenChange={next => {
      if (busy) return;
      setOpen(next);
      if (next) {
        setPreview(null); setSaved(""); setAmount("0"); void review(0, true);
      }
    }}>
      <DialogTrigger asChild>
        <button type="button" disabled={!propertyVersion} className={primary}>
          {!propertyVersion ? "Waiting for saved terms…" : same ? "Review updated terms" : "Use this space in our plan"}
        </button>
      </DialogTrigger>
      <DialogContent className="max-h-[90dvh] w-[calc(100%-1.5rem)] max-w-xl gap-3 overflow-y-auto rounded-xl bg-white px-4 text-sm text-[#303837] sm:px-6">
        <DialogTitle className="pr-6 text-xl">Review the working plan</DialogTitle>
        <DialogDescription className="break-words text-sm text-[#424c4b]">
          {preview?.proposed && <><strong>{preview.proposed.address}</strong> would replace {preview.current ? `the saved terms for ${preview.current.address}` : "your space estimates"} in {plan.schoolName || "your school"}’s working plan.</>}
        </DialogDescription>
        {preview && ready && <Impact preview={preview} />}
        {preview && !ready && !busy && <p role="status">Refresh the preview to check the new totals before saving.</p>}
        {preview && preview.startupCosts > 0 && <label className="block rounded-lg bg-[#f2f7f6] p-3">
          How much of your {money(preview.startupCosts)} in other startup costs already covers this space?
          <span className="mt-1 flex flex-wrap items-center gap-2">
            $ <input type="number" inputMode="decimal" min="0" max={preview.startupCosts} step="0.01" value={amount}
              disabled={!!busy} aria-label="Space costs already budgeted" className="w-28 rounded-md border bg-white p-1.5"
              onChange={e => { setAmount(e.target.value); setError(""); }} />
            <span className="text-xs">We’ll count this amount once.</span>
          </span>
        </label>}
        {busy === "review" && <p role="status">Checking the five-year impact…</p>}
        {!!error && <p role="alert" className="text-red-800">{error}</p>}
        {!valid && <p role="alert">Enter zero or a positive amount in dollars and cents.</p>}
        {preview && <p className="text-xs leading-relaxed text-[#505957]">People with Planning access, including support staff, can see this address and its costs. Site selection, saved annual budgets, ratified plans and QuickBooks stay unchanged.</p>}
        <div className="flex flex-wrap justify-end gap-3">
          <button type="button" className="px-2 py-2 font-semibold" disabled={!!busy} onClick={() => setOpen(false)}>Cancel</button>
          {ready ? <button type="button" className={primary} disabled={!!busy} onClick={apply}>
            {busy === "apply" ? "Updating…" : "Update working plan"}
          </button> : <button type="button" className={primary} disabled={!!busy || !valid || !propertyVersion}
            onClick={() => void review(value)}>Refresh preview</button>}
        </div>
      </DialogContent>
    </Dialog>
  </div>;
}

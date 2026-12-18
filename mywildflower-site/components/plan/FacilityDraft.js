// The applied terms are a snapshot. School answers remain the source of the underlying estimates.
// The server calculates and checks both sides of the comparison, including any changes since preview.
import { useState } from "react";
import { Alert, Box, Button, Dialog, DialogActions, DialogContent, DialogTitle, Stack, Typography } from "@mui/material";
import { hostRequest } from "@lib/appFeedback";
import { money } from "@lib/plan";

const cost = (value) => value == null || value === "" ? "To estimate" : money(value);
const rate = (value) => value == null || value === "" ? "To estimate" : Number(value).toLocaleString("en-US", { style: "currency", currency: "USD" });
const feet = (value) => value ? `${Number(value).toLocaleString("en-US")} sq ft` : "To measure";
const post = (action, body) => hostRequest(`/api/facilities/working-plan/${action}`, { method: "POST", body: JSON.stringify(body) });
const button = { textTransform: "none", fontWeight: 600, color: "#006862" };
const table = {
  width: "100%", borderCollapse: "collapse", fontSize: 14, fontVariantNumeric: "tabular-nums",
  "& th, & td": { borderBottom: "1px solid #E5E5E5", p: 1, textAlign: "right", whiteSpace: "nowrap" },
  "& th:first-of-type": { textAlign: "left" }, "& tbody th": { fontWeight: 500 },
};

function Comparison({ preview, plan }) {
  const { before, after } = preview;
  const row = (label, current, estimate) => (
    <tr key={label}>
      <th scope="row">{label}</th><td>{cost(current)}</td><td>{cost(estimate)}</td>
      <td>{current == null || estimate == null ? "—" : (estimate > current ? "+" : "") + money(estimate - current)}</td>
    </tr>
  );
  return <Stack spacing={2}>
    <Typography variant="body2">Returning to your estimates removes the property terms from this working plan. Your original answers, saved space, annual plans and ratified budgets stay as they are.</Typography>
    <Box sx={{ overflowX: "auto" }} tabIndex={0} role="region" aria-label="Changes to your five-year plan">
      <Box component="table" sx={table}>
        <thead><tr><th scope="col">What changes</th><th scope="col">With this space</th><th scope="col">With estimates</th><th scope="col">Change</th></tr></thead>
        <tbody>
          {row("Peak startup funding needed", before.peakStartupFundingNeed, after.peakStartupFundingNeed)}
          {before.years.map((y, i) => {
            const other = after.years[i];
            const name = plan?.years?.[i]?.label || `Year ${i + 1}`;
            return [
              row(`${name} · Space costs`, y.facility, other.facility),
              row(`${name} · Income less expenses`, y.net, other.net),
              row(`${name} · Cash change`, y.cashChange, other.cashChange),
            ];
          })}
          {row("Cash change over five years", before.years.at(-1)?.cumulativeCash, after.years.at(-1)?.cumulativeCash)}
        </tbody>
      </Box>
    </Box>
    <Typography variant="body2">Check that your rent estimate and other startup costs still reflect what you expect. A blank answer may leave costs out.</Typography>
  </Stack>;
}

export default function FacilityDraft({ draft, schoolId, plan, answers, indoorSquareFeet, unsaved, canRestore }) {
  const [open, setOpen] = useState(false);
  const [preview, setPreview] = useState(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState("");
  const href = `/facilities/${encodeURIComponent(draft.projectId)}?schoolKey=${encodeURIComponent(schoolId)}&step=property&property=${encodeURIComponent(draft.propertyId)}`;
  const date = new Date(draft.appliedAt).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });
  const review = async () => {
    if (busy || unsaved) return;
    setOpen(true); setBusy("preview"); setError(""); setPreview(null);
    try {
      const result = await post("restore-preview", { schoolKey: schoolId });
      const current = result.current;
      if (!current || result.schoolKey !== schoolId || current.projectId !== draft.projectId ||
          current.propertyId !== draft.propertyId || current.appliedAt !== draft.appliedAt || !result.planRevision) {
        throw new Error("The working plan changed. Refresh this page to review the latest terms.");
      }
      setPreview(result);
    } catch (e) { setError(e.message); }
    finally { setBusy(""); }
  };
  const confirm = async () => {
    if (busy || unsaved || !preview) return;
    setBusy("restore");
    try {
      await post("restore", { schoolKey: schoolId, planRevision: preview.planRevision, confirmed: true });
      window.location.reload();
    } catch (e) { setBusy(""); setPreview(null); setError(e.message); }
  };
  const close = () => { if (!busy) setOpen(false); };
  const summary = [
    ["Year 1 rent and other space costs", cost(plan?.years?.[0]?.facility ?? draft.years[0]?.total)],
    ["Opening cash for this space after landlord help", cost(draft.upfront)],
    ["Opening cash for the school before reimbursement", cost(plan?.peakStartupFundingNeed)],
  ];
  const terms = [
    ["Rented area", feet(draft.sqft)],
    ["Year 1 base rent per sq ft", rate(draft.rentPerSqft)],
    ["Annual increase", Number(draft.annualIncrease).toLocaleString("en-US", { style: "percent", maximumFractionDigits: 2 })],
    ["Lease length", draft.leaseYears ? `${draft.leaseYears} ${draft.leaseYears === 1 ? "year" : "years"}` : "To confirm"],
    ["Months before opening", draft.monthsBeforeOpening],
    ["Rent and charges before opening", cost(draft.beforeOpening)],
    ["Deposit", cost(draft.deposit)],
    ["Required work", cost(draft.requiredWork)],
    ["Landlord contribution", cost(draft.landlordCredit)],
    ["School’s share of required work", cost(draft.requiredWorkNet)],
    ["Temporary cash until reimbursement", cost(draft.temporaryFloat)],
    ["Already in other one-time costs", cost(plan?.years?.[0]?.startupOverlap ?? draft.startupOverlap)],
  ];
  return <Box sx={{ bgcolor: "#F3FAF9", border: "1px solid #BCDCD8", borderRadius: 2, p: { xs: 2, sm: 2.5 }, minWidth: 0 }}>
    <Stack spacing={1.5}>
      <Box>
        <Typography variant="body2" sx={{ fontWeight: 600, color: "#006862" }}>Working five-year plan · Applied {date}</Typography>
        <Typography component="h2" sx={{ fontSize: 21, fontWeight: 700, overflowWrap: "anywhere" }}>{draft.address}</Typography>
        <Typography variant="body2">This plan uses the terms you applied in Facilities. Changes to the listing stay there until you apply them again. Your school facts in Field Guide and ratified budgets stay separate.</Typography>
      </Box>
      <Box sx={{ display: "grid", gridTemplateColumns: { xs: "1fr", sm: "repeat(3, minmax(0, 1fr))" }, gap: 1.5 }}>
        {summary.map(([label, amount]) => <Box key={label} sx={{ display: "flex", flexDirection: "column", gap: 0.5 }}>
          <Typography variant="body2">{label}</Typography>
          <Typography sx={{ fontWeight: 700, fontSize: 19 }}>{amount}</Typography>
        </Box>)}
      </Box>
      {draft.temporaryFloat > 0 && <Typography variant="body2">The school total includes {cost(draft.temporaryFloat)} you may need while waiting for the landlord to reimburse you. The plan assumes repayment during Year 1.</Typography>}
      <Box component="details" sx={{ "& summary": { cursor: "pointer", color: "#006862", fontWeight: 600, fontSize: 14 } }}>
        <summary>Review the terms and your underlying estimates</summary>
        <Box component="dl" sx={{ display: "grid", gridTemplateColumns: "minmax(0, 1fr) auto", columnGap: 2, rowGap: 0.75, fontSize: 14 }}>
          {terms.map(([label, value]) => <Box component="div" sx={{ display: "contents" }} key={label}><dt>{label}</dt><Box component="dd" sx={{ m: 0, textAlign: "right" }}>{value}</Box></Box>)}
        </Box>
        {draft.assumptions?.length > 0 && <Box component="ul" sx={{ fontSize: 14, pl: 2.5 }}>{draft.assumptions.map(note => <li key={note}>{note}</li>)}</Box>}
        <Typography variant="body2" sx={{ fontWeight: 600 }}>Underlying estimates</Typography>
        <Typography variant="body2">Rented area · {feet(answers.sqftRent || indoorSquareFeet)}{!answers.sqftRent && indoorSquareFeet ? " based on indoor needs" : ""}</Typography>
        <Typography variant="body2">Yearly neighborhood rent per sq ft · {rate(answers.rentPerSqft)}</Typography>
        <Typography variant="body2">Months of rent before opening · {answers.rentMonthsBefore ?? "To estimate"}</Typography>
        <Typography variant="body2">Other one-time costs · {cost(answers.startupCosts)}</Typography>
      </Box>
      <Stack direction="row" flexWrap="wrap" alignItems="center">
        <Button sx={button} href={href} disabled={unsaved}>Open this space in Facilities</Button>
        {canRestore && <Button sx={button} variant="outlined" onClick={review} disabled={unsaved || !!busy}>Preview return to estimates</Button>}
      </Stack>
      {unsaved && <Typography variant="body2" role="status">Finish saving your answers before reviewing a change.</Typography>}
    </Stack>
    <Dialog open={open} onClose={close} fullWidth maxWidth="md" aria-labelledby="restore-facility-title">
      <DialogTitle id="restore-facility-title" sx={{ overflowWrap: "anywhere" }}>Return to estimates for {draft.address}?</DialogTitle>
      <DialogContent dividers>
        {error && <Alert severity="error">{error}</Alert>}
        {busy === "preview" && <Typography role="status">Comparing your estimates with this space…</Typography>}
        {preview && <Comparison preview={preview} plan={plan} />}
      </DialogContent>
      <DialogActions>
        <Button sx={button} disabled={!!busy} onClick={close}>Keep this space</Button>
        {preview && <Button variant="contained" disabled={!!busy || unsaved} sx={{ textTransform: "none", bgcolor: "#007E77" }} onClick={confirm}>
          {busy === "restore" ? "Restoring…" : "Return to estimates"}
        </Button>}
      </DialogActions>
    </Dialog>
  </Box>;
}

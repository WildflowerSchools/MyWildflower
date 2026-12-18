// The dated snapshot in the working plan is the only source for these estimates.
// Keep it separate from the bank balance, adopted budget and monthly books forecast.
import { useEffect, useState } from "react";
import { Box } from "@mui/material";
import { Typography, Link } from "@ui";
import { planApi } from "@lib/plan";
import { money } from "@lib/financeSample";
import { Panel, Row } from "./FinanceFrame";

export function useFacilityOutlook(schoolId) {
  const [result, setResult] = useState(null);
  useEffect(() => {
    if (!schoolId) return;
    let current = true;
    planApi.exercises(schoolId).then(
      (plan) => {
        if (current) setResult(plan ? { draft: plan.facilityDraft, fiveYear: plan.fiveYear } : { unavailable: true });
      },
      (error) => {
        // Finance access alone does not imply permission to see Planning.
        if (current) setResult({ unavailable: ![403, 404].includes(error.status) });
      },
    );
    return () => { current = false; };
  }, [schoolId]);
  return result;
}

const detailStyle = { mb: 1.5, "& summary": { cursor: "pointer", color: "primary.main", fontWeight: 600 } };
const dollars = (n) => Number.isFinite(n) ? money(n) : "To check";
function Amount({ label, value, note }) {
  return <Box>
    <Typography variant="bodySmall">{label}</Typography>
    <Typography variant="h3">{dollars(value)}</Typography>
    <Typography variant="bodySmall" lightened>{note}</Typography>
  </Box>;
}

export default function FacilityOutlook({ schoolId, draft, fiveYear }) {
  const overlap = fiveYear?.years?.[0]?.startupOverlap;
  const ready = fiveYear?.ready && !fiveYear.missing?.length && overlap === Math.round(draft.startupOverlap);
  const date = new Date(draft.appliedAt).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" });
  const first = draft.years[0];
  const bridge = draft.temporaryFloat;
  const before = Number.isFinite(draft.upfront) && Number.isFinite(bridge) ? draft.upfront + bridge : null;
  return (
    <Panel title="Facilities cash outlook · Working plan" action={
      <Link href={`/school/${encodeURIComponent(schoolId)}/profile?step=facilities`}><Typography variant="bodySmall">Open Planning</Typography></Link>
    }>
      <Typography variant="bodyRegular" sx={{ overflowWrap: "anywhere" }}>{draft.address} · Saved {date}</Typography>
      <Box sx={{ display: "grid", gridTemplateColumns: { xs: "1fr", md: "repeat(3, minmax(0,1fr))" }, gap: 2, bgcolor: "#F2F8F7", borderRadius: 2, p: 2, my: 2 }}>
        <Amount label="For this space before opening" value={before}
          note={bridge > 0 ? `Includes ${dollars(bridge)} you may need until the landlord reimburses you.` : "Includes the refundable deposit and required work."} />
        <Amount label="First year in the space" value={fiveYear?.years?.[0]?.facility ?? first?.total} note="Rent and running costs after any free rent." />
        <Amount label="Whole school at startup" value={ready ? fiveYear.peakStartupFundingNeed : null}
          note={ready ? "Includes this space, other startup costs and pay before opening." : "Complete the school estimates in Planning to see the full cash need."} />
      </Box>
      <Box component="details" sx={detailStyle}>
        <summary>What will we need to pay before opening?</summary>
        <Row left="Rent and other charges" right={dollars(draft.beforeOpening)} />
        <Row left="Refundable deposit" sub="Cash held by the landlord" right={dollars(draft.deposit)} />
        <Row left="Required renovations" sub="Before the landlord pays a share" right={dollars(draft.requiredWork)} />
        {bridge > 0 && <Row left="Expected reimbursement" right={dollars(bridge)} sub="The plan assumes payment during Year 1. Check whether you need short-term financing to pay contractors first." />}
        <Row left="Cost and deposit after reimbursement" right={dollars(draft.upfront)} />
        {overlap > 0 && <Typography variant="bodySmall" lightened>Planning already counted {dollars(overlap)} in startup costs. The school total counts it once.</Typography>}
      </Box>
      <Box component="details" sx={detailStyle}>
        <summary>How does cash change over five years?</summary>
        {fiveYear?.checks?.map(check => <Typography key={check} variant="bodySmall" warning>{check}</Typography>)}
        {draft.years.slice(0, 5).map((year, i) => {
          const y = fiveYear?.years?.[i];
          return <Row key={i} left={`${y?.label || "Year " + (i + 1)}${year.assumed ? " · Renewal assumed" : ""}`}
            sub={`Rent ${dollars(year.rent)} · Other charges ${dollars(year.extras)}${ready ? " · School cash change " + dollars(y?.cashChange) : ""}`}
            right={dollars(y?.facility ?? year.total)} />;
        })}
        <Typography variant="bodySmall" lightened>
          Totals show yearly costs for the space. {ready ? "School cash change includes all planned income and spending, with startup payments and the deposit in Year 1." : "Check the missing or inconsistent details in Planning before relying on school cash projections."}
        </Typography>
      </Box>
      <Typography variant="bodySmall" lightened>These estimates leave your books, ratified budget and monthly forecast unchanged.</Typography>
    </Panel>
  );
}

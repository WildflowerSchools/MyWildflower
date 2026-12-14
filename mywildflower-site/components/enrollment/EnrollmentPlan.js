// On Enrollment: the enrollment plan and tuition schedule the school's board approved in its annual plan,
// against the children enrolled so far. Scenarios and changes happen in the annual plan.
import { useEffect, useState } from "react";
import { Box, Chip } from "@mui/material";
import { Card, Stack, Typography, Link } from "@ui";
import { planApi, money } from "@lib/plan";

export default function EnrollmentPlan({ schoolId, kids }) {
  const [d, setD] = useState(null);
  useEffect(() => { if (schoolId) planApi.adopted(schoolId).then(setD).catch(() => setD({ years: [] })); }, [schoolId]);
  if (!d) return null;
  const year = d.years.find((y) => y.plan || y.tuition);
  const planLink = <Link href={`/school/${schoolId}/plan`}>annual plan</Link>;
  if (!year) {
    return (
      <Typography variant="bodySmall" lightened>
        Plan how many children to enroll, and your tuition, in your {planLink}. Once your board approves it, it shows here.
      </Typography>
    );
  }
  // Children enrolled for the plan's year (a child with no school year set counts too).
  const thisYear = kids.filter((c) => c.stage === "enrolled" && (!c.session || c.session === year.fiscalLabel));
  const same = (a, b) => (a || "").trim().toLowerCase() === (b || "").trim().toLowerCase();
  const enrolled = (name) => thisYear.filter((c) => same(c.program, name)).length;
  const unassigned = thisYear.filter((c) => !(year.plan?.programs || []).some((p) => same(c.program, p.name))).length;
  return (
    <Card>
      <Stack spacing={1.5}>
        <Box sx={{ display: "flex", gap: 1, alignItems: "center", flexWrap: "wrap" }}>
          <Typography variant="h4" bold>Enrollment plan, {year.fiscalLabel}</Typography>
          {year.waiting ? <Chip size="small" color="info" label="A change is with the board" /> : null}
          <Box sx={{ ml: "auto" }}><Link href={`/school/${schoolId}/plan`}><Typography variant="bodySmall">Open the annual plan</Typography></Link></Box>
        </Box>
        {year.plan ? (
          <Stack spacing={0.75}>
            {year.plan.programs.map((p) => {
              const n = enrolled(p.name);
              return (
                <Box key={p.name} sx={{ display: "flex", gap: 2, alignItems: "center" }}>
                  <Box sx={{ flex: 1 }}><Typography variant="bodyRegular">{p.name}</Typography></Box>
                  <Typography variant="bodyRegular" bold style={{ color: n < p.students ? "#C2410C" : "#007E77" }}>{n} enrolled of {p.students} planned</Typography>
                  <Typography variant="bodySmall" lightened>{p.seats} seats</Typography>
                </Box>
              );
            })}
            {unassigned ? <Typography variant="bodySmall" lightened>{unassigned} enrolled {unassigned === 1 ? "child isn't" : "children aren't"} in one of the plan's programs.</Typography> : null}
            <Typography variant="bodySmall" lightened>From the budget your board approved{year.plan.approvedOn ? ` on ${year.plan.approvedOn}` : ""}.</Typography>
          </Stack>
        ) : <Typography variant="bodySmall" lightened>Your board hasn't approved an enrollment plan for this year yet.</Typography>}
        {year.tuition ? (
          <Stack spacing={0.5}>
            <Typography variant="bodyRegular" bold>Tuition{year.tuition.approvedOn ? `, adopted ${year.tuition.approvedOn}` : ""}</Typography>
            {year.tuition.rates.map((r, i) => <Typography key={i} variant="bodySmall">{r.program}{r.option ? `, ${r.option}` : ""}: {money(r.annual)} a year</Typography>)}
            {year.tuition.fees.map((f) => <Typography key={f.name} variant="bodySmall">{f.name}: {money(f.perStudent)} a year</Typography>)}
            {year.tuition.mix.moderate || year.tuition.mix.reduced ? (
              <Typography variant="bodySmall" lightened>Flexible tuition: moderate {year.tuition.moderateDiscount}% less, reduced {year.tuition.reducedDiscount}% less.</Typography>
            ) : null}
          </Stack>
        ) : null}
      </Stack>
    </Card>
  );
}

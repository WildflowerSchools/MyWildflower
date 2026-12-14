import { Card, Stack, Typography, Button, Icon } from "@ui";

// Startup Journey milestones and the school facts Field Guide keeps (Dec 14 2026). Gate milestones write to Field Guide
// when they are completed (server: platform/plan/journey.ts); the others are answered on the founding plan's
// "Startup Journey" step. Same titles as the server's list.
const WRITTEN = [
  [/^complete (the )?visioning advice process/i, "Completing it records the date in Field Guide and moves your school to the planning stage."],
  [/^complete (the )?planning advice process/i, "Completing it records the date in Field Guide and marks your founding plan's answers decided."],
  [/^sign (the )?wildflower network membership agreement/i, "Completing it moves your school to the startup stage in Field Guide."],
];
const ON_PROFILE = [
  /startup operations handbook/i, /research licensing process/i, /licensing application/i, /state specific tax-exemptions/i,
  /open a bank account/i, /prepare school calendar/i, /purchase employee benefits/i, /sunlight loan/i,
];

/** What a milestone records in Field Guide: { written } when completing it writes there, { profile } when the school answers it. */
export const milestoneFacts = (milestone) => {
  const title = String(milestone?.attributes?.title || "").trim();
  const written = WRITTEN.find(([re]) => re.test(title));
  if (written) return { written: written[1] };
  if (ON_PROFILE.some((re) => re.test(title))) return { profile: true };
  return null;
};

const SchoolFactsCallout = ({ milestone, schoolId }) => {
  const facts = milestoneFacts(milestone);
  if (!facts) return null;
  return (
    <Card variant="lightened" size="small">
      <Stack direction="row" spacing={4} alignItems="center" justifyContent="space-between">
        <Stack direction="row" spacing={3} alignItems="center">
          <Icon type="buildingHouse" variant="primary" />
          <Stack spacing={1}>
            <Typography variant="bodyRegular" bold>
              {facts.written ? "Kept in your school's record" : "Record what you decide"}
            </Typography>
            <Typography variant="bodySmall" lightened>
              {facts.written || "When this is done, add the details to your founding plan's Startup Journey step. They are kept in Field Guide with the rest of your school's facts."}
            </Typography>
          </Stack>
        </Stack>
        {facts.profile && schoolId ? (
          <a href={`/school/${encodeURIComponent(schoolId)}/profile?step=startup`} style={{ textDecoration: "none" }}>
            <Button small>
              <Typography variant="bodyRegular" bold light>Record it</Typography>
            </Button>
          </a>
        ) : null}
      </Stack>
    </Card>
  );
};

export default SchoolFactsCallout;

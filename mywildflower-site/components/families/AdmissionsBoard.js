// Families, Admissions tab: the pipeline as a kanban, from first inquiry to enrolled (the same steps as the Transparent
// Classroom workflow), with a + on each stage to add a family there. This school year's students are on Students.
import { useState } from "react";
import { useRouter } from "next/router";
import { Alert, Box, Chip, IconButton, Tooltip } from "@mui/material";
import { Card, Stack, Typography, Button, Link, Icon } from "@ui";
import { STAGES, CLOSED_STAGES, ageOn, when } from "@lib/enrollment";
import { schoolYears } from "@lib/enrollmentOutlook";
import AddFamilyPanel from "@components/enrollment/AddFamilyPanel";

export default function AdmissionsBoard({ schoolId, board }) {
  const router = useRouter();
  const [addingTo, setAddingTo] = useState(null);
  const [showClosed, setShowClosed] = useState(false);
  const settings = board?.settings;
  const kids = board?.children || [];
  const now = schoolYears().now;
  const applyLink = settings?.slug && typeof window !== "undefined" ? `${window.location.origin}/apply/${settings.slug}` : null;

  const column = (s) => {
    const list = kids.filter((c) => c.stage === s.key && !(c.stage === "enrolled" && (!c.session || c.session === now)));
    return (
      <Box key={s.key} sx={{ minWidth: 220, flex: "1 0 220px" }}>
        <Stack spacing={1.5}>
          <Stack direction="row" spacing={1} alignItems="center">
            <Typography variant="bodyRegular" bold>{s.label}</Typography>
            <Chip size="small" label={list.length} />
            {STAGES.some((x) => x.key === s.key) ? (
              <Tooltip title={`Add a family at ${s.label}`}>
                <IconButton size="small" aria-label={`Add a family at ${s.label}`} onClick={() => setAddingTo(s.key)} sx={{ ml: "auto !important" }}>
                  <Icon type="plus" size="small" variant="primary" />
                </IconButton>
              </Tooltip>
            ) : null}
          </Stack>
          {s.hint ? <Typography variant="bodySmall" lightened>{s.hint}</Typography> : null}
          {list.map((c) => (
            <Link key={c.id} href={`/school/${schoolId}/enrollment/${c.id}`}>
              <Card size="small" sx={{ p: 2, cursor: "pointer" }}>
                <Stack spacing={0.5}>
                  <Typography variant="bodyRegular" bold highlight>{c.childName}</Typography>
                  <Typography variant="bodySmall" lightened>{[ageOn(c.birthday), c.program?.split(":")[0], c.guardianName].filter(Boolean).join(" · ") || " "}</Typography>
                  {c.session ? <Typography variant="bodySmall">Starting {c.session}</Typography> : null}
                  {c.stage === "visit" && c.visitOn ? <Typography variant="bodySmall">Visit {when(c.visitOn)}</Typography> : null}
                  {c.formsTotal ? <Typography variant="bodySmall">Forms {c.formsDone} of {c.formsTotal}</Typography> : null}
                  {c.cameFrom === "application" && c.stage === "applied" ? <Chip size="small" color="primary" variant="outlined" label="Applied online" /> : null}
                </Stack>
              </Card>
            </Link>
          ))}
        </Stack>
      </Box>
    );
  };

  return (
    <Stack spacing={3}>
      <Alert severity="info">
        {settings?.admissions === "transparent_classroom" ? (
          <>Your school takes applications in Transparent Classroom. Its applications show here once it's connected; change their state in Transparent Classroom. You can add families who haven't applied yet here too.</>
        ) : settings?.admissions === "other" ? (
          <>Your school takes applications in {settings.admissionsOther || "another system"}. Track families here as they move along.</>
        ) : settings?.admissions === "mywildflower" ? (
          applyLink && settings?.accepting ? (
            <>Families apply at <Link href={applyLink}>{applyLink}</Link> and show up here under Applied.</>
          ) : (
            <>Your application page isn't taking applications right now. Turn it on in <Link href={`/school/${schoolId}/families?tab=settings`}>Families settings</Link>.</>
          )
        ) : (
          <>Choose where families apply (Transparent Classroom, MyWildflower or something else) in <Link href={`/school/${schoolId}/families?tab=settings`}>Families settings</Link>.</>
        )}
      </Alert>
      <Box sx={{ display: "flex", gap: 3, overflowX: "auto", pb: 2 }}>{STAGES.map(column)}</Box>
      {kids.some((c) => CLOSED_STAGES.some((s) => s.key === c.stage)) ? (
        <Box>
          <Button small variant="text" onClick={() => setShowClosed(!showClosed)}>
            <Typography variant="bodySmall">{showClosed ? "Hide" : "Show"} declined and withdrawn</Typography>
          </Button>
          {showClosed ? <Box sx={{ display: "flex", gap: 3, mt: 2 }}>{CLOSED_STAGES.map(column)}</Box> : null}
        </Box>
      ) : null}
      <AddFamilyPanel
        open={!!addingTo}
        stage={addingTo}
        schoolId={schoolId}
        settings={settings}
        applyLink={settings?.accepting ? applyLink : null}
        onClose={() => setAddingTo(null)}
        onAdded={(id) => { setAddingTo(null); router.push(`/school/${schoolId}/enrollment/${id}`); }}
      />
    </Stack>
  );
}

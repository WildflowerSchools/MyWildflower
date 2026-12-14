// Families (Matt, Dec 13 2026): every family the school knows, from first inquiry to alumni, grouped from the
// enrollment records (children who share a main parent or guardian). Each opens to the family's own page.
import { useEffect, useState } from "react";
import { useRouter } from "next/router";
import { serverSideTranslations } from "next-i18next/serverSideTranslations";
import { Alert, Box, Chip, Skeleton, TextField, ToggleButton, ToggleButtonGroup } from "@mui/material";
import { PageContainer, Card, Stack, Typography, Link, Button } from "@ui";
import useAuth from "@lib/utils/useAuth";
import { enrollmentApi, stageLabel } from "@lib/enrollment";
import { FAMILY_STATUS, familiesFrom } from "@lib/families";

export default function Families() {
  const router = useRouter();
  const { schoolId } = router.query;
  useAuth("/login");
  const [board, setBoard] = useState(null);
  const [error, setError] = useState(null);
  const [show, setShow] = useState("current");
  const [find, setFind] = useState("");

  useEffect(() => {
    if (!schoolId) return;
    enrollmentApi.board(schoolId).then(setBoard, (e) => setError(e.message));
  }, [schoolId]);

  const all = familiesFrom(board?.children || []);
  const counts = Object.fromEntries(Object.keys(FAMILY_STATUS).map((k) => [k, all.filter((f) => f.status === k).length]));
  const q = find.trim().toLowerCase();
  const list = all.filter((f) => (show === "all" || f.status === show || (show === "current" && f.status === "incoming"))
    && (!q || [f.name, f.guardian2Name, ...f.children.map((c) => c.childName)].some((x) => (x || "").toLowerCase().includes(q))));

  return (
    <PageContainer title="Families">
      <Stack spacing={3}>
        <Stack direction="row" justifyContent="space-between" alignItems="center" spacing={2} flexWrap="wrap">
          <Typography variant="h3" bold>Families</Typography>
          <Link href={`/school/${schoolId}/enrollment?tab=admissions`}>
            <Button small variant="light"><Typography variant="bodySmall" bold>Add a family in Admissions</Typography></Button>
          </Link>
        </Stack>
        {error ? <Alert severity="error">{error}</Alert> : null}
        <Stack direction="row" spacing={2} alignItems="center" flexWrap="wrap" useFlexGap>
          <ToggleButtonGroup size="small" exclusive value={show} onChange={(_, v) => v && setShow(v)}>
            <ToggleButton value="current">Enrolled ({counts.current + counts.incoming || 0})</ToggleButton>
            <ToggleButton value="applying">In admissions ({counts.applying || 0})</ToggleButton>
            <ToggleButton value="alumni">Alumni ({counts.alumni || 0})</ToggleButton>
            <ToggleButton value="all">All ({all.length})</ToggleButton>
          </ToggleButtonGroup>
          <TextField size="small" placeholder="Find a family or child" value={find} onChange={(e) => setFind(e.target.value)} sx={{ minWidth: 240 }} />
        </Stack>
        {!board ? <Skeleton height={300} /> : !list.length ? (
          <Typography variant="bodySmall" lightened>No families here yet.</Typography>
        ) : (
          <Box sx={{ display: "grid", gridTemplateColumns: { xs: "1fr", sm: "1fr 1fr", lg: "1fr 1fr 1fr" }, gap: 2, alignItems: "start" }}>
            {list.map((f) => (
              <Link key={f.id} href={`/school/${schoolId}/families/${f.id}`}>
                <Card size="small" sx={{ p: 2, cursor: "pointer" }}>
                  <Stack spacing={0.75}>
                    <Stack direction="row" spacing={1} alignItems="center" justifyContent="space-between">
                      <Typography variant="bodyRegular" bold highlight>{f.name}</Typography>
                      <Chip size="small" label={FAMILY_STATUS[f.status].label} color={FAMILY_STATUS[f.status].color} variant={f.status === "current" ? "filled" : "outlined"} />
                    </Stack>
                    {f.guardian2Name ? <Typography variant="bodySmall" lightened>and {f.guardian2Name}</Typography> : null}
                    {f.children.map((c) => (
                      <Typography key={c.id} variant="bodySmall">
                        {c.childName}{c.program ? ` · ${c.program.split(":")[0]}` : ""}{c.stage !== "enrolled" ? ` · ${stageLabel(c.stage)}` : ""}
                      </Typography>
                    ))}
                  </Stack>
                </Card>
              </Link>
            ))}
          </Box>
        )}
      </Stack>
    </PageContainer>
  );
}

export async function getServerSideProps({ locale }) {
  return { props: { ...(await serverSideTranslations(locale, ["common"])) } };
}

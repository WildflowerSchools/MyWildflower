// Staff: the material types draft feedback knows (guide, objectives, reviewer notes), and adding one.
import { useState } from "react";
import { useRouter } from "next/router";
import { Stack, Alert, Skeleton, Button, Chip, TextField, MenuItem, Box, Table, TableHead, TableBody, TableRow, TableCell, TableContainer } from "@mui/material";
import { serverSideTranslations } from "next-i18next/serverSideTranslations";
import { Card, Typography, Link } from "@ui";
import StaffPage from "@components/library/StaffPage";
import { useLibraryAccess } from "@components/library/LibraryPage";
import { useStaffGet, useAction } from "@components/library/StaffKit";
import { RubricEditor, useTypeJobs } from "@components/library/TypeEditor";
import { fullDate } from "@lib/library";
import { staffApi } from "@lib/libraryStaff";

const STARTER =
  "**Purpose.** \n\n**Audience.** \n\n**Must-have elements.**\n1. \n\n**Common mistakes.**\n- \n\n**Tone.** \n\n**Wildflower-specific considerations.**\n- ";

const Types = () => {
  const { ready } = useLibraryAccess();
  const router = useRouter();
  const q = useStaffGet(ready, "/types");
  const jobs = useTypeJobs(ready);
  const act = useAction();
  const [n, setN] = useState({ key: "", name: "", jobKey: "", guideMd: STARTER, rubric: [{ criterion: "", description: "" }] });
  const create = () =>
    act.run(async () => {
      const t = await staffApi.post("/types", { ...n, jobKey: n.jobKey || null, rubric: n.rubric.filter((r) => r.criterion) });
      router.push(`/library/admin/types/${t.id}`);
    });
  const toggle = (t) =>
    act.run(async () => {
      await staffApi.patch(`/types/${t.id}`, { active: !t.active });
      await q.reload();
    });
  return (
    <StaffPage
      section="types"
      title="Material types"
      blurb="Each type is a kind of document teacher leaders can get feedback on: what good looks like, the objectives it is scored on, and notes for the reviewer."
    >
      <Link href="/library/admin/base-prompt">
        <Typography variant="bodySmall">Edit the base prompt every type inherits</Typography>
      </Link>
      {q.error ? <Alert severity="error">{q.error}</Alert> : null}
      {!q.data && !q.error ? <Skeleton variant="rounded" height={240} /> : null}
      {q.data ? (
        <TableContainer>
          <Table size="small">
            <TableHead>
              <TableRow>
                <TableCell>Type</TableCell>
                <TableCell>Job</TableCell>
                <TableCell>Version</TableCell>
                <TableCell>Model</TableCell>
                <TableCell>Drafts</TableCell>
                <TableCell>Updated</TableCell>
                <TableCell />
              </TableRow>
            </TableHead>
            <TableBody>
              {q.data.types.map((t) => (
                <TableRow key={t.id} sx={{ opacity: t.active ? 1 : 0.6 }}>
                  <TableCell>
                    <Link href={`/library/admin/types/${t.id}`}>
                      <Typography variant="bodySmall" bold>
                        {t.name}
                      </Typography>
                    </Link>{" "}
                    {!t.active ? <Chip size="small" label="inactive" /> : null}
                    <Typography variant="bodySmall" lightened>
                      {t.shortDescription}
                    </Typography>
                  </TableCell>
                  <TableCell>
                    <Typography variant="bodySmall">{jobs.find((j) => j.key === t.jobKey)?.name || t.jobKey}</Typography>
                  </TableCell>
                  <TableCell>v{t.version}</TableCell>
                  <TableCell>
                    <Typography variant="bodySmall">
                      {t.model || "default"}
                      {t.reasoningEffort ? ` / ${t.reasoningEffort}` : ""}
                    </Typography>
                  </TableCell>
                  <TableCell>{t.submissionCount ?? 0}</TableCell>
                  <TableCell>
                    <Typography variant="bodySmall">{fullDate(t.updatedAt)}</Typography>
                    <Typography variant="bodySmall" lightened>
                      {t.updatedBy}
                    </Typography>
                  </TableCell>
                  <TableCell>
                    <Button size="small" disabled={act.busy} onClick={() => toggle(t)}>
                      {t.active ? "Deactivate" : "Activate"}
                    </Button>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </TableContainer>
      ) : null}
      <Card>
        <Stack spacing={2}>
          <Typography variant="h4" bold>
            Add a material type
          </Typography>
          <Box sx={{ display: "grid", gap: 2, gridTemplateColumns: { xs: "1fr", md: "1fr 1fr 1fr" } }}>
            <TextField size="small" label="Key (lowercase, underscores)" value={n.key} onChange={(e) => setN({ ...n, key: e.target.value })} error={!!n.key && !/^[a-z][a-z0-9_]*$/.test(n.key)} />
            <TextField size="small" label="Name" value={n.name} onChange={(e) => setN({ ...n, name: e.target.value })} />
            <TextField size="small" select label="Job" value={n.jobKey} onChange={(e) => setN({ ...n, jobKey: e.target.value })}>
              <MenuItem value="">None</MenuItem>
              {jobs.map((j) => (
                <MenuItem key={j.key} value={j.key}>
                  {j.name}
                </MenuItem>
              ))}
            </TextField>
          </Box>
          <TextField label="What good looks like (Markdown)" multiline minRows={8} value={n.guideMd} onChange={(e) => setN({ ...n, guideMd: e.target.value })} />
          <RubricEditor rubric={n.rubric} onChange={(rubric) => setN({ ...n, rubric })} />
          {act.error ? <Alert severity="error">{act.error}</Alert> : null}
          <Button variant="contained" sx={{ alignSelf: "flex-end" }} disabled={act.busy || !/^[a-z][a-z0-9_]*$/.test(n.key) || !n.name.trim()} onClick={create}>
            Create type
          </Button>
        </Stack>
      </Card>
    </StaffPage>
  );
};

export async function getServerSideProps({ locale }) {
  return { props: { ...(await serverSideTranslations(locale, ["common"])) } };
}

export default Types;

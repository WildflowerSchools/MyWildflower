// Staff: the base prompt every material type's draft feedback inherits, with its versions.
import { useEffect, useState } from "react";
import { Stack, Alert, Skeleton, Button, TextField, Box, Table, TableHead, TableBody, TableRow, TableCell } from "@mui/material";
import { serverSideTranslations } from "next-i18next/serverSideTranslations";
import { Card, Typography } from "@ui";
import StaffPage from "@components/library/StaffPage";
import { useLibraryAccess } from "@components/library/LibraryPage";
import { useStaffGet, useAction } from "@components/library/StaffKit";
import { fullDate } from "@lib/library";
import { staffApi } from "@lib/libraryStaff";

const BasePrompt = () => {
  const { ready } = useLibraryAccess();
  const q = useStaffGet(ready, "/base-prompt");
  const [text, setText] = useState("");
  const [note, setNote] = useState("");
  const [viewing, setViewing] = useState(null);
  const old = useStaffGet(ready && viewing !== null, viewing !== null ? `/base-prompt/${viewing}` : null);
  const [saved, setSaved] = useState(false);
  const act = useAction();
  useEffect(() => {
    if (q.data) setText(q.data.current.text);
  }, [q.data]);
  const d = q.data;
  const dirty = d && text !== d.current.text;
  return (
    <StaffPage
      section="types"
      title="Base prompt"
      crumbs={[{ label: "Material types", href: "/library/admin/types" }]}
      blurb="One prompt every material type inherits: the Wildflower voice, the values, and the rules for how the reviewer behaves. Each type adds its own guide, objectives and reviewer notes underneath. Saving creates a new version, and every review records which version it used."
    >
      {q.error ? <Alert severity="error">{q.error}</Alert> : null}
      {!d && !q.error ? <Skeleton variant="rounded" height={300} /> : null}
      {d ? (
        <Box sx={{ display: "grid", gap: 2, gridTemplateColumns: { xs: "1fr", md: "3fr 2fr" } }}>
          <Stack spacing={1.5}>
            <TextField
              label={`Base prompt (version ${d.current.version})`}
              multiline
              minRows={24}
              value={text}
              onChange={(e) => {
                setSaved(false);
                setText(e.target.value);
              }}
              inputProps={{ style: { fontFamily: "monospace", fontSize: 13 } }}
            />
            <TextField size="small" label="Change note" value={note} onChange={(e) => setNote(e.target.value)} />
            {act.error ? <Alert severity="error">{act.error}</Alert> : saved ? <Alert severity="success">Saved as a new version.</Alert> : null}
            <Stack direction="row" spacing={1} justifyContent="flex-end">
              <Button variant="outlined" disabled={!dirty} onClick={() => setText(d.current.text)}>
                Discard
              </Button>
              <Button
                variant="contained"
                disabled={!dirty || act.busy}
                onClick={() =>
                  act.run(async () => {
                    await staffApi.post("/base-prompt", { text, note });
                    setNote("");
                    await q.reload();
                    setSaved(true);
                  })
                }
              >
                Save as new version
              </Button>
            </Stack>
          </Stack>
          <Stack spacing={1.5}>
            <Table size="small">
              <TableHead>
                <TableRow>
                  <TableCell>Version</TableCell>
                  <TableCell>Note</TableCell>
                  <TableCell>By</TableCell>
                  <TableCell>When</TableCell>
                </TableRow>
              </TableHead>
              <TableBody>
                {d.versions.map((v) => (
                  <TableRow key={v.version} hover selected={viewing === v.version} sx={{ cursor: "pointer" }} onClick={() => setViewing(v.version)}>
                    <TableCell>v{v.version}</TableCell>
                    <TableCell>
                      <Typography variant="bodySmall">{v.note}</Typography>
                    </TableCell>
                    <TableCell>
                      <Typography variant="bodySmall">{v.createdBy}</Typography>
                    </TableCell>
                    <TableCell>
                      <Typography variant="bodySmall">{fullDate(v.createdAt)}</Typography>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
            {viewing !== null && old.data ? (
              <Card variant="lightened" size="small">
                <Stack spacing={1}>
                  <Stack direction="row" justifyContent="space-between" alignItems="center">
                    <Typography variant="bodySmall" bold>
                      Version {viewing}
                    </Typography>
                    <Button size="small" onClick={() => setText(old.data.text)}>
                      Load into editor
                    </Button>
                  </Stack>
                  <Box component="pre" sx={{ m: 0, maxHeight: 400, overflow: "auto", fontSize: 12, whiteSpace: "pre-wrap" }}>
                    {old.data.text}
                  </Box>
                </Stack>
              </Card>
            ) : null}
          </Stack>
        </Box>
      ) : null}
    </StaffPage>
  );
};

export async function getServerSideProps({ locale }) {
  return { props: { ...(await serverSideTranslations(locale, ["common"])) } };
}

export default BasePrompt;

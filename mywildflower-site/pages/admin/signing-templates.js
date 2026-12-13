// The agreements MyWildflower can send for e-signature (Admin > Signing templates). Each is a SignWell
// template; its signer roles (placeholders) are read from SignWell when it is saved. "Wildflower sends"
// templates (like the membership agreement) go out from the support team; "School sends" ones a school
// can send itself. MyWildflower administrators edit the list.
import { useEffect, useState } from "react";
import { Alert, Box, Card, Chip, FormControlLabel, MenuItem, Skeleton, Stack, Switch, TextField, Button } from "@mui/material";
import { serverSideTranslations } from "next-i18next/serverSideTranslations";
import { PageContainer, Typography } from "@ui";
import { useUserContext } from "@lib/useUserContext";
import useAuth from "@lib/utils/useAuth";
import { signApi } from "@lib/signatures";

const blank = { key: "", title: "", about: "", signwellTemplateId: "", placeholders: "", schoolNameField: "", sentBy: "wildflower", position: 100, active: true };

export default function SigningTemplates() {
  const { currentUser } = useUserContext();
  useAuth("/login?next=/admin/signing-templates");
  const [data, setData] = useState(null);
  const [error, setError] = useState(null);
  const [edit, setEdit] = useState(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    signApi.templates().then(setData).catch((e) => setError(e.message));
  }, []);

  const save = async () => {
    setSaving(true);
    setError(null);
    try {
      setData(await signApi.saveTemplate(edit.key.trim(), edit));
      setEdit(null);
    } catch (e) {
      setError(e.message);
    } finally {
      setSaving(false);
    }
  };
  const remove = async (key) => {
    if (!window.confirm("Delete this signing template? Agreements already sent stay as they are.")) return;
    try {
      setData(await signApi.deleteTemplate(key));
    } catch (e) {
      setError(e.message);
    }
  };

  if (!currentUser || !data) {
    return (
      <PageContainer title="Signing templates">
        {error ? <Alert severity="error">{error}</Alert> : <Skeleton height={200} />}
      </PageContainer>
    );
  }
  if (!data.canEdit) {
    return (
      <PageContainer title="Signing templates">
        <Alert severity="info">MyWildflower administrators manage the signing templates.</Alert>
      </PageContainer>
    );
  }

  return (
    <PageContainer isAdmin title="Signing templates">
      <Stack spacing={4}>
        <Stack direction="row" justifyContent="space-between" alignItems="center">
          <Typography variant="h3" bold>
            Signing templates
          </Typography>
          <Button variant="contained" onClick={() => setEdit({ ...blank })}>
            Add a template
          </Button>
        </Stack>
        <Typography variant="bodyRegular" lightened>
          Agreements MyWildflower sends for e-signature through SignWell. Make the template in SignWell first (with a signer
          role for each person who signs), then add its id here. Schools send theirs from School documents.
        </Typography>
        {!data.signWellConnected ? <Alert severity="info">SignWell isn't connected yet (SIGNWELL_TOKEN is not set).</Alert> : null}
        {data.testMode ? <Alert severity="warning">Test mode: documents are sent as SignWell tests until SIGNWELL_LIVE=1 is set.</Alert> : null}
        {error ? <Alert severity="error" onClose={() => setError(null)}>{error}</Alert> : null}

        {edit ? (
          <Card>
            <Box p={3}>
              <Stack spacing={2}>
                <Typography variant="bodyLarge" bold>{edit.existing ? "Edit template" : "New template"}</Typography>
                <Stack direction={{ xs: "column", md: "row" }} spacing={2}>
                  <TextField size="small" label="Key" helperText="Short name: lowercase letters, numbers, dashes" value={edit.key}
                    onChange={(e) => setEdit({ ...edit, key: e.target.value })} disabled={!!edit.existing} />
                  <TextField size="small" label="Title" value={edit.title} onChange={(e) => setEdit({ ...edit, title: e.target.value })} sx={{ flexGrow: 1 }} />
                  <TextField size="small" select label="Who sends it" value={edit.sentBy} onChange={(e) => setEdit({ ...edit, sentBy: e.target.value })} sx={{ minWidth: 170 }}>
                    <MenuItem value="wildflower">Wildflower sends</MenuItem>
                    <MenuItem value="school">School sends</MenuItem>
                  </TextField>
                </Stack>
                <TextField size="small" label="SignWell template id (or link)" value={edit.signwellTemplateId}
                  onChange={(e) => setEdit({ ...edit, signwellTemplateId: e.target.value })} />
                <Stack direction={{ xs: "column", md: "row" }} spacing={2}>
                  <TextField size="small" label="Signer roles" helperText="Read from SignWell when it can be; otherwise list them, e.g. School, Wildflower"
                    value={Array.isArray(edit.placeholders) ? edit.placeholders.join(", ") : edit.placeholders}
                    onChange={(e) => setEdit({ ...edit, placeholders: e.target.value })} sx={{ flexGrow: 1 }} />
                  <TextField size="small" label="School name field (optional)" helperText="The SignWell field's API id to fill with the school's name"
                    value={edit.schoolNameField || ""} onChange={(e) => setEdit({ ...edit, schoolNameField: e.target.value })} />
                </Stack>
                <TextField size="small" label="What it's for" multiline minRows={2} value={edit.about}
                  onChange={(e) => setEdit({ ...edit, about: e.target.value })} />
                <Stack direction="row" spacing={2} alignItems="center">
                  <TextField size="small" type="number" label="Order" value={edit.position} sx={{ width: 100 }}
                    onChange={(e) => setEdit({ ...edit, position: e.target.value })} />
                  <FormControlLabel label="Switched on" control={<Switch checked={edit.active} onChange={(e) => setEdit({ ...edit, active: e.target.checked })} />} />
                </Stack>
                <Stack direction="row" spacing={2}>
                  <Button variant="contained" disabled={saving || !edit.key.trim() || !edit.title.trim() || !edit.signwellTemplateId.trim()} onClick={save}>
                    {saving ? "Saving…" : "Save"}
                  </Button>
                  <Button onClick={() => setEdit(null)}>Cancel</Button>
                </Stack>
              </Stack>
            </Box>
          </Card>
        ) : null}

        <Card>
          {data.templates.length ? (
            data.templates.map((t, i) => (
              <Box key={t.key} p={3} sx={{ borderTop: i ? "1px solid #EAEAEA" : "none" }}>
                <Stack direction={{ xs: "column", md: "row" }} justifyContent="space-between" spacing={2}>
                  <Stack spacing={0.5}>
                    <Stack direction="row" spacing={1} alignItems="center" flexWrap="wrap" useFlexGap>
                      <Typography variant="bodyRegular" bold>{t.title}</Typography>
                      <Chip size="small" variant="outlined" label={t.sentBy === "school" ? "School sends" : "Wildflower sends"} />
                      {t.placeholders.map((p) => <Chip key={p} size="small" label={p} />)}
                      {!t.active ? <Chip size="small" color="warning" label="Off" /> : null}
                    </Stack>
                    <Typography variant="bodySmall" lightened>{t.key}{t.about ? ` · ${t.about}` : ""}</Typography>
                  </Stack>
                  <Stack direction="row" spacing={1}>
                    <Button size="small" onClick={() => setEdit({ ...t, schoolNameField: t.schoolNameField || "", existing: true })}>Edit</Button>
                    <Button size="small" color="error" onClick={() => remove(t.key)}>Delete</Button>
                  </Stack>
                </Stack>
              </Box>
            ))
          ) : (
            <Box p={3}><Typography variant="bodyRegular" lightened>No signing templates yet. Add the membership agreement first.</Typography></Box>
          )}
        </Card>
      </Stack>
    </PageContainer>
  );
}

export async function getServerSideProps({ locale }) {
  return { props: { ...(await serverSideTranslations(locale, ["common"])) } };
}

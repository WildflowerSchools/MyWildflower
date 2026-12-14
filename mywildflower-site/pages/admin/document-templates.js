// The Wildflower templates schools start their documents from (Admin > Document templates). Each is a
// Google Doc, Sheet or Slides file that MyWildflower copies for a school; the service account must be able
// to open it. MyWildflower administrators edit the list; everyone signed in sees the switched-on ones.
import { useEffect, useState } from "react";
import { Alert, Box, Card, Checkbox, Chip, FormControlLabel, MenuItem, Skeleton, Stack, Switch, TextField, Button } from "@mui/material";
import { serverSideTranslations } from "next-i18next/serverSideTranslations";
import { PageContainer, Typography } from "@ui";
import { useUserContext } from "@lib/useUserContext";
import useAuth from "@lib/utils/useAuth";
import { docsApi, DOC_STAGES, kindLabel } from "@lib/schoolDocs";

const blank = { key: "", title: "", about: "", link: "", kind: "document", stages: [], position: 100, active: true, prefill: null };
const PREFILLS = [
  { value: "", label: "Copied as it is" },
  { value: "visioning-album", label: "Filled in as a Visioning Album" },
  { value: "planning-album", label: "Filled in as a Planning Album" },
];

export default function DocumentTemplates() {
  const { currentUser } = useUserContext();
  useAuth("/login?next=/admin/document-templates");
  const [data, setData] = useState(null);
  const [error, setError] = useState(null);
  const [edit, setEdit] = useState(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    docsApi.templates().then(setData).catch((e) => setError(e.message));
  }, []);

  const save = async () => {
    setSaving(true);
    setError(null);
    try {
      setData(await docsApi.saveTemplate(edit.key.trim(), edit));
      setEdit(null);
    } catch (e) {
      setError(e.message);
    } finally {
      setSaving(false);
    }
  };
  const remove = async (key) => {
    if (!window.confirm("Delete this template? Schools keep the copies they already made.")) return;
    try {
      setData(await docsApi.deleteTemplate(key));
    } catch (e) {
      setError(e.message);
    }
  };

  if (!currentUser || !data) {
    return (
      <PageContainer title="Document templates">
        {error ? <Alert severity="error">{error}</Alert> : <Skeleton height={200} />}
      </PageContainer>
    );
  }
  if (!data.canEdit) {
    return (
      <PageContainer title="Document templates">
        <Alert severity="info">MyWildflower administrators manage the document templates.</Alert>
      </PageContainer>
    );
  }

  return (
    <PageContainer isAdmin title="Document templates">
      <Stack spacing={4}>
        <Stack direction="row" justifyContent="space-between" alignItems="center">
          <Typography variant="h3" bold>
            Document templates
          </Typography>
          <Button variant="contained" onClick={() => setEdit({ ...blank })}>
            Add a template
          </Button>
        </Stack>
        <Typography variant="bodyRegular" lightened>
          Schools start their own documents from these. MyWildflower copies the file into the school's folder in Google Drive
          and shares it with everyone at the school. The service account must be able to open each template.
        </Typography>
        {error ? <Alert severity="error" onClose={() => setError(null)}>{error}</Alert> : null}

        {edit ? (
          <Card>
            <Box p={3}>
              <Stack spacing={2}>
                <Typography variant="bodyLarge" bold>
                  {data.templates.some((t) => t.key === edit.key) ? "Edit template" : "New template"}
                </Typography>
                <Stack direction={{ xs: "column", md: "row" }} spacing={2}>
                  <TextField size="small" label="Key" helperText="Short name: lowercase letters, numbers, dashes" value={edit.key}
                    onChange={(e) => setEdit({ ...edit, key: e.target.value })} disabled={data.templates.some((t) => t.key === edit.key && edit.existing)} />
                  <TextField size="small" label="Title" value={edit.title} onChange={(e) => setEdit({ ...edit, title: e.target.value })} sx={{ flexGrow: 1 }} />
                  <TextField size="small" select label="Kind" value={edit.kind} onChange={(e) => setEdit({ ...edit, kind: e.target.value })} sx={{ minWidth: 120 }}>
                    <MenuItem value="document">Doc</MenuItem>
                    <MenuItem value="spreadsheets">Sheet</MenuItem>
                    <MenuItem value="presentation">Slides</MenuItem>
                  </TextField>
                </Stack>
                <TextField size="small" label="Google link" placeholder="https://docs.google.com/document/d/…" value={edit.link}
                  onChange={(e) => setEdit({ ...edit, link: e.target.value })} />
                <TextField size="small" label="What it's for" multiline minRows={2} value={edit.about}
                  onChange={(e) => setEdit({ ...edit, about: e.target.value })} />
                <Stack direction="row" spacing={1} alignItems="center" flexWrap="wrap" useFlexGap>
                  <Typography variant="bodySmall">Stages:</Typography>
                  {DOC_STAGES.map((s) => (
                    <FormControlLabel key={s.value} label={s.label} control={
                      <Checkbox size="small" checked={edit.stages.includes(s.value)}
                        onChange={(e) => setEdit({ ...edit, stages: e.target.checked ? [...edit.stages, s.value] : edit.stages.filter((x) => x !== s.value) })} />
                    } />
                  ))}
                  <TextField size="small" type="number" label="Order" value={edit.position} sx={{ width: 100 }}
                    onChange={(e) => setEdit({ ...edit, position: e.target.value })} />
                  <FormControlLabel label="Switched on" control={<Switch checked={edit.active} onChange={(e) => setEdit({ ...edit, active: e.target.checked })} />} />
                </Stack>
                {edit.kind === "document" ? (
                  <TextField size="small" select label="A school's new copy is" value={edit.prefill || ""} sx={{ maxWidth: 360 }}
                    helperText="Albums start with the school's facts from its School profile written in."
                    onChange={(e) => setEdit({ ...edit, prefill: e.target.value || null })}>
                    {PREFILLS.map((p) => <MenuItem key={p.value} value={p.value}>{p.label}</MenuItem>)}
                  </TextField>
                ) : null}
                <Stack direction="row" spacing={2}>
                  <Button variant="contained" disabled={saving || !edit.key.trim() || !edit.title.trim() || !edit.link.trim()} onClick={save}>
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
                      <Chip size="small" variant="outlined" label={kindLabel(t.kind)} />
                      {t.stages.map((s) => <Chip key={s} size="small" label={DOC_STAGES.find((x) => x.value === s)?.label ?? s} />)}
                      {!t.active ? <Chip size="small" color="warning" label="Off" /> : null}
                      {t.prefill ? <Chip size="small" color="success" variant="outlined" label="Filled from school facts" /> : null}
                    </Stack>
                    <Typography variant="bodySmall" lightened>{t.key}{t.about ? ` · ${t.about}` : ""}</Typography>
                  </Stack>
                  <Stack direction="row" spacing={1}>
                    <a href={`https://docs.google.com/${t.kind}/d/${t.googleFileId}/edit`} target="_blank" rel="noreferrer"><Button size="small">Open</Button></a>
                    <Button size="small" onClick={() => setEdit({ ...t, link: `https://docs.google.com/${t.kind}/d/${t.googleFileId}/edit`, existing: true })}>Edit</Button>
                    <Button size="small" color="error" onClick={() => remove(t.key)}>Delete</Button>
                  </Stack>
                </Stack>
              </Box>
            ))
          ) : (
            <Box p={3}><Typography variant="bodyRegular" lightened>No templates yet.</Typography></Box>
          )}
        </Card>
      </Stack>
    </PageContainer>
  );
}

export async function getServerSideProps({ locale }) {
  return { props: { ...(await serverSideTranslations(locale, ["common"])) } };
}

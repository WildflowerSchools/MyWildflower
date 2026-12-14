// Filing links (Admin > Filing links): each state's government page for each filing hand-off, plus federal pages
// shown in every state. Wildflower's support team (staff, program staff, administrators) keeps them; schools see the
// ones for their state on each filing's page.
import { useEffect, useMemo, useState } from "react";
import { Alert, Button, Card, MenuItem, Skeleton, Stack, Table, TableBody, TableCell, TableHead, TableRow, TextField } from "@mui/material";
import { serverSideTranslations } from "next-i18next/serverSideTranslations";
import { PageContainer, Typography, Link } from "@ui";
import useAuth from "@lib/utils/useAuth";
import { filingsApi, fmtDate } from "@lib/filings";

const blank = { state: "US", handoff: "ein", label: "", url: "", note: "", position: 100, checkedOn: "" };

export default function FilingLinks() {
  useAuth("/login?next=/admin/filing-links");
  const [d, setD] = useState(null);
  const [error, setError] = useState(null);
  const [edit, setEdit] = useState(null);
  const [filter, setFilter] = useState("");
  const [saving, setSaving] = useState(false);
  useEffect(() => { filingsApi.links().then(setD, (e) => setError(e.message)); }, []);
  const title = useMemo(() => Object.fromEntries((d?.handoffs ?? []).map((h) => [h.key, h.title])), [d]);
  const set = (k) => (e) => setEdit({ ...edit, [k]: e.target.value });

  const save = async () => {
    setSaving(true); setError(null);
    try { setD(await filingsApi.saveLink({ ...edit, checkedOn: edit.checkedOn || null })); setEdit(null); } catch (e) { setError(e.message); } finally { setSaving(false); }
  };
  const remove = async (id) => {
    if (!window.confirm("Remove this link?")) return;
    try { setD(await filingsApi.deleteLink(id)); } catch (e) { setError(e.message); }
  };

  if (!d) return <PageContainer title="Filing links">{error ? <Alert severity="error">{error}</Alert> : <Skeleton height={200} />}</PageContainer>;
  const rows = d.links.filter((l) => !filter || l.state === filter);

  return (
    <PageContainer isAdmin title="Filing links">
      <Stack spacing={3}>
        <Stack direction="row" justifyContent="space-between" alignItems="center" spacing={2}>
          <Typography variant="h3" bold>Filing links</Typography>
          {d.canEdit ? <Button variant="contained" onClick={() => setEdit({ ...blank })}>Add a link</Button> : null}
        </Stack>
        <Typography variant="bodySmall" lightened>
          The government page for each filing, by state. Schools see their state's links (and the federal ones) on each filing's page. A state with no link shows a search and a Support@ link instead. Note when you last checked a page.
        </Typography>
        {!d.canEdit ? <Alert severity="info">Wildflower's support team keeps these links.</Alert> : null}
        {error ? <Alert severity="error" onClose={() => setError(null)}>{error}</Alert> : null}
        {edit ? (
          <Card variant="outlined" sx={{ p: 2 }}>
            <Stack spacing={2}>
              <Stack direction="row" spacing={2}>
                <TextField select size="small" label="State" value={edit.state} onChange={set("state")} sx={{ minWidth: 200 }}>
                  {d.states.map((s) => <MenuItem key={s.code} value={s.code}>{s.name}</MenuItem>)}
                </TextField>
                <TextField select size="small" label="Filing" value={edit.handoff} onChange={set("handoff")} fullWidth>
                  {d.handoffs.map((h) => <MenuItem key={h.key} value={h.key}>{h.title}</MenuItem>)}
                </TextField>
              </Stack>
              <TextField size="small" label="Label (what the page is, and whose)" value={edit.label} onChange={set("label")} />
              <TextField size="small" label="Address (https://…)" value={edit.url} onChange={set("url")} />
              <TextField size="small" label="Note for schools (optional)" value={edit.note || ""} onChange={set("note")} />
              <Stack direction="row" spacing={2}>
                <TextField size="small" type="number" label="Order" value={edit.position} onChange={set("position")} />
                <TextField size="small" type="date" label="Checked on" InputLabelProps={{ shrink: true }} value={edit.checkedOn || ""} onChange={set("checkedOn")} />
              </Stack>
              <Stack direction="row" spacing={1}>
                <Button variant="contained" disabled={saving} onClick={save}>{saving ? "Saving…" : "Save"}</Button>
                <Button onClick={() => setEdit(null)}>Cancel</Button>
              </Stack>
            </Stack>
          </Card>
        ) : null}
        <TextField select size="small" label="Show" value={filter} onChange={(e) => setFilter(e.target.value)} sx={{ maxWidth: 260 }}>
          <MenuItem value="">Every state</MenuItem>
          {d.states.map((s) => <MenuItem key={s.code} value={s.code}>{s.name}</MenuItem>)}
        </TextField>
        <Table size="small">
          <TableHead>
            <TableRow><TableCell>State</TableCell><TableCell>Filing</TableCell><TableCell>Link</TableCell><TableCell>Checked</TableCell><TableCell /></TableRow>
          </TableHead>
          <TableBody>
            {rows.map((l) => (
              <TableRow key={l.id}>
                <TableCell>{l.state === "US" ? "Federal" : l.state}</TableCell>
                <TableCell>{title[l.handoff] ?? l.handoff}</TableCell>
                <TableCell><Link href={l.url} target="_blank" rel="noopener noreferrer">{l.label}</Link>{l.note ? <Typography variant="bodyMini" lightened>{l.note}</Typography> : null}</TableCell>
                <TableCell>{fmtDate(l.checkedOn) ?? "—"}</TableCell>
                <TableCell align="right">
                  {d.canEdit ? (
                    <Stack direction="row" spacing={1} justifyContent="flex-end">
                      <Button size="small" onClick={() => setEdit({ ...l, checkedOn: l.checkedOn || "" })}>Edit</Button>
                      <Button size="small" color="error" onClick={() => remove(l.id)}>Remove</Button>
                    </Stack>
                  ) : null}
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </Stack>
    </PageContainer>
  );
}

export async function getServerSideProps({ locale }) {
  return { props: { ...(await serverSideTranslations(locale, ["common"])) } };
}

// Admin > Transparent Classroom: link schools to Wildflower's Transparent Classroom account (TC_API_TOKEN), so their
// students, families and applications show in Families. A school can also link itself with its own TC token in School
// settings. Administrators only; the server checks.
import { useEffect, useMemo, useState } from "react";
import { Alert, Box, Chip, MenuItem, Skeleton, Stack, TextField, ToggleButton, ToggleButtonGroup } from "@mui/material";
import { serverSideTranslations } from "next-i18next/serverSideTranslations";
import { PageContainer, Typography } from "@ui";
import useAuth from "@lib/utils/useAuth";
import { tcApi, syncedWhen } from "@lib/tc";

const norm = (s) => String(s || "").toLowerCase().replace(/^wildflower\s+/, "").replace(/montessori|school|[^a-z0-9]/g, "");

export default function TransparentClassroomAdmin() {
  useAuth("/login?next=/admin/transparent-classroom");
  const [d, setD] = useState(null);
  const [error, setError] = useState(null);
  const [show, setShow] = useState("tc");
  const [busy, setBusy] = useState(null);
  const load = () => tcApi.admin().then(setD, (e) => setError(e.message));
  useEffect(() => { load(); }, []);

  const guess = useMemo(() => {
    const m = new Map();
    for (const s of d?.schools || []) {
      const hits = (d?.tcSchools || []).filter((t) => norm(t.name) && norm(t.name) === norm(s.name));
      if (hits.length === 1) m.set(s.schoolKey, hits[0].id);
    }
    return m;
  }, [d]);

  const link = async (key, id) => {
    if (!id) return;
    setBusy(key); setError(null);
    try { await tcApi.adminLink(key, id); await load(); } catch (e) { setError(e.message); } finally { setBusy(null); }
  };
  const unlink = async (key) => {
    if (!window.confirm("Stop reading this school's Transparent Classroom? The children already copied stay in its records.")) return;
    setBusy(key); setError(null);
    try { await tcApi.disconnect(key); await load(); } catch (e) { setError(e.message); } finally { setBusy(null); }
  };

  const list = (d?.schools || []).filter((s) => show === "all" || (show === "linked" ? s.tcSchoolId : s.admissions === "transparent_classroom"));
  return (
    <PageContainer isAdmin title="Transparent Classroom">
      <Stack spacing={3} maxWidth={980}>
        <Typography variant="bodyLarge">
          Link a school to its Transparent Classroom school through Wildflower's account, so its students, families and applications show in
          Families and each child's academics can be read there. MyWildflower only reads from Transparent Classroom. A school can also connect
          itself with its own token in School settings.
        </Typography>
        {error ? <Alert severity="error" onClose={() => setError(null)}>{error}</Alert> : null}
        {!d ? <Skeleton height={300} /> : (
          <>
            {!d.wildflowerAccount ? (
              <Alert severity="warning">Wildflower's Transparent Classroom account isn't connected yet. Add its API token as the TC_API_TOKEN secret, then come back.</Alert>
            ) : d.tcError ? <Alert severity="warning">Transparent Classroom couldn't list the network's schools: {d.tcError}</Alert> : null}
            <ToggleButtonGroup size="small" exclusive value={show} onChange={(_, v) => v && setShow(v)}>
              <ToggleButton value="tc">Chose Transparent Classroom ({d.schools.filter((s) => s.admissions === "transparent_classroom").length})</ToggleButton>
              <ToggleButton value="linked">Linked ({d.schools.filter((s) => s.tcSchoolId).length})</ToggleButton>
              <ToggleButton value="all">All schools ({d.schools.length})</ToggleButton>
            </ToggleButtonGroup>
            {!list.length ? <Typography variant="bodySmall">No schools here.</Typography> : (
              <Box component="table" sx={{ borderCollapse: "collapse", width: "100%", "& td, & th": { textAlign: "left", py: 1, pr: 2, borderTop: "1px solid #EEE", fontSize: 14, verticalAlign: "top" } }}>
                <thead><tr><th>School</th><th>Transparent Classroom school</th><th>Last sync</th><th /></tr></thead>
                <tbody>
                  {list.map((s) => (
                    <tr key={s.schoolKey}>
                      <td>{s.name}{s.admissions === "transparent_classroom" ? null : <Chip size="small" sx={{ ml: 1 }} label={s.admissions ? `Admissions: ${s.admissions}` : "No admissions choice"} />}</td>
                      <td>
                        {s.ownToken ? <span>{s.tcSchoolName} (the school's own token)</span> : (
                          <TextField select size="small" sx={{ minWidth: 260 }} disabled={!d.tcSchools.length || busy === s.schoolKey}
                            value={s.tcSchoolId ? String(s.tcSchoolId) : ""} label={!s.tcSchoolId && guess.get(s.schoolKey) ? "Suggested by name" : "Not linked"}
                            onChange={(e) => link(s.schoolKey, Number(e.target.value))}>
                            {d.tcSchools.map((t) => <MenuItem key={t.id} value={String(t.id)}>{t.name}{guess.get(s.schoolKey) === t.id ? " (same name)" : ""}</MenuItem>)}
                          </TextField>
                        )}
                      </td>
                      <td>{s.tcSchoolId ? (s.syncError ? `Failed: ${s.syncError}` : syncedWhen(s.syncedAt)) : ""}</td>
                      <td>{s.tcSchoolId ? <Typography variant="bodySmall" sx={{ cursor: "pointer", textDecoration: "underline" }} onClick={() => unlink(s.schoolKey)}>Unlink</Typography> : null}</td>
                    </tr>
                  ))}
                </tbody>
              </Box>
            )}
            <Typography variant="bodySmall">
              The school's own people sync it (opening Families syncs when the last sync is over six hours old). Wildflower staff don't see
              the school's families here.
            </Typography>
          </>
        )}
      </Stack>
    </PageContainer>
  );
}

export async function getServerSideProps({ locale }) {
  return { props: { ...(await serverSideTranslations(locale, ["common"])) } };
}

// School settings, Enrollment forms (Matt, Dec 13-14 2026). Every document a family fills out to enroll, whether the school
// uses it, and the school's own version of each: made from Wildflower's template in one click when the school has
// none yet, or picked from the school's documents. The forms checklist on each family follows this list.
import { useCallback, useEffect, useState } from "react";
import { Alert, Box, Chip, MenuItem, Skeleton, Switch, TextField } from "@mui/material";
import { Card, Stack, Typography, Link, Button } from "@ui";
import useSchool from "@hooks/useSchool";
import { enrollmentApi } from "@lib/enrollment";
import { docsApi, kindLabel } from "@lib/schoolDocs";

export const ENROLLMENT_FORMS = [
  { key: "enrollment_agreement", label: "Enrollment agreement", about: "The contract for the year: program, schedule, tuition and the school's policies.", match: /enrol+ment (agreement|contract)/i },
  { key: "tuition_setup", label: "Tuition payment set-up", about: "How the family pays: the payment plan and autopay.", match: /tuition|payment (plan|set)/i },
  { key: "media_release", label: "Photo and media release", about: "Whether the school may share photos of the child.", match: /media|photo/i },
  { key: "emergency_contacts", label: "Emergency contacts", about: "Who to call when the parents can't be reached.", match: /emergency/i },
  { key: "authorized_pickups", label: "Authorized pickups", about: "Who may pick the child up.", match: /pick.?up/i },
  { key: "health_immunizations", label: "Health form and immunizations", about: "The physician's form and immunization record licensing asks for.", match: /health|immuni[sz]/i },
  { key: "before_after_care", label: "Before and aftercare agreement", about: "For families using extended day.", match: /before|after.?care|extended day/i },
];

export default function SetupTab({ schoolId, settings, onSaved, inSettings = false }) {
  const { data: school } = useSchool(schoolId);
  const schoolName = school?.data?.attributes?.name;
  const [docs, setDocs] = useState(null);
  const [templates, setTemplates] = useState([]);
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState("");
  const [formDocs, setFormDocs] = useState(settings?.formDocs || {});

  const load = useCallback(async () => {
    try {
      const [d, t] = await Promise.all([docsApi.list(schoolId), docsApi.templates().catch(() => ({ templates: [] }))]);
      setDocs(d.documents || []); setTemplates(t.templates || []);
    } catch (e) { setError(e.message); setDocs([]); }
  }, [schoolId]);
  useEffect(() => { load(); }, [load]);
  useEffect(() => { setFormDocs(settings?.formDocs || {}); }, [settings]);

  const save = async (key, patch) => {
    const next = { ...(formDocs[key] || { used: true, docId: null }), ...patch };
    setFormDocs((f) => ({ ...f, [key]: next }));
    try { const r = await enrollmentApi.saveFormDocs(schoolId, { [key]: next }); setFormDocs(r.formDocs || {}); onSaved?.(r.formDocs); }
    catch (e) { setError(e.message); }
  };
  const make = async (f, template) => {
    setBusy(f.key);
    try {
      const r = await docsApi.add({ schoolKey: schoolId, schoolName, templateKey: template.key });
      await save(f.key, { docId: r.document.id, used: true });
      setDocs((d) => [...(d || []), r.document]);
    } catch (e) { setError(e.message); }
    setBusy("");
  };

  const docFor = (f) => {
    const chosen = formDocs[f.key]?.docId;
    if (chosen) return (docs || []).find((d) => d.id === chosen) || null;
    return (docs || []).find((d) => f.match.test(d.title || "")) || null;
  };
  const templateFor = (f) => templates.find((t) => t.active !== false && (t.key === f.key || f.match.test(t.title || "")));
  const settingsLink = `/school/${schoolId}/families?tab=settings`;

  return (
    <Stack spacing={3}>
      {error ? <Alert severity="error" onClose={() => setError(null)}>{error}</Alert> : null}
      {inSettings ? null : <Card>
        <Stack spacing={1}>
          <Typography variant="h4" bold>How families apply</Typography>
          <Typography variant="bodySmall">
            {settings?.admissions === "transparent_classroom" ? "In Transparent Classroom." : settings?.admissions === "other" ? `In ${settings.admissionsOther || "another system"}.` : settings?.admissions === "mywildflower" ? `On your MyWildflower application page${settings?.accepting ? ", which is taking applications" : ", which is turned off right now"}.` : "Not chosen yet."}
            {" "}Change it, and the programs and start years families pick from, in <Link href={settingsLink}>School settings</Link>.
          </Typography>
        </Stack>
      </Card>}

      <Card>
        <Stack spacing={1.5}>
          <Typography variant="h4" bold>What families fill out to enroll</Typography>
          <Typography variant="bodySmall" lightened>
            Turn off any your school doesn't use. Each family's forms checklist starts when they're accepted. Documents open in
            MyWildflower, and everyone at the school can edit them.
          </Typography>
          {!docs ? <Skeleton height={240} /> : (
            <Box component="table" sx={{ borderCollapse: "collapse", width: "100%" }}>
              <tbody>
                {ENROLLMENT_FORMS.map((f) => {
                  const used = formDocs[f.key]?.used !== false;
                  const doc = docFor(f);
                  const template = templateFor(f);
                  const cell = { py: 1.5, pr: 2, borderTop: "1px solid #F0F0F0", verticalAlign: "top" };
                  return (
                    <tr key={f.key}>
                      <Box component="td" sx={{ ...cell, width: 56 }}>
                        <Switch checked={used} onChange={(e) => save(f.key, { used: e.target.checked })} inputProps={{ "aria-label": `Our school uses the ${f.label}` }} />
                      </Box>
                      <Box component="td" sx={{ ...cell, opacity: used ? 1 : 0.5 }}>
                        <Typography variant="bodyRegular" bold>{f.label}</Typography>
                        <Typography variant="bodySmall" lightened>{f.about}</Typography>
                      </Box>
                      <Box component="td" sx={{ ...cell, minWidth: 280, opacity: used ? 1 : 0.5 }}>
                        {!used ? <Typography variant="bodySmall" lightened>Not used</Typography> : doc ? (
                          <Stack spacing={0.5}>
                            <Stack direction="row" spacing={1} alignItems="center">
                              <Chip size="small" color="success" label="Ready" />
                              <Link href={`/school/${schoolId}/documents/${doc.id}`}><Typography variant="bodySmall" bold highlight>{doc.title}</Typography></Link>
                              <Typography variant="bodyMini" lightened>{kindLabel(doc.kind)}</Typography>
                            </Stack>
                            {!formDocs[f.key]?.docId ? (
                              <Button small variant="text" onClick={() => save(f.key, { docId: doc.id })}><Typography variant="bodyMini">Use this one</Typography></Button>
                            ) : null}
                          </Stack>
                        ) : (
                          <Stack spacing={1}>
                            <Chip size="small" color="warning" label="No draft yet" sx={{ alignSelf: "flex-start" }} />
                            {template ? (
                              <Button small variant="contained" disabled={busy === f.key} onClick={() => make(f, template)}>
                                <Typography variant="bodySmall" bold>{busy === f.key ? "Making your draft…" : "Make our draft from Wildflower's template"}</Typography>
                              </Button>
                            ) : (
                              <Typography variant="bodyMini" lightened>Wildflower doesn't have a template for this yet.</Typography>
                            )}
                            {(docs || []).length ? (
                              <TextField select size="small" label="Or use one of our documents" value="" onChange={(e) => save(f.key, { docId: e.target.value })} sx={{ maxWidth: 320 }}>
                                {docs.map((d) => <MenuItem key={d.id} value={d.id}>{d.title}</MenuItem>)}
                              </TextField>
                            ) : (
                              <Link href={`/school/${schoolId}/documents`}><Typography variant="bodyMini">Add one you already have in Documents</Typography></Link>
                            )}
                          </Stack>
                        )}
                      </Box>
                    </tr>
                  );
                })}
              </tbody>
            </Box>
          )}
        </Stack>
      </Card>
    </Stack>
  );
}

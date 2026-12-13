// Your qualifications: what you hold beyond Montessori training (a degree, a CDA, a state teaching license, college
// credits, hours working with children, first aid and CPR…), kept in Field Guide so your school's annual plan can check
// its staffing against the state's rules. What you enter here is taken as accurate; Wildflower staff may check it.
// Your Montessori credentials are shown too; to change those, ask Wildflower.
import { useCallback, useEffect, useState } from "react";
import { serverSideTranslations } from "next-i18next/serverSideTranslations";
import { Alert, Box, Chip, MenuItem, Skeleton, TextField } from "@mui/material";
import { PageContainer, Stack, Typography, Button } from "@ui";
import useAuth from "@lib/utils/useAuth";
import { planApi } from "@lib/plan";

const KINDS = [
  ["high_school", "High school diploma or GED"], ["degree", "College degree"], ["cda", "Child Development Associate (CDA)"],
  ["ece_certificate", "College certificate in early childhood or child development"], ["state_license", "State teaching license"],
  ["state_certificate", "State certificate"], ["college_credits", "College credits"], ["education_hours", "Course or training hours"],
  ["experience", "Hours working with children"], ["supervision_experience", "Hours supervising staff"], ["first_aid_cpr", "First aid and CPR"],
  ["training", "Other required training"], ["state_registry", "State registry or career-ladder level"],
  ["family_child_care_license", "Family child care license"], ["nursing_license", "Nursing license"], ["director_credential", "Director credential"], ["other", "Other"],
];
const DEGREES = [["two_years_college", "Two years of college"], ["associate", "Associate degree"], ["bachelor", "Bachelor's degree"], ["master", "Master's degree"], ["doctorate", "Doctorate"]];
const kindLabel = (k) => KINDS.find(([x]) => x === k)?.[1] || k;
const fmt = (d) => (d ? new Date(`${d}T12:00:00`).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" }) : "");
const AMOUNT = { college_credits: "credits", education_hours: "hours", experience: "hours", supervision_experience: "hours", training: "hours" };
const today = () => new Date().toISOString().slice(0, 10);
const key = () => `mw-qual-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;

function blank() {
  return { kind: "degree", title: "", code: "", stateCode: "", fieldOfStudy: "", issuer: "", amount: "", creditUnit: "semester", status: "Completed", issuedOn: "", expiresOn: "", note: "" };
}
function fromRow(q) {
  return { kind: q.kind, title: q.title, code: q.code || "", stateCode: q.stateCode || "", fieldOfStudy: q.fieldOfStudy || "", issuer: q.issuer || "",
    amount: String(q.credits ?? q.hours ?? ""), creditUnit: q.creditUnit || "semester", status: q.status, issuedOn: q.issuedOn || "", expiresOn: q.expiresOn || "", note: q.note || "" };
}
function toBody(f) {
  const amount = AMOUNT[f.kind];
  return {
    kind: f.kind, title: f.title.trim() || kindLabel(f.kind), code: f.code.trim() || null, stateCode: f.stateCode.trim() || null,
    fieldOfStudy: f.fieldOfStudy.trim() || null, issuer: f.issuer.trim() || null,
    credits: amount === "credits" && f.amount ? Number(f.amount) : null, creditUnit: amount === "credits" && f.amount ? f.creditUnit : null,
    hours: amount === "hours" && f.amount ? Number(f.amount) : null,
    status: f.status, issuedOn: f.issuedOn || null, expiresOn: f.expiresOn || null, note: f.note.trim() || null,
  };
}

export default function QualificationsPage() {
  useAuth("/login?next=/qualifications");
  const [data, setData] = useState(null);
  const [error, setError] = useState(null);
  const [form, setForm] = useState(null); // { id?, updatedAt?, ...fields }
  const [busy, setBusy] = useState(false);
  const load = useCallback(() => planApi.myQualifications().then(setData).catch((e) => setError(e.message)), []);
  useEffect(() => { load(); }, [load]);

  const save = async () => {
    setBusy(true); setError(null);
    try {
      if (form.id) await planApi.editQualification(form.id, { ...toBody(form), expectedUpdatedAt: form.updatedAt });
      else await planApi.addQualification({ requestKey: form.requestKey, ...toBody(form) });
      setForm(null); await load();
    } catch (e) { setError(e.message); } finally { setBusy(false); }
  };
  const archive = async () => {
    if (!window.confirm("Take this qualification off your record?")) return;
    setBusy(true); setError(null);
    try { await planApi.archiveQualification(form.id); setForm(null); await load(); } catch (e) { setError(e.message); } finally { setBusy(false); }
  };
  const f = form, setF = (k) => (e) => setForm({ ...form, [k]: e.target.value });

  return (
    <PageContainer title="Your qualifications">
      <Stack spacing={2.5} sx={{ maxWidth: 900 }}>
        <Typography variant="bodyRegular">
          Your degrees, licenses, certificates, college credits and experience, beyond Montessori training. Your school's annual plan checks
          them against your state's minimum qualifications for each licensing role, and reminds you when first aid or CPR is about to run out.
          What you enter is taken as accurate; Wildflower staff may check it.
        </Typography>
        {error ? <Alert severity="error">{error}</Alert> : null}
        {!data ? <Skeleton height={120} />
          : !data.connected ? <Alert severity="info">MyWildflower isn't connected to Field Guide yet, so qualifications can't be kept here yet.</Alert>
          : !data.found ? <Alert severity="info">Field Guide doesn't have a record with your email yet. Ask support@ to add you.</Alert>
          : (
            <>
              {data.montessori?.length ? (
                <Box>
                  <Typography variant="bodyRegular" bold>Montessori training</Typography>
                  {data.montessori.map((m) => (
                    <Typography key={m.id} variant="bodySmall">{[m.certifier, (m.levelCodes || []).join(", ").replace(/_/g, " "), m.programName].filter(Boolean).join(" · ")}: {m.status || "status not recorded"}{m.completedYear ? `, ${m.completedYear}` : m.expectedCompletionYear ? `, expected ${m.expectedCompletionYear}` : ""}</Typography>
                  ))}
                  <Typography variant="bodySmall" lightened>To correct your Montessori training, ask support@.</Typography>
                </Box>
              ) : null}
              {data.hasBirthDate === false ? <Alert severity="info">Some states set a minimum age for each role. Field Guide doesn't have your date of birth; ask support@ to add it if your plan needs it.</Alert> : null}
              <Box>
                <Typography variant="bodyRegular" bold>Other qualifications</Typography>
                {!data.qualifications.length ? <Typography variant="bodySmall" lightened>Nothing yet.</Typography> : null}
                <Stack spacing={1} sx={{ mt: 1 }}>
                  {data.qualifications.map((q) => {
                    const expired = q.expiresOn && q.expiresOn < today();
                    return (
                      <Box key={q.id} sx={{ display: "flex", gap: 1, alignItems: "center", flexWrap: "wrap", borderBottom: "1px solid #EEE", pb: 1 }}>
                        <Box sx={{ flex: 1, minWidth: 240 }}>
                          <Typography variant="bodySmall" bold>{q.title}</Typography>
                          <Typography variant="bodySmall" lightened>
                            {[kindLabel(q.kind), q.kind === "degree" ? DEGREES.find(([x]) => x === q.code)?.[1] : q.code, q.stateCode, q.fieldOfStudy,
                              q.credits != null ? `${q.credits} ${q.creditUnit} credits` : null, q.hours != null ? `${q.hours} hours` : null, q.issuer].filter(Boolean).join(" · ")}
                          </Typography>
                        </Box>
                        {q.status !== "Completed" ? <Chip size="small" label={q.status} /> : null}
                        {q.expiresOn ? <Chip size="small" color={expired ? "error" : "default"} variant="outlined" label={`${expired ? "Expired" : "Expires"} ${fmt(q.expiresOn)}`} /> : null}
                        {q.checkedAt ? <Chip size="small" color="success" variant="outlined" label="Checked by Wildflower" /> : null}
                        <Button small variant="text" onClick={() => setForm({ id: q.id, updatedAt: q.updatedAt, ...fromRow(q) })}><Typography variant="bodySmall" bold>Change</Typography></Button>
                      </Box>
                    );
                  })}
                </Stack>
                {!form ? <Box sx={{ mt: 1.5 }}><Button small variant="light" onClick={() => setForm({ requestKey: key(), ...blank() })}><Typography variant="bodySmall" bold>+ Add a qualification</Typography></Button></Box> : null}
              </Box>
              {f ? (
                <Box sx={{ border: "1px solid #E5E5E5", borderRadius: 2, p: 2 }}>
                  <Stack spacing={1.5}>
                    <Typography variant="bodyRegular" bold>{f.id ? "Change a qualification" : "Add a qualification"}</Typography>
                    <Box sx={{ display: "flex", gap: 1.5, flexWrap: "wrap" }}>
                      <TextField select size="small" label="Kind" value={f.kind} onChange={setF("kind")} sx={{ width: 320 }}>{KINDS.map(([v, l]) => <MenuItem key={v} value={v}>{l}</MenuItem>)}</TextField>
                      <TextField size="small" label="Name" placeholder={kindLabel(f.kind)} value={f.title} onChange={setF("title")} sx={{ width: 300 }} inputProps={{ maxLength: 300 }} />
                      {f.kind === "degree" ? <TextField select size="small" label="Level" value={f.code} onChange={setF("code")} sx={{ width: 220 }}><MenuItem value="">Not sure</MenuItem>{DEGREES.map(([v, l]) => <MenuItem key={v} value={v}>{l}</MenuItem>)}</TextField> : null}
                      {["state_license", "state_certificate", "state_registry"].includes(f.kind) ? <TextField size="small" label="License or level" placeholder="e.g. prek, elementary_k" value={f.code} onChange={setF("code")} sx={{ width: 220 }} helperText="Lower-case, as your state names it" /> : null}
                      {["state_license", "state_certificate", "state_registry", "family_child_care_license", "nursing_license", "director_credential"].includes(f.kind) ? <TextField size="small" label="State" placeholder="MN" value={f.stateCode} onChange={(e) => setForm({ ...f, stateCode: e.target.value.toUpperCase().slice(0, 2) })} sx={{ width: 90 }} /> : null}
                      {["degree", "ece_certificate", "college_credits"].includes(f.kind) ? <TextField size="small" label="Field of study" value={f.fieldOfStudy} onChange={setF("fieldOfStudy")} sx={{ width: 260 }} /> : null}
                      {AMOUNT[f.kind] ? <TextField size="small" type="number" label={AMOUNT[f.kind] === "credits" ? "Credits" : "Hours"} value={f.amount} onChange={setF("amount")} sx={{ width: 120 }} inputProps={{ min: 0, step: "0.5" }} /> : null}
                      {AMOUNT[f.kind] === "credits" ? <TextField select size="small" label="Credit type" value={f.creditUnit} onChange={setF("creditUnit")} sx={{ width: 150 }}><MenuItem value="semester">Semester</MenuItem><MenuItem value="quarter">Quarter</MenuItem></TextField> : null}
                      <TextField size="small" label="From (school, agency or trainer)" value={f.issuer} onChange={setF("issuer")} sx={{ width: 300 }} />
                      <TextField select size="small" label="Status" value={f.status} onChange={setF("status")} sx={{ width: 160 }}>{["Completed", "In progress", "Planned"].map((s) => <MenuItem key={s} value={s}>{s}</MenuItem>)}</TextField>
                      <TextField size="small" type="date" label="Issued" value={f.issuedOn} onChange={setF("issuedOn")} InputLabelProps={{ shrink: true }} sx={{ width: 170 }} />
                      <TextField size="small" type="date" label="Expires" value={f.expiresOn} onChange={setF("expiresOn")} InputLabelProps={{ shrink: true }} sx={{ width: 170 }} />
                      <TextField size="small" label="Note" value={f.note} onChange={setF("note")} sx={{ width: 460 }} />
                    </Box>
                    <Box sx={{ display: "flex", gap: 1 }}>
                      <Button small disabled={busy} onClick={save}><Typography variant="bodySmall" bold>{busy ? "Saving…" : "Save"}</Typography></Button>
                      <Button small variant="text" disabled={busy} onClick={() => setForm(null)}><Typography variant="bodySmall" bold>Cancel</Typography></Button>
                      {f.id ? <Button small variant="text" disabled={busy} onClick={archive}><Typography variant="bodySmall" bold>Remove</Typography></Button> : null}
                    </Box>
                  </Stack>
                </Box>
              ) : null}
            </>
          )}
      </Stack>
    </PageContainer>
  );
}

export async function getServerSideProps({ locale }) {
  return { props: { ...(await serverSideTranslations(locale, ["common"])) } };
}

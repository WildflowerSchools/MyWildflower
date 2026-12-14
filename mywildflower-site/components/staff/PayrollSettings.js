// School settings, Staff and payroll tab: which payroll system the school uses, so each staff person's page can
// link to them there.
import { useEffect, useState } from "react";
import { Alert, FormControlLabel, Radio, RadioGroup, Skeleton, TextField } from "@mui/material";
import { Card, Stack, Typography, Button, Icon, Link } from "@ui";
import { staffApi } from "@lib/staff";

export default function PayrollSettings({ schoolId }) {
  const [d, setD] = useState(null);
  const [f, setF] = useState({ system: "", other: "", url: "" });
  const [error, setError] = useState(null);
  const [saved, setSaved] = useState(false);
  const [saving, setSaving] = useState(false);
  useEffect(() => {
    if (!schoolId) return;
    staffApi.settings(schoolId).then((r) => { setD(r); setF({ system: r.payroll?.system || "", other: r.payroll?.other || "", url: r.payroll?.url || "" }); }, (e) => setError(e.message));
  }, [schoolId]);
  if (!d) return error ? <Alert severity="error">{error}</Alert> : <Skeleton height={240} />;
  const save = async () => {
    setSaving(true); setError(null); setSaved(false);
    try { await staffApi.savePayroll(schoolId, f); setSaved(true); } catch (e) { setError(e.message); } finally { setSaving(false); }
  };
  return (
    <Card>
      <Stack spacing={2}>
        <Stack direction="row" spacing={2} alignItems="center">
          <Icon type="user" variant="primary" />
          <Typography variant="h4" bold>Staff and payroll</Typography>
        </Stack>
        <Typography variant="bodyRegular" lightened>Which payroll system does your school use? Each person on your <Link href={`/school/${schoolId}/staff`}>staff</Link> page then links to it.</Typography>
        {error ? <Alert severity="error" onClose={() => setError(null)}>{error}</Alert> : null}
        {saved ? <Alert severity="success" onClose={() => setSaved(false)}>Saved.</Alert> : null}
        <RadioGroup value={f.system} onChange={(e) => setF({ ...f, system: e.target.value })}>
          {d.systems.map((s) => <FormControlLabel key={s.key} value={s.key} control={<Radio />} label={s.label} />)}
          <FormControlLabel value="" control={<Radio />} label="Not set up yet" />
        </RadioGroup>
        {f.system === "other" ? <TextField label="What it's called" value={f.other} onChange={(e) => setF({ ...f, other: e.target.value })} /> : null}
        {f.system ? (
          <TextField label="Your school's sign-in address (optional)" value={f.url} onChange={(e) => setF({ ...f, url: e.target.value })}
            placeholder={d.systems.find((s) => s.key === f.system)?.url || "https://"} helperText="Leave blank to use the system's usual sign-in page." />
        ) : null}
        <Button disabled={saving} onClick={save} sx={{ alignSelf: "flex-start" }}><Typography variant="bodySmall" bold light>{saving ? "Saving…" : "Save"}</Typography></Button>
      </Stack>
    </Card>
  );
}

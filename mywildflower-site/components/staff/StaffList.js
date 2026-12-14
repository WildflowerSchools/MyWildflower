// Staff, Staff tab: current and former staff. Field Guide is the record of who works at the school: someone added here
// becomes a Field Guide person with a school role (classroom staff, fellow or other), and the school keeps its own
// details (job title, hours, payroll link) beside them. Each person opens to their own page.
import { useState } from "react";
import { Alert, Box, Chip, Drawer, IconButton, MenuItem, TextField, ToggleButton, ToggleButtonGroup } from "@mui/material";
import { Card, Stack, Typography, Button, Link, Icon } from "@ui";
import { staffApi, fmtDate } from "@lib/staff";

const blank = { name: "", role: "", category: "Classroom Staff", email: "", phone: "", status: "current", startOn: "", endOn: "" };
export const CATEGORY_LABEL = { "Classroom Staff": "Classroom staff", Fellow: "Fellow", Other: "Other staff" };

export default function StaffList({ schoolId, data, onChanged }) {
  const [show, setShow] = useState("current");
  const [adding, setAdding] = useState(false);
  const [form, setForm] = useState(blank);
  const [error, setError] = useState(null);
  const [saving, setSaving] = useState(false);
  const staff = data.staff || [];
  const counts = { current: staff.filter((x) => x.status === "current").length, former: staff.filter((x) => x.status === "former").length };
  const list = staff.filter((x) => x.status === show);
  const set = (k) => (e) => setForm({ ...form, [k]: e.target.value });

  const add = async () => {
    setSaving(true); setError(null);
    try {
      const r = await staffApi.add(schoolId, { ...form, startOn: form.startOn || null, endOn: form.endOn || null });
      if (r?.fgError) setError(`Added here. Field Guide didn't take them yet (${r.fgError}); they'll be sent on a teacher leader's next visit.`);
      else setAdding(false);
      setForm(blank); onChanged();
    }
    catch (e) { setError(e.message); } finally { setSaving(false); }
  };

  const fg = data.fieldGuide || {};
  return (
    <Stack spacing={3}>
      {!fg.connected ? null : !fg.linked ? (
        <Alert severity="info">This school isn't linked to Field Guide yet, so only people added here show. Ask support@ to link it.</Alert>
      ) : fg.error ? (
        <Alert severity="warning">Field Guide isn't answering right now, so only people added here show.</Alert>
      ) : !fg.full ? (
        <Alert severity="info">Field Guide keeps who works here. Your school's teacher leaders can add people and change roles; you see names only.</Alert>
      ) : null}
      <Stack direction="row" spacing={2} alignItems="center" justifyContent="space-between" flexWrap="wrap" useFlexGap>
        <ToggleButtonGroup size="small" exclusive value={show} onChange={(_, v) => v && setShow(v)}>
          <ToggleButton value="current">Current ({counts.current})</ToggleButton>
          <ToggleButton value="former">Former ({counts.former})</ToggleButton>
        </ToggleButtonGroup>
        <Button small onClick={() => setAdding(true)}><Typography variant="bodySmall" bold light>Add someone</Typography></Button>
      </Stack>
      {!list.length ? (
        <Typography variant="bodySmall" lightened>{show === "current" ? "No current staff yet." : "No former staff."}</Typography>
      ) : (
        <Box sx={{ display: "grid", gridTemplateColumns: { xs: "1fr", sm: "1fr 1fr", lg: "1fr 1fr 1fr" }, gap: 2, alignItems: "start" }}>
          {list.map((p) => (
            <Link key={p.id} href={`/school/${schoolId}/staff/${encodeURIComponent(p.id)}`}>
              <Card size="small" sx={{ p: 2, cursor: "pointer" }}>
                <Stack spacing={0.5}>
                  <Stack direction="row" spacing={1} alignItems="center" justifyContent="space-between">
                    <Typography variant="bodyRegular" bold highlight>{p.name}</Typography>
                    {p.inFieldGuide ? <Chip size="small" variant="outlined" label="Field Guide" />
                      : p.status === "current" && fg.linked ? <Chip size="small" color="warning" variant="outlined" label="Not in Field Guide yet" /> : null}
                  </Stack>
                  <Typography variant="bodySmall" lightened>{p.role || "Role not set"}</Typography>
                  {p.status === "current" && p.startOn ? <Typography variant="bodySmall">Since {fmtDate(p.startOn)}</Typography> : null}
                  {p.status === "former" && p.endOn ? <Typography variant="bodySmall">Left {fmtDate(p.endOn)}</Typography> : null}
                  {p.hours ? <Typography variant="bodySmall">{p.hours} hours a week</Typography> : null}
                </Stack>
              </Card>
            </Link>
          ))}
        </Box>
      )}
      <Drawer anchor="right" open={adding} onClose={() => setAdding(false)}>
        <Box sx={{ width: { xs: "100vw", sm: 420 }, p: 3 }}>
          <Stack spacing={2}>
            <Stack direction="row" justifyContent="space-between" alignItems="center">
              <Typography variant="h4" bold>Add someone</Typography>
              <IconButton aria-label="Close" onClick={() => setAdding(false)}><Icon type="x" /></IconButton>
            </Stack>
            <Typography variant="bodySmall" lightened>{fg.linked
              ? "A current staff member is added to Field Guide, Wildflower's record of who works at each school. Someone who worked here before stays on your school's list only."
              : "For a new hire or someone who worked here before."}</Typography>
            {error ? <Alert severity="error">{error}</Alert> : null}
            <TextField label="Name" value={form.name} onChange={set("name")} required />
            <TextField select label="Kind of role" value={form.category} onChange={set("category")} helperText="How Field Guide records them. Teacher leaders are added by Wildflower.">
              {Object.entries(CATEGORY_LABEL).map(([k, l]) => <MenuItem key={k} value={k}>{l}</MenuItem>)}
            </TextField>
            <TextField label="Job title" value={form.role} onChange={set("role")} placeholder="Lead guide, assistant, operations…" />
            <TextField label="Email" value={form.email} onChange={set("email")} />
            <TextField label="Phone" value={form.phone} onChange={set("phone")} />
            <TextField select label="Current or former" value={form.status} onChange={set("status")}>
              <MenuItem value="current">Current</MenuItem>
              <MenuItem value="former">Former</MenuItem>
            </TextField>
            <TextField type="date" label="Started" InputLabelProps={{ shrink: true }} value={form.startOn} onChange={set("startOn")} />
            {form.status === "former" ? <TextField type="date" label="Left" InputLabelProps={{ shrink: true }} value={form.endOn} onChange={set("endOn")} /> : null}
            <Button disabled={saving || !form.name.trim()} onClick={add}><Typography variant="bodySmall" bold light>{saving ? "Adding…" : "Add"}</Typography></Button>
          </Stack>
        </Box>
      </Drawer>
    </Stack>
  );
}

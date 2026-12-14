// The side panel that opens from the + on a stage column of the enrollment board. It is set to that stage
// and asks only what the stage needs; the rest can be filled in later on the family's page.
//   Inquiry: the child, a parent and how they heard.   Visit: that, and the visit date.
//   Applied: that, with program and start year, or just send the family the application link.
//   Accepted, Waitlist, Enrolled: program, start year and start date (the forms checklist starts for accepted and enrolled).
import { useEffect, useState } from "react";
import { Alert, Box, Drawer, IconButton, MenuItem, TextField } from "@mui/material";
import { Stack, Typography, Button, Icon } from "@ui";
import { enrollmentApi, stageLabel } from "@lib/enrollment";

const blank = {
  childName: "", birthday: "", program: "", session: "", visitOn: "", startOn: "",
  guardianName: "", guardianEmail: "", guardianPhone: "", heardFrom: "", notes: "",
};

const NEEDS = {
  inquiry: { heard: true },
  visit: { heard: true, visit: true },
  applied: { placement: true, sendLink: true },
  accepted: { placement: true, start: true },
  waitlist: { placement: true },
  enrolled: { placement: true, start: true },
};

const INTRO = {
  inquiry: "A family got in touch. Note who they are and how to reach them.",
  visit: "A family is coming to see the school.",
  applied: "A family applied some other way, on paper or by email. Or send them the online application.",
  accepted: "You've offered a place. The enrollment forms checklist starts once they're added.",
  waitlist: "There's no place yet. Note what they're waiting for.",
  enrolled: "The family is enrolled. The enrollment forms checklist starts once they're added.",
};

export default function AddFamilyPanel({ open, stage, schoolId, settings, applyLink, onClose, onAdded }) {
  const [form, setForm] = useState(blank);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState(null);
  const [copied, setCopied] = useState(false);
  useEffect(() => { if (open) { setForm(blank); setError(null); setCopied(false); } }, [open, stage]);

  const need = NEEDS[stage] || {};
  const set = (k) => (e) => setForm({ ...form, [k]: e.target.value });
  const programs = settings?.programs || [];
  const sessions = settings?.sessions || [];

  const add = async () => {
    setSaving(true); setError(null);
    try {
      const r = await enrollmentApi.addChild(schoolId, {
        stage,
        childName: form.childName, birthday: form.birthday || null,
        program: form.program || null, session: form.session || null,
        visitOn: form.visitOn || null, startOn: form.startOn || null,
        heardFrom: form.heardFrom || null, notes: form.notes || null,
        guardian1: { name: form.guardianName, email: form.guardianEmail, phone: form.guardianPhone },
      });
      onAdded(r.id);
    } catch (e) { setError(e.message); } finally { setSaving(false); }
  };

  const copyLink = async () => {
    try { await navigator.clipboard.writeText(applyLink); setCopied(true); } catch { setCopied(false); }
  };

  const field = (k, label, props = {}) => (
    <TextField fullWidth size="small" label={label} value={form[k]} onChange={set(k)} {...props} />
  );
  const pick = (k, label, options) =>
    options.length ? (
      <TextField fullWidth size="small" select label={label} value={form[k]} onChange={set(k)}>
        <MenuItem value="">
          <em>Not yet known</em>
        </MenuItem>
        {options.map((o) => <MenuItem key={o} value={o}>{o}</MenuItem>)}
      </TextField>
    ) : field(k, label);

  return (
    <Drawer anchor="right" open={open} onClose={onClose} PaperProps={{ sx: { width: { xs: "100%", sm: 440 } } }}>
      <Box sx={{ p: 4 }}>
        <Stack spacing={3}>
          <Stack direction="row" justifyContent="space-between" alignItems="center">
            <Typography variant="h4" bold>Add a family: {stageLabel(stage)}</Typography>
            <IconButton aria-label="Close" onClick={onClose}><Icon type="close" /></IconButton>
          </Stack>
          <Typography variant="bodyRegular" lightened>{INTRO[stage]}</Typography>

          {need.sendLink && applyLink ? (
            <Box sx={{ bgcolor: "#F4FAF9", borderRadius: 2, p: 2 }}>
              <Stack spacing={1}>
                <Typography variant="bodyRegular" bold>Send them the online application</Typography>
                <Typography variant="bodySmall" lightened>
                  When they submit it, they'll show up here under Applied with everything they wrote.
                </Typography>
                <Stack direction="row" spacing={1} alignItems="center">
                  <TextField size="small" fullWidth value={applyLink} InputProps={{ readOnly: true }} />
                  <Button small variant="light" onClick={copyLink}>
                    <Typography variant="bodySmall" bold>{copied ? "Copied" : "Copy"}</Typography>
                  </Button>
                </Stack>
                <Typography variant="bodySmall" lightened>Or add them yourself below.</Typography>
              </Stack>
            </Box>
          ) : null}

          <Typography variant="bodyRegular" bold>The child</Typography>
          {field("childName", "Child's name")}
          {field("birthday", "Birthday", { type: "date", InputLabelProps: { shrink: true } })}

          <Typography variant="bodyRegular" bold>A parent or guardian</Typography>
          {field("guardianName", "Name")}
          <Stack direction="row" spacing={2}>
            {field("guardianEmail", "Email")}
            {field("guardianPhone", "Phone")}
          </Stack>

          {need.heard ? field("heardFrom", "How did they hear about the school?") : null}
          {need.visit ? field("visitOn", "Visit date", { type: "date", InputLabelProps: { shrink: true } }) : null}

          {need.placement ? (
            <>
              <Typography variant="bodyRegular" bold>Where they'd be</Typography>
              {pick("program", "Program", programs)}
              {pick("session", "School year", sessions)}
              {need.start ? field("startOn", "Start date", { type: "date", InputLabelProps: { shrink: true } }) : null}
            </>
          ) : null}

          {field("notes", "Notes", { multiline: true, minRows: 2 })}

          {error ? <Alert severity="error">{error}</Alert> : null}
          <Stack direction="row" spacing={1}>
            <Button disabled={!form.childName.trim() || saving} onClick={add}>
              <Typography variant="bodySmall" bold light>{saving ? "Adding…" : `Add to ${stageLabel(stage)}`}</Typography>
            </Button>
            <Button variant="text" onClick={onClose}><Typography variant="bodySmall">Cancel</Typography></Button>
          </Stack>
          <Typography variant="bodySmall" lightened>
            Everything else, such as a second parent or home language, can be filled in on the family's page.
          </Typography>
        </Stack>
      </Box>
    </Drawer>
  );
}

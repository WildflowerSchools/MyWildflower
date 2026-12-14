// Staff, Hiring tab: the people the school is hiring, as a kanban from application to hired. Each card opens a side
// panel with their details, interview date, references (with a check as each is done) and notes. Moving someone to
// Hired adds them to the staff list.
import { useEffect, useState } from "react";
import { Alert, Box, Checkbox, Chip, Drawer, FormControlLabel, IconButton, MenuItem, TextField, Tooltip } from "@mui/material";
import { Card, Stack, Typography, Button, Icon } from "@ui";
import { staffApi, fmtDate } from "@lib/staff";

const HINT = {
  applied: "New applications and résumés.",
  screening: "A first look or a short call.",
  interview: "Interviews and classroom observations.",
  references: "Calling references and the background check.",
  offer: "An offer is out.",
};
const blank = { name: "", email: "", phone: "", role: "", source: "", interviewOn: "", notes: "", refs: [] };

function Panel({ schoolId, open, candidate, stage, stages, onClose, onSaved }) {
  const [f, setF] = useState(blank);
  const [error, setError] = useState(null);
  const [saving, setSaving] = useState(false);
  useEffect(() => {
    if (!open) return;
    setError(null);
    setF(candidate ? { ...blank, ...Object.fromEntries(Object.entries(candidate).map(([k, v]) => [k, v ?? (k === "refs" ? [] : "")])) } : { ...blank, stage });
  }, [open, candidate, stage]);
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value });
  const setRef = (i, k, v) => setF({ ...f, refs: f.refs.map((r, j) => (j === i ? { ...r, [k]: v } : r)) });
  const save = async () => {
    setSaving(true); setError(null);
    const body = { name: f.name, email: f.email, phone: f.phone, role: f.role, source: f.source, interviewOn: f.interviewOn || null, notes: f.notes, refs: f.refs, stage: f.stage };
    try {
      const r = candidate ? await staffApi.saveCandidate(schoolId, candidate.id, body) : await staffApi.addCandidate(schoolId, body);
      onSaved(r);
    } catch (e) { setError(e.message); } finally { setSaving(false); }
  };
  const remove = async () => {
    if (!candidate || !window.confirm(`Remove ${candidate.name} from hiring?`)) return;
    try { await staffApi.removeCandidate(schoolId, candidate.id); onSaved(null); } catch (e) { setError(e.message); }
  };
  return (
    <Drawer anchor="right" open={open} onClose={onClose}>
      <Box sx={{ width: { xs: "100vw", sm: 460 }, p: 3 }}>
        <Stack spacing={2}>
          <Stack direction="row" justifyContent="space-between" alignItems="center">
            <Typography variant="h4" bold>{candidate ? candidate.name : "Add an applicant"}</Typography>
            <IconButton aria-label="Close" onClick={onClose}><Icon type="x" /></IconButton>
          </Stack>
          {error ? <Alert severity="error">{error}</Alert> : null}
          <TextField label="Name" value={f.name} onChange={set("name")} required />
          <TextField label="Role they'd fill" value={f.role} onChange={set("role")} placeholder="Assistant guide, lead guide…" />
          <Stack direction="row" spacing={1}>
            <TextField label="Email" value={f.email} onChange={set("email")} fullWidth />
            <TextField label="Phone" value={f.phone} onChange={set("phone")} fullWidth />
          </Stack>
          <TextField label="How they found us" value={f.source} onChange={set("source")} placeholder="Job board, referral…" />
          <TextField select label="Step" value={f.stage || "applied"} onChange={set("stage")}>
            {stages.map((s) => <MenuItem key={s.key} value={s.key}>{s.label}</MenuItem>)}
          </TextField>
          <TextField type="date" label="Interview" InputLabelProps={{ shrink: true }} value={f.interviewOn} onChange={set("interviewOn")} />
          <Typography variant="bodyRegular" bold>References</Typography>
          {f.refs.map((r, i) => (
            <Card key={i} size="small" sx={{ p: 1.5 }}>
              <Stack spacing={1}>
                <Stack direction="row" spacing={1} alignItems="center">
                  <TextField size="small" label="Name" value={r.name || ""} onChange={(e) => setRef(i, "name", e.target.value)} fullWidth />
                  <IconButton size="small" aria-label="Remove reference" onClick={() => setF({ ...f, refs: f.refs.filter((_, j) => j !== i) })}><Icon type="x" size="small" /></IconButton>
                </Stack>
                <Stack direction="row" spacing={1}>
                  <TextField size="small" label="How they know them" value={r.relationship || ""} onChange={(e) => setRef(i, "relationship", e.target.value)} fullWidth />
                  <TextField size="small" label="Phone or email" value={r.phone || ""} onChange={(e) => setRef(i, "phone", e.target.value)} fullWidth />
                </Stack>
                <TextField size="small" label="What they said" multiline minRows={2} value={r.notes || ""} onChange={(e) => setRef(i, "notes", e.target.value)} />
                <FormControlLabel control={<Checkbox checked={!!r.done} onChange={(e) => setRef(i, "done", e.target.checked)} />} label="Checked" />
              </Stack>
            </Card>
          ))}
          {f.refs.length < 6 ? <Box><Button small variant="text" onClick={() => setF({ ...f, refs: [...f.refs, { name: "", done: false }] })}><Typography variant="bodySmall">Add a reference</Typography></Button></Box> : null}
          <TextField label="Notes" multiline minRows={3} value={f.notes} onChange={set("notes")} />
          <Stack direction="row" spacing={1} justifyContent="space-between">
            <Button disabled={saving || !f.name.trim()} onClick={save}><Typography variant="bodySmall" bold light>{saving ? "Saving…" : candidate ? "Save" : "Add"}</Typography></Button>
            {candidate ? <Button variant="text" small onClick={remove}><Typography variant="bodySmall">Remove</Typography></Button> : null}
          </Stack>
        </Stack>
      </Box>
    </Drawer>
  );
}

export default function HiringBoard({ schoolId, onHired }) {
  const [d, setD] = useState(null);
  const [error, setError] = useState(null);
  const [open, setOpen] = useState(null); // { candidate } or { stage }
  const [showClosed, setShowClosed] = useState(false);
  const [note, setNote] = useState(null);
  const load = () => staffApi.candidates(schoolId).then(setD, (e) => setError(e.message));
  useEffect(() => { if (schoolId) load(); }, [schoolId]);
  if (!d) return error ? <Alert severity="error">{error}</Alert> : <Typography variant="bodySmall" lightened>Loading…</Typography>;

  const move = async (c, stage) => {
    try {
      const r = await staffApi.saveCandidate(schoolId, c.id, { stage });
      if (r.hired) { setNote(`${c.name} is on your staff list now.`); onHired?.(); }
      load();
    } catch (e) { setError(e.message); }
  };
  const open_ = d.stages.filter((s) => !["hired", "not_moving_forward"].includes(s.key));
  const closed = d.stages.filter((s) => ["hired", "not_moving_forward"].includes(s.key));
  const column = (s) => {
    const list = d.candidates.filter((c) => c.stage === s.key);
    const i = d.stages.findIndex((x) => x.key === s.key);
    const next = d.stages[i + 1];
    return (
      <Box key={s.key} sx={{ minWidth: 220, flex: "1 0 220px" }}>
        <Stack spacing={1.5}>
          <Stack direction="row" spacing={1} alignItems="center">
            <Typography variant="bodyRegular" bold>{s.label}</Typography>
            <Chip size="small" label={list.length} />
            {s.key === "applied" ? (
              <Tooltip title="Add an applicant">
                <IconButton size="small" aria-label="Add an applicant" onClick={() => setOpen({ stage: s.key })} sx={{ ml: "auto !important" }}>
                  <Icon type="plus" size="small" variant="primary" />
                </IconButton>
              </Tooltip>
            ) : null}
          </Stack>
          {HINT[s.key] ? <Typography variant="bodySmall" lightened>{HINT[s.key]}</Typography> : null}
          {list.map((c) => {
            const refs = c.refs || [];
            return (
              <Card key={c.id} size="small" sx={{ p: 2, cursor: "pointer" }} onClick={() => setOpen({ candidate: c })}>
                <Stack spacing={0.5}>
                  <Typography variant="bodyRegular" bold highlight>{c.name}</Typography>
                  {c.role ? <Typography variant="bodySmall" lightened>{c.role}</Typography> : null}
                  {c.interviewOn ? <Typography variant="bodySmall">Interview {fmtDate(c.interviewOn)}</Typography> : null}
                  {refs.length ? <Typography variant="bodySmall">References {refs.filter((r) => r.done).length} of {refs.length}</Typography> : null}
                  {next && !["hired", "not_moving_forward"].includes(s.key) ? (
                    <Stack direction="row" spacing={1} onClick={(e) => e.stopPropagation()}>
                      <Button small variant="light" onClick={() => move(c, next.key)}><Typography variant="bodySmall" bold>{next.key === "hired" ? "Hire" : `To ${next.label.toLowerCase()}`}</Typography></Button>
                      <Button small variant="text" onClick={() => move(c, "not_moving_forward")}><Typography variant="bodySmall">Pass</Typography></Button>
                    </Stack>
                  ) : null}
                </Stack>
              </Card>
            );
          })}
        </Stack>
      </Box>
    );
  };
  return (
    <Stack spacing={3}>
      {error ? <Alert severity="error" onClose={() => setError(null)}>{error}</Alert> : null}
      {note ? <Alert severity="success" onClose={() => setNote(null)}>{note}</Alert> : null}
      <Box sx={{ display: "flex", gap: 3, overflowX: "auto", pb: 2 }}>{open_.map(column)}</Box>
      {d.candidates.some((c) => closed.some((s) => s.key === c.stage)) ? (
        <Box>
          <Button small variant="text" onClick={() => setShowClosed(!showClosed)}>
            <Typography variant="bodySmall">{showClosed ? "Hide" : "Show"} hired and not moving forward</Typography>
          </Button>
          {showClosed ? <Box sx={{ display: "flex", gap: 3, mt: 2 }}>{closed.map(column)}</Box> : null}
        </Box>
      ) : null}
      <Panel schoolId={schoolId} open={!!open} candidate={open?.candidate} stage={open?.stage} stages={d.stages}
        onClose={() => setOpen(null)}
        onSaved={(r) => { setOpen(null); if (r?.hired) { setNote(`${r.candidate.name} is on your staff list now.`); onHired?.(); } load(); }} />
    </Stack>
  );
}

// Staff, Schedule tab: who works in which classroom on which shift, Monday to Friday. Classrooms start from the
// programs on the enrollment settings; shifts start as morning and afternoon. Changes save when you press Save.
import { useEffect, useMemo, useState } from "react";
import { Alert, Autocomplete, Box, Chip, IconButton, TextField } from "@mui/material";
import { Card, Stack, Typography, Button, Icon } from "@ui";
import { staffApi, DAY_LABEL } from "@lib/staff";

export default function ScheduleTab({ schoolId }) {
  const [d, setD] = useState(null);
  const [error, setError] = useState(null);
  const [dirty, setDirty] = useState(false);
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);
  const [newRoom, setNewRoom] = useState("");

  useEffect(() => { if (schoolId) staffApi.schedule(schoolId).then(setD, (e) => setError(e.message)); }, [schoolId]);
  const names = useMemo(() => new Map((d?.staff || []).map((p) => [p.id, p.name])), [d]);
  if (!d) return error ? <Alert severity="error">{error}</Alert> : <Typography variant="bodySmall" lightened>Loading…</Typography>;

  const change = (patch) => { setD({ ...d, ...patch }); setDirty(true); setSaved(false); };
  const setCell = (room, shift, day, ids) => change({ cells: { ...d.cells, [`${room}|${shift}|${day}`]: ids } });
  const addRoom = () => { const r = newRoom.trim(); if (r && !d.classrooms.includes(r)) change({ classrooms: [...d.classrooms, r] }); setNewRoom(""); };
  const dropRoom = (r) => change({ classrooms: d.classrooms.filter((x) => x !== r), cells: Object.fromEntries(Object.entries(d.cells).filter(([k]) => !k.startsWith(`${r}|`))) });
  const setShift = (i, k, v) => change({ shifts: d.shifts.map((s, j) => (j === i ? { ...s, [k]: v } : s)) });
  const addShift = () => change({ shifts: [...d.shifts, { key: `s${Date.now().toString(36)}`, label: "New shift", start: "08:00", end: "12:00" }] });
  const dropShift = (i) => change({ shifts: d.shifts.filter((_, j) => j !== i) });
  const save = async () => {
    setSaving(true); setError(null);
    try { const r = await staffApi.saveSchedule(schoolId, { classrooms: d.classrooms, shifts: d.shifts, cells: d.cells }); setD({ ...d, ...r }); setDirty(false); setSaved(true); }
    catch (e) { setError(e.message); } finally { setSaving(false); }
  };
  const hoursOf = (id) => Object.entries(d.cells).reduce((h, [k, ids]) => {
    if (!ids.includes(id)) return h;
    const s = d.shifts.find((x) => x.key === k.split("|")[1]);
    if (!s) return h;
    const [a, b] = [s.start, s.end].map((t) => Number(t.slice(0, 2)) + Number(t.slice(3)) / 60);
    return h + Math.max(0, b - a);
  }, 0);

  return (
    <Stack spacing={3}>
      {error ? <Alert severity="error" onClose={() => setError(null)}>{error}</Alert> : null}
      {saved ? <Alert severity="success" onClose={() => setSaved(false)}>Schedule saved.</Alert> : null}
      <Card size="small" sx={{ p: 2 }}>
        <Stack spacing={2}>
          <Typography variant="bodyRegular" bold>Classrooms and shifts</Typography>
          <Stack direction="row" spacing={1} flexWrap="wrap" useFlexGap alignItems="center">
            {d.classrooms.map((r) => <Chip key={r} label={r} onDelete={() => dropRoom(r)} />)}
            <TextField size="small" placeholder="Add a classroom" value={newRoom} onChange={(e) => setNewRoom(e.target.value)} onKeyDown={(e) => e.key === "Enter" && addRoom()} sx={{ width: 200 }} />
            <Button small variant="light" onClick={addRoom}><Typography variant="bodySmall" bold>Add</Typography></Button>
          </Stack>
          {d.shifts.map((s, i) => (
            <Stack key={s.key} direction="row" spacing={1} alignItems="center">
              <TextField size="small" label="Shift" value={s.label} onChange={(e) => setShift(i, "label", e.target.value)} sx={{ width: 180 }} />
              <TextField size="small" type="time" label="Starts" InputLabelProps={{ shrink: true }} value={s.start} onChange={(e) => setShift(i, "start", e.target.value)} sx={{ width: 130 }} />
              <TextField size="small" type="time" label="Ends" InputLabelProps={{ shrink: true }} value={s.end} onChange={(e) => setShift(i, "end", e.target.value)} sx={{ width: 130 }} />
              <IconButton aria-label={`Remove ${s.label}`} size="small" onClick={() => dropShift(i)}><Icon type="x" size="small" /></IconButton>
            </Stack>
          ))}
          <Box><Button small variant="text" onClick={addShift}><Typography variant="bodySmall">Add a shift</Typography></Button></Box>
        </Stack>
      </Card>
      {!d.classrooms.length ? (
        <Typography variant="bodySmall" lightened>Add a classroom to start the schedule.</Typography>
      ) : !d.staff.length ? (
        <Typography variant="bodySmall" lightened>Add your staff on the Staff tab to put them on the schedule.</Typography>
      ) : d.classrooms.map((room) => (
        <Card key={room} size="small" sx={{ p: 2, overflowX: "auto" }}>
          <Typography variant="bodyRegular" bold>{room}</Typography>
          <Box component="table" sx={{ mt: 1, borderCollapse: "collapse", minWidth: 900, width: "100%", "& td, & th": { p: 0.75, verticalAlign: "top", borderTop: "1px solid #EEE" } }}>
            <thead><tr><th style={{ width: 130, textAlign: "left" }}><Typography variant="bodySmall" lightened>Shift</Typography></th>
              {d.days.map((day) => <th key={day} style={{ textAlign: "left" }}><Typography variant="bodySmall" lightened>{DAY_LABEL[day]}</Typography></th>)}</tr></thead>
            <tbody>
              {d.shifts.map((s) => (
                <tr key={s.key}>
                  <td><Typography variant="bodySmall" bold>{s.label}</Typography><Typography variant="bodySmall" lightened>{s.start}–{s.end}</Typography></td>
                  {d.days.map((day) => (
                    <td key={day}>
                      <Autocomplete multiple size="small" disableClearable options={d.staff.map((p) => p.id)} getOptionLabel={(id) => names.get(id) || "Not on staff"}
                        value={d.cells[`${room}|${s.key}|${day}`] || []} onChange={(_, v) => setCell(room, s.key, day, v)}
                        renderInput={(p) => <TextField {...p} placeholder="Add" />} sx={{ minWidth: 150 }} />
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </Box>
        </Card>
      ))}
      {d.staff.length && d.classrooms.length ? (
        <Typography variant="bodySmall" lightened>Scheduled hours a week: {d.staff.map((p) => `${p.name} ${Math.round(hoursOf(p.id) * 10) / 10}`).join(" · ")}</Typography>
      ) : null}
      <Box><Button disabled={!dirty || saving} onClick={save}><Typography variant="bodySmall" bold light>{saving ? "Saving…" : "Save schedule"}</Typography></Button></Box>
    </Stack>
  );
}

// Shares the same one-responsibility operation as Facilities. This panel never edits the holder.
import { useEffect, useState } from "react";
import { Alert, Box, MenuItem, TextField } from "@mui/material";
import { Button, Card, Stack, Typography } from "@ui";
import { hostRequest } from "@lib/appFeedback";
import { staffApi } from "@lib/staff";

const name = (p) => p ? p.name + (p.unavailable ? " (check roster)" : "") : "Unassigned";

export default function FacilityAssignments({ schoolId, data, update, reload, editRole }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [saved, setSaved] = useState("");
  const [conflict, setConflict] = useState(null);
  const url = `/api/staff/schools/${encodeURIComponent(schoolId)}/facility-responsibilities`;

  useEffect(() => {
    if (busy || conflict) return undefined;
    window.addEventListener("focus", reload);
    return () => window.removeEventListener("focus", reload);
  }, [busy, conflict, reload]);

  if (!data) return <Alert severity="warning">Check duplicate Facility roles before assigning search work.</Alert>;

  const setup = async () => {
    if (busy) return;
    setBusy(true); setError("");
    try {
      await staffApi.addRoles(schoolId, { fromCatalog: ["Facility"], startup: true });
      reload();
    } catch (e) { setError(e.message); } finally { setBusy(false); }
  };

  const assign = async (item, next) => {
    if (busy || !data.ready || data.rosterUnavailable) return;
    setBusy(true); setError(""); setSaved(""); setConflict(null);
    try {
      const result = await hostRequest(url, {
        method: "PUT", body: JSON.stringify({ roleId: data.roleId, duty: item.key, personKey: next || null, expectedRevision: item.revision }),
      });
      update(result); setSaved("Saved in Staff. Facilities shows the same assignment.");
    } catch (e) {
      setError(e.message);
      if (e.status === 409) {
        try {
          const latest = await hostRequest(url);
          const newer = latest.items.find((x) => x.key === item.key);
          if (latest.roleId !== data.roleId || !latest.ready) { reload(); return; }
          update(latest);
          if (newer && newer.revision !== item.revision && (!next || latest.staff.some((s) => s.key === next))) {
            setConflict({ item: newer, next });
          }
        } catch (err) { setError(err.message); }
      }
    } finally { setBusy(false); }
  };

  return (
    <Card size="small" sx={{ p: 2 }}>
      <details>
        <summary style={{ cursor: "pointer", color: "#007E77", fontWeight: 600 }}>
          Facility · Search responsibilities{data.roleId ? " · " + name(data.holder) : ""}
        </summary>
        <Stack spacing={2} sx={{ mt: 2 }}>
          <Typography variant="bodySmall">
            Choose one person to hold Facility and decide after asking for advice. Others can help with any part of finding and preparing a space.
          </Typography>
          {data.roleId ? <Box><Button small variant="light" onClick={() => editRole(data.roleId)}>
            <Typography variant="bodySmall" bold>{data.holder ? "Edit Facility holder" : "Choose Facility holder"}</Typography>
          </Button></Box> : null}
          {!data.ready ? (
            <Box><Button small disabled={busy} onClick={setup}>
              <Typography variant="bodySmall" bold light>{data.roleId ? "Add the search responsibility" : "Add Facility with search responsibilities"}</Typography>
            </Button></Box>
          ) : (
            <>
              <Typography variant="bodySmall" lightened>Optional choices save immediately, here and in Facilities. They leave the role holder unchanged.</Typography>
              {data.rosterUnavailable ? <Alert severity="warning">Check the staff list before assigning work.</Alert>
                : !data.staff.length ? <Alert severity="info">Add people to the current staff list to assign work.</Alert> : null}
              {data.items.map((item) => (
                <Box key={item.key} sx={{ display: "grid", gap: 1, alignItems: "start", gridTemplateColumns: { xs: "1fr", sm: "1fr 14rem" } }}>
                  <details>
                    <summary style={{ cursor: "pointer", paddingBlock: 8 }}>{item.label}</summary>
                    <Typography variant="bodySmall">{item.purpose}</Typography>
                    <Typography variant="bodySmall"><strong>Before opening</strong> · {item.before}</Typography>
                    <Typography variant="bodySmall"><strong>Once open</strong> · {item.after}</Typography>
                    <Typography variant="bodySmall"><strong>Ask for advice</strong> · {item.advice}</Typography>
                  </details>
                  <TextField select size="small" value={item.assignee?.key || ""} disabled={busy || !!conflict || data.rosterUnavailable}
                    SelectProps={{ displayEmpty: true, inputProps: { "aria-label": item.label } }} onChange={(e) => assign(item, e.target.value)}>
                    <MenuItem value=""><em>Unassigned</em></MenuItem>
                    {item.assignee?.unavailable ? <MenuItem disabled value={item.assignee.key}>{name(item.assignee)}</MenuItem> : null}
                    {data.staff.map((s) => <MenuItem key={s.key} value={s.key}>{s.name}</MenuItem>)}
                  </TextField>
                </Box>
              ))}
            </>
          )}
          {error ? <Alert severity="error">{error}</Alert> : null}
          {conflict ? <Alert severity="warning">
            {conflict.item.label} is now {name(conflict.item.assignee)}. Replace with {name(data.staff.find((s) => s.key === conflict.next))}?
            <Stack direction="row" spacing={1}>
              <Button small variant="text" onClick={() => { setConflict(null); setError(""); }}><Typography variant="bodySmall" bold>Keep newer choice</Typography></Button>
              <Button small variant="text" onClick={() => assign(conflict.item, conflict.next)}><Typography variant="bodySmall" bold>Replace</Typography></Button>
            </Stack>
          </Alert> : null}
          <div role="status">{busy ? "Saving…" : saved}</div>
        </Stack>
      </details>
    </Card>
  );
}

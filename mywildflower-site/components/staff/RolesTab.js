// Staff, Roles tab: how the teacher leaders divide the work of running the school, following Wildflower's roles and
// responsibilities practice. Start from Wildflower's list of common roles (or your own), each person says how much
// they want each role, the team settles a holder and supporters for each (with suggestions that follow everyone's
// wishes and spread the load), and writes down how the holder keeps the others involved. Review every year, and
// whenever someone joins or leaves.
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  Alert, Autocomplete, Box, Checkbox, Chip, Drawer, FormControlLabel, IconButton, LinearProgress, MenuItem, Table, TableBody,
  TableCell, TableHead, TableRow, TextField, ToggleButton, ToggleButtonGroup,
} from "@mui/material";
import { Card, Stack, Typography, Button, Link, Icon } from "@ui";
import { staffApi, fmtDate, FREQ_LABEL } from "@lib/staff";
import FacilityAssignments from "./FacilityAssignments";

const RATING_COLOR = { want: "#2E7D32", grow: "#1565C0", glad: "#6D8F3B", rather_not: "#B54708" };
const freqSummary = (acc) => {
  const c = {};
  for (const a of acc) c[a.frequency] = (c[a.frequency] || 0) + 1;
  return ["weekly", "monthly", "quarterly", "annual", "ongoing"].filter((f) => c[f]).map((f) => `${c[f]} ${FREQ_LABEL[f].toLowerCase()}`).join(" · ");
};

export default function RolesTab({ schoolId }) {
  return <SchoolRoles key={schoolId} schoolId={schoolId} />;
}

function SchoolRoles({ schoolId }) {
  const [d, setD] = useState(null);
  const [error, setError] = useState(null);
  const [view, setView] = useState("roles");
  const [editing, setEditing] = useState(null); // a role, or {} for a new one
  const [picking, setPicking] = useState(false);
  const [choosingPeople, setChoosingPeople] = useState(false);
  const [suggestions, setSuggestions] = useState(null);

  const request = useRef(0);
  const load = useCallback(() => {
    if (!schoolId) return;
    const seq = ++request.current;
    staffApi.roles(schoolId).then((result) => {
      if (seq === request.current) setD(result);
    }, (e) => {
      if (seq !== request.current) return;
      if (e.status === 403 || e.status === 401) setD(null);
      setError(e.message);
    });
  }, [schoolId]);
  useEffect(() => { load(); }, [load]);
  const run = async (fn) => { setError(null); try { await fn(); load(); } catch (e) { setError(e.message); } };

  if (!d) return error ? <Alert severity="error">{error}</Alert> : <Typography variant="bodySmall" lightened>Loading…</Typography>;
  const open = d.roles.filter((r) => !r.holder).length;

  const suggest = async (all) => {
    setError(null);
    try { const r = await staffApi.suggestRoles(schoolId, all); setSuggestions(r.suggestions); } catch (e) { setError(e.message); }
  };

  return (
    <Stack spacing={3}>
      {error ? <Alert severity="error" onClose={() => setError(null)}>{error}</Alert> : null}
      <Typography variant="bodySmall" lightened>
        Divide the work of running the school into roles, each with one person who holds it and decides, and others who support them.
        Each of you says which roles you want, are glad to take, or want to grow into. Look again every year and whenever someone joins or leaves.{" "}
        <Link href="/library/subjob/culture.roles">How other Wildflower schools do it</Link>
      </Typography>

      <ReviewCard d={d} schoolId={schoolId} run={run} />
      <FacilityAssignments schoolId={schoolId} data={d.facility} reload={load}
        editRole={(id) => setEditing(d.roles.find((r) => r.id === id))}
        update={(facility) => { request.current++; setD((current) => current && { ...current, facility }); }} />

      <Stack direction="row" spacing={1} alignItems="center" flexWrap="wrap" useFlexGap>
        <Typography variant="bodySmall" bold>Dividing the roles:</Typography>
        {d.people.length ? d.people.map((p) => <Chip key={p.key} size="small" label={p.left ? `${p.name} (left)` : p.name} />)
          : <Typography variant="bodySmall" lightened>nobody chosen yet</Typography>}
        <Button small variant="text" onClick={() => setChoosingPeople(true)}><Typography variant="bodySmall">{d.peopleChosen ? "Change" : "Choose"}</Typography></Button>
      </Stack>

      {!d.roles.length ? (
        <Card size="small" sx={{ p: 3 }}>
          <Stack spacing={2} alignItems="flex-start">
            <Typography variant="bodyRegular" bold>Start with Wildflower's list of roles</Typography>
            <Typography variant="bodySmall">Twenty or so roles most Wildflower schools need, such as Finance, Admissions and enrollment, Facility and Licensing, each with its purpose and what it covers. Pick the ones that fit; change anything after.</Typography>
            <Stack direction="row" spacing={1}>
              <Button small onClick={() => setPicking(true)}><Typography variant="bodySmall" bold light>Choose from Wildflower's list</Typography></Button>
              <Button small variant="light" onClick={() => setEditing({})}><Typography variant="bodySmall" bold>Add your own role</Typography></Button>
            </Stack>
          </Stack>
        </Card>
      ) : (
        <>
          <Stack direction="row" spacing={2} alignItems="center" justifyContent="space-between" flexWrap="wrap" useFlexGap>
            <ToggleButtonGroup size="small" exclusive value={view} onChange={(_, v) => v && setView(v)}>
              <ToggleButton value="roles">Roles ({d.roles.length})</ToggleButton>
              <ToggleButton value="wishes">Who wants what</ToggleButton>
              <ToggleButton value="people">By person</ToggleButton>
            </ToggleButtonGroup>
            <Stack direction="row" spacing={1}>
              {open ? <Button small onClick={() => suggest(false)}><Typography variant="bodySmall" bold light>Suggest holders for {open} open role{open === 1 ? "" : "s"}</Typography></Button> : null}
              <Button small variant="light" onClick={() => setPicking(true)}><Typography variant="bodySmall" bold>Add from Wildflower's list</Typography></Button>
              <Button small variant="light" onClick={() => setEditing({})}><Typography variant="bodySmall" bold>Add a role</Typography></Button>
            </Stack>
          </Stack>
          {view === "wishes" ? <WishesGrid d={d} schoolId={schoolId} onError={setError} onChanged={load} />
            : view === "people" ? <ByPerson d={d} onOpen={setEditing} />
            : <RoleCards d={d} onOpen={setEditing} />}
        </>
      )}

      <RoleDrawer role={editing} d={d} schoolId={schoolId} onClose={() => setEditing(null)} onSaved={() => { setEditing(null); load(); }} />
      <CatalogDrawer open={picking} d={d} schoolId={schoolId} onClose={() => setPicking(false)} onAdded={() => { setPicking(false); load(); }} />
      <PeopleDrawer open={choosingPeople} d={d} schoolId={schoolId} onClose={() => setChoosingPeople(false)} onSaved={() => { setChoosingPeople(false); load(); }} />
      <SuggestionsDrawer list={suggestions} schoolId={schoolId} onClose={() => setSuggestions(null)} onDone={() => { setSuggestions(null); load(); }} />
    </Stack>
  );
}

function ReviewCard({ d, run, schoolId }) {
  const r = d.review;
  return (
    <Alert severity={r.due && d.roles.length ? "warning" : "info"} icon={false}
      action={d.roles.length ? (
        <Button small variant="light" onClick={() => run(() => staffApi.saveRolesSettings(schoolId, { reviewed: true }))}>
          <Typography variant="bodySmall" bold>We reviewed them today</Typography>
        </Button>
      ) : null}>
      <Typography variant="bodySmall">
        {r.reviewedOn ? <>Last reviewed {fmtDate(r.reviewedOn)}. </> : null}{d.roles.length ? r.reason : "Once your roles are set, review them together every year."}
      </Typography>
    </Alert>
  );
}

function PersonChip({ who, d }) {
  const left = who && !d.staff.some((s) => s.key === who.key);
  return who ? <Chip size="small" color="primary" variant="outlined" label={left ? `${who.name} (left)` : who.name} />
    : <Chip size="small" color="warning" label="No one yet" />;
}

function RoleCards({ d, onOpen }) {
  return (
    <Box sx={{ display: "grid", gridTemplateColumns: { xs: "1fr", md: "1fr 1fr", xl: "1fr 1fr 1fr" }, gap: 2, alignItems: "start" }}>
      {d.roles.map((r) => (
        <Card key={r.id} size="small" sx={{ p: 2, cursor: "pointer" }} onClick={() => onOpen(r)}>
          <Stack spacing={1}>
            <Stack direction="row" justifyContent="space-between" alignItems="center" spacing={1}>
              <Typography variant="bodyRegular" bold highlight>{r.name}</Typography>
              <PersonChip who={r.holder} d={d} />
            </Stack>
            {r.purpose ? <Typography variant="bodySmall" lightened>{r.purpose}</Typography> : null}
            {r.supporters.length ? <Typography variant="bodySmall">Supported by {r.supporters.map((s) => s.name).join(", ")}</Typography> : null}
            <Typography variant="bodySmall" lightened>
              {r.accountabilities.length ? freqSummary(r.accountabilities) : "No accountabilities yet"}
              {r.holder && r.heldSince ? ` · held since ${fmtDate(r.heldSince)}` : ""}
            </Typography>
          </Stack>
        </Card>
      ))}
    </Box>
  );
}

function WishesGrid({ d, schoolId, onError, onChanged }) {
  const [prefs, setPrefs] = useState(() => Object.fromEntries(d.roles.map((r) => [r.id, r.prefs])));
  useEffect(() => { setPrefs(Object.fromEntries(d.roles.map((r) => [r.id, r.prefs]))); }, [d]);
  const people = d.people.filter((p) => !p.left);
  if (!people.length) return <Alert severity="info">Choose who is dividing the roles first (above).</Alert>;
  const set = async (roleId, key, rating) => {
    setPrefs({ ...prefs, [roleId]: { ...prefs[roleId], [key]: rating || undefined } });
    try { await staffApi.setPref(schoolId, roleId, key, rating); } catch (e) { onError(e.message); onChanged(); }
  };
  return (
    <Stack spacing={1}>
      <Typography variant="bodySmall" lightened>Each person fills in their own column. Saves as you go.</Typography>
      <Box sx={{ overflowX: "auto" }}>
        <Table size="small">
          <TableHead>
            <TableRow>
              <TableCell>Role</TableCell>
              {people.map((p) => <TableCell key={p.key}>{p.name}</TableCell>)}
              <TableCell>Holder</TableCell>
            </TableRow>
          </TableHead>
          <TableBody>
            {d.roles.map((r) => (
              <TableRow key={r.id}>
                <TableCell><Typography variant="bodySmall" bold>{r.name}</Typography></TableCell>
                {people.map((p) => {
                  const v = prefs[r.id]?.[p.key] || "";
                  return (
                    <TableCell key={p.key}>
                      <TextField select size="small" value={v} onChange={(e) => set(r.id, p.key, e.target.value)}
                        sx={{ minWidth: 170, "& .MuiSelect-select": { color: RATING_COLOR[v] || "inherit", fontWeight: v ? 600 : 400 } }}
                        SelectProps={{ displayEmpty: true }}>
                        <MenuItem value=""><em>Not yet</em></MenuItem>
                        {d.ratings.map((x) => <MenuItem key={x.key} value={x.key}>{x.label}</MenuItem>)}
                      </TextField>
                    </TableCell>
                  );
                })}
                <TableCell><PersonChip who={r.holder} d={d} /></TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </Box>
    </Stack>
  );
}

function ByPerson({ d, onOpen }) {
  const max = Math.max(1, ...d.loads.map((l) => l.load));
  const byId = new Map(d.roles.map((r) => [r.id, r]));
  return (
    <Stack spacing={2}>
      <Typography variant="bodySmall" lightened>The bar compares how much each person carries: weekly work counts most, yearly work least, and supporting a role counts a little.</Typography>
      <Box sx={{ display: "grid", gridTemplateColumns: { xs: "1fr", md: "1fr 1fr" }, gap: 2, alignItems: "start" }}>
        {d.loads.map((l) => (
          <Card key={l.key} size="small" sx={{ p: 2 }}>
            <Stack spacing={1}>
              <Typography variant="bodyRegular" bold>{l.name}</Typography>
              <LinearProgress variant="determinate" value={(l.load / max) * 100} sx={{ height: 8, borderRadius: 4 }} />
              <Typography variant="bodySmall" lightened>
                {["weekly", "monthly", "quarterly", "annual", "ongoing"].filter((f) => l.count[f]).map((f) => `${l.count[f]} ${FREQ_LABEL[f].toLowerCase()}`).join(" · ") || "No accountabilities yet"}
              </Typography>
              <Typography variant="bodySmall" bold>Holds</Typography>
              <Stack direction="row" spacing={1} flexWrap="wrap" useFlexGap>
                {l.held.length ? l.held.map((id) => <Chip key={id} size="small" label={byId.get(id)?.name} onClick={() => onOpen(byId.get(id))} />)
                  : <Typography variant="bodySmall" lightened>No roles yet</Typography>}
              </Stack>
              {l.supporting.length ? (
                <>
                  <Typography variant="bodySmall" bold>Supports</Typography>
                  <Stack direction="row" spacing={1} flexWrap="wrap" useFlexGap>
                    {l.supporting.map((id) => <Chip key={id} size="small" variant="outlined" label={byId.get(id)?.name} onClick={() => onOpen(byId.get(id))} />)}
                  </Stack>
                </>
              ) : null}
              {l.longHeld.length ? <Typography variant="bodySmall" lightened>Held more than two years: {l.longHeld.join(", ")}. Is someone else ready to grow into it?</Typography> : null}
            </Stack>
          </Card>
        ))}
      </Box>
    </Stack>
  );
}

const SideDrawer = ({ open, onClose, title, children, wide }) => (
  <Drawer anchor="right" open={open} onClose={onClose}>
    <Box sx={{ width: { xs: "100vw", sm: wide ? 560 : 440 }, maxWidth: "100vw", boxSizing: "border-box", p: 3 }}>
      <Stack spacing={2}>
        <Stack direction="row" justifyContent="space-between" alignItems="center">
          <Typography variant="h4" bold>{title}</Typography>
          <IconButton aria-label="Close" onClick={onClose}><Icon type="x" /></IconButton>
        </Stack>
        {children}
      </Stack>
    </Box>
  </Drawer>
);

function RoleDrawer({ role, d, schoolId, onClose, onSaved }) {
  const [f, setF] = useState(null);
  const [error, setError] = useState(null);
  const [saving, setSaving] = useState(false);
  useEffect(() => {
    if (!role) return;
    setError(null);
    setF({
      name: role.name || "", purpose: role.purpose || "", holder: role.holder?.key || "", supporters: (role.supporters || []).map((s) => s.key),
      involve: role.involve || "", heldSince: role.heldSince || "", notes: role.notes || "",
      accountabilities: role.accountabilities?.length ? role.accountabilities : [{ text: "", frequency: "ongoing" }],
    });
  }, [role]);
  const staff = d.staff;
  const nameOf = useMemo(() => new Map([...staff.map((s) => [s.key, s.name]), ...(role?.holder ? [[role.holder.key, role.holder.name]] : [])]), [staff, role]);
  if (!role || !f) return null;
  const isNew = !role.id;
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value });
  const setAcc = (i, k, v) => setF({ ...f, accountabilities: f.accountabilities.map((a, j) => (j === i ? { ...a, [k]: v } : a)) });
  const holderLeft = role.holder && !staff.some((s) => s.key === role.holder.key);
  const save = async () => {
    setSaving(true); setError(null);
    const body = {
      name: f.name, purpose: f.purpose, involve: f.involve, notes: f.notes, accountabilities: f.accountabilities.filter((a) => a.text.trim()),
      holder: holderLeft && f.holder === role.holder.key ? undefined : f.holder || null,
      supporters: f.supporters.filter((k) => staff.some((s) => s.key === k)),
    };
    const heldChanged = (role.heldSince || "") !== f.heldSince;
    if (heldChanged || (!isNew && f.holder === (role.holder?.key || ""))) body.heldSince = f.heldSince || null;
    if (body.holder === undefined) delete body.holder;
    try {
      if (isNew) await staffApi.addRoles(schoolId, body); else await staffApi.saveRole(schoolId, role.id, body);
      onSaved();
    } catch (e) { setError(e.message); } finally { setSaving(false); }
  };
  const remove = async () => {
    if (!window.confirm(`Remove the ${role.name} role?`)) return;
    try { await staffApi.removeRole(schoolId, role.id); onSaved(); } catch (e) { setError(e.message); }
  };
  return (
    <SideDrawer open onClose={onClose} title={isNew ? "Add a role" : role.name} wide>
      {error ? <Alert severity="error">{error}</Alert> : null}
      <TextField label="Role" value={f.name} onChange={set("name")} required />
      <TextField label="Purpose" helperText="What the school can count on when this role is done well." value={f.purpose} onChange={set("purpose")} multiline minRows={2} />
      <TextField select label="Who holds it" value={f.holder} onChange={set("holder")} SelectProps={{ displayEmpty: true }} InputLabelProps={{ shrink: true }}
        helperText="One person holds each role and makes its decisions, after asking advice.">
        <MenuItem value=""><em>No one yet</em></MenuItem>
        {holderLeft ? <MenuItem value={role.holder.key}>{role.holder.name} (left)</MenuItem> : null}
        {staff.map((s) => <MenuItem key={s.key} value={s.key}>{s.name}{s.role ? ` · ${s.role}` : ""}</MenuItem>)}
      </TextField>
      {f.holder ? <TextField type="date" label="Held since" InputLabelProps={{ shrink: true }} value={f.heldSince} onChange={set("heldSince")} /> : null}
      <Autocomplete multiple options={staff.map((s) => s.key).filter((k) => k !== f.holder)} value={f.supporters.filter((k) => k !== f.holder)}
        getOptionLabel={(k) => nameOf.get(k) || "Someone who left"} onChange={(_, v) => setF({ ...f, supporters: v })}
        renderInput={(p) => <TextField {...p} label="Supported by" helperText="People who help, or are kept in the loop." />} />
      <TextField label="How the holder keeps others involved" value={f.involve} onChange={set("involve")} multiline minRows={2}
        placeholder="Copies the others on family emails; decides admissions together at a weekly meeting…" />
      <Typography variant="bodyRegular" bold>Accountabilities</Typography>
      {f.accountabilities.map((a, i) => (
        <Stack key={i} direction="row" spacing={1} alignItems="center">
          <TextField size="small" fullWidth sx={{ minWidth: 0 }} value={a.text} placeholder="What this role takes care of" onChange={(e) => setAcc(i, "text", e.target.value)} />
          <TextField select size="small" value={a.frequency} onChange={(e) => setAcc(i, "frequency", e.target.value)} sx={{ width: 130, flexShrink: 0 }}>
            {d.frequencies.map((x) => <MenuItem key={x} value={x}>{FREQ_LABEL[x]}</MenuItem>)}
          </TextField>
          <IconButton size="small" aria-label="Remove" onClick={() => setF({ ...f, accountabilities: f.accountabilities.filter((_, j) => j !== i) })}><Icon type="x" size="small" /></IconButton>
        </Stack>
      ))}
      <Box><Button small variant="text" onClick={() => setF({ ...f, accountabilities: [...f.accountabilities, { text: "", frequency: "ongoing" }] })}><Typography variant="bodySmall">Add an accountability</Typography></Button></Box>
      <TextField label="Notes" value={f.notes} onChange={set("notes")} multiline minRows={2} />
      <Stack direction="row" spacing={1} justifyContent="space-between">
        <Button disabled={saving || !f.name.trim()} onClick={save}><Typography variant="bodySmall" bold light>{saving ? "Saving…" : isNew ? "Add" : "Save"}</Typography></Button>
        {!isNew ? <Button variant="text" onClick={remove}><Typography variant="bodySmall">Remove this role</Typography></Button> : null}
      </Stack>
    </SideDrawer>
  );
}

function CatalogDrawer({ open, d, schoolId, onClose, onAdded }) {
  const fresh = d.catalog.filter((c) => !c.added);
  const [picked, setPicked] = useState([]);
  const [startup, setStartup] = useState(false);
  const [error, setError] = useState(null);
  useEffect(() => { if (open) { setPicked(fresh.map((c) => c.name)); setError(null); } }, [open]); // eslint-disable-line react-hooks/exhaustive-deps
  const add = async () => {
    try { await staffApi.addRoles(schoolId, { fromCatalog: picked, startup }); onAdded(); } catch (e) { setError(e.message); }
  };
  return (
    <SideDrawer open={open} onClose={onClose} title="Wildflower's list of roles" wide>
      <Typography variant="bodySmall" lightened>Common roles in Wildflower schools, each with its purpose and accountabilities. Untick any you don't need; you can change everything after.</Typography>
      {error ? <Alert severity="error">{error}</Alert> : null}
      {!fresh.length ? <Typography variant="bodySmall">You have every role on the list already.</Typography> : (
        <>
          <FormControlLabel control={<Checkbox checked={startup} onChange={(e) => setStartup(e.target.checked)} />}
            label={<Typography variant="bodySmall">We're still opening: add the startup tasks too (forming the board, licensing, finding the space…)</Typography>} />
          {fresh.map((c) => (
            <FormControlLabel key={c.name} sx={{ alignItems: "flex-start" }}
              control={<Checkbox checked={picked.includes(c.name)} onChange={(e) => setPicked(e.target.checked ? [...picked, c.name] : picked.filter((x) => x !== c.name))} />}
              label={<Box sx={{ pt: 1 }}><Typography variant="bodySmall" bold>{c.name}</Typography><Typography variant="bodySmall" lightened>{c.purpose}</Typography></Box>} />
          ))}
          <Box><Button disabled={!picked.length} onClick={add}><Typography variant="bodySmall" bold light>Add {picked.length} role{picked.length === 1 ? "" : "s"}</Typography></Button></Box>
        </>
      )}
    </SideDrawer>
  );
}

function PeopleDrawer({ open, d, schoolId, onClose, onSaved }) {
  const [keys, setKeys] = useState([]);
  const [error, setError] = useState(null);
  useEffect(() => { if (open) { setKeys(d.people.filter((p) => !p.left).map((p) => p.key)); setError(null); } }, [open, d]);
  const save = async () => { try { await staffApi.saveRolesSettings(schoolId, { people: keys }); onSaved(); } catch (e) { setError(e.message); } };
  return (
    <SideDrawer open={open} onClose={onClose} title="Who is dividing the roles">
      <Typography variant="bodySmall" lightened>Usually the teacher leaders. Anyone on your staff list can hold or support a role either way.</Typography>
      {error ? <Alert severity="error">{error}</Alert> : null}
      {!d.staff.length ? <Alert severity="info">Add your team under the Staff tab first.</Alert> : d.staff.map((s) => (
        <FormControlLabel key={s.key} control={<Checkbox checked={keys.includes(s.key)} onChange={(e) => setKeys(e.target.checked ? [...keys, s.key] : keys.filter((k) => k !== s.key))} />}
          label={<Typography variant="bodySmall">{s.name}{s.role ? ` · ${s.role}` : ""}</Typography>} />
      ))}
      <Box><Button onClick={save}><Typography variant="bodySmall" bold light>Save</Typography></Button></Box>
    </SideDrawer>
  );
}

function SuggestionsDrawer({ list, schoolId, onClose, onDone }) {
  const [keep, setKeep] = useState([]);
  const [error, setError] = useState(null);
  useEffect(() => { if (list) { setKeep(list.map((s) => s.roleId)); setError(null); } }, [list]);
  if (!list) return null;
  const accept = async () => {
    try { await staffApi.assignRoles(schoolId, list.filter((s) => keep.includes(s.roleId)).map((s) => ({ roleId: s.roleId, personKey: s.person.key }))); onDone(); }
    catch (e) { setError(e.message); }
  };
  return (
    <SideDrawer open onClose={onClose} title="Suggested holders" wide>
      <Typography variant="bodySmall" lightened>From what each of you said in Who wants what, spreading the load. A starting point for your conversation: keep the ones you agree on.</Typography>
      {error ? <Alert severity="error">{error}</Alert> : null}
      {!list.length ? <Typography variant="bodySmall">Every role has a holder.</Typography> : list.map((s) => (
        <FormControlLabel key={s.roleId} sx={{ alignItems: "flex-start" }}
          control={<Checkbox checked={keep.includes(s.roleId)} onChange={(e) => setKeep(e.target.checked ? [...keep, s.roleId] : keep.filter((x) => x !== s.roleId))} />}
          label={<Box sx={{ pt: 1 }}><Typography variant="bodySmall"><b>{s.role}</b>: {s.person.name}</Typography><Typography variant="bodySmall" lightened>{s.why}</Typography></Box>} />
      ))}
      {list.length ? <Box><Button disabled={!keep.length} onClick={accept}><Typography variant="bodySmall" bold light>Use {keep.length} of these</Typography></Button></Box> : null}
    </SideDrawer>
  );
}

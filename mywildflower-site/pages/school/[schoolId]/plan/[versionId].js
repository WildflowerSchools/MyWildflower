// One version of a school's annual plan. Its parts: the enrollment plan, tuition and aid, the daily schedule,
// staffing (checked against the licensing ratios for every part of the day), the budget it all adds up to,
// and a single proposal for board review. Drafts save as you type.
import { useCallback, useEffect, useRef, useState } from "react";
import { useRouter } from "next/router";
import { serverSideTranslations } from "next-i18next/serverSideTranslations";
import { Alert, Box, Chip, MenuItem, Skeleton, Table, TableBody, TableCell, TableHead, TableRow, TextField } from "@mui/material";
import { Stack, Typography, Button, Link } from "@ui";
import useAuth from "@lib/utils/useAuth";
import { planApi, STATUS, AGE_GROUPS, EXPENSE_GROUPS, LICENSED_ROLES, FUNDER_KINDS, FUNDER_STATUS, CAMPAIGN_KINDS, money } from "@lib/plan";
import { stateCardsApi } from "@lib/stateCards";
import { PlanFrame, Panel, Num, Rows, Summary } from "@components/plan/PlanParts";

const PARTS = [
  ["enrollment", "Enrollment"],
  ["tuition", "Tuition and aid"],
  ["schedule", "Daily schedule"],
  ["staffing", "Staffing and ratios"],
  ["fundraising", "Fundraising"],
  ["budget", "Budget"],
  ["outlook", "Outlook and cash"],
  ["approval", "Board review"],
];
const ageOptions = Object.entries(AGE_GROUPS);
const RATIO_FACTS = ["Age groups", "Ratios and group sizes", "Mixed-age groups", "Nap time"];

export default function PlanVersion() {
  const router = useRouter();
  const { schoolId, versionId } = router.query;
  useAuth("/login");
  const [v, setV] = useState(null);
  const [inputs, setInputs] = useState(null);
  const [part, setPart] = useState("enrollment");
  const [saving, setSaving] = useState("");
  const [error, setError] = useState(null);
  const [notice, setNotice] = useState(null);
  const timer = useRef(null);
  const latest = useRef(null);
  const revision = useRef(null);
  const queue = useRef(Promise.resolve());
  const [busy, setBusy] = useState(false);
  const pending = busy || (saving !== "" && saving !== "Saved");

  const load = useCallback(async () => {
    if (!versionId || !schoolId) return;
    try {
      const r = await planApi.get(versionId);
      if (r.schoolKey !== schoolId) throw new Error("Open this version from its own school.");
      revision.current = r.revision;
      setV(r); setInputs(r.inputs);
    } catch (e) { setError(e.message); }
  }, [versionId, schoolId]);
  useEffect(() => { load(); }, [load]);
  useEffect(() => { if (router.query.part) setPart(String(router.query.part)); }, [router.query.part]);

  // Serialize overlapping blur and line changes against this browser’s latest
  // acknowledged revision. A stale revision can never replace another editor's work.
  const save = useCallback((body) => {
    setSaving("Saving…");
    queue.current = queue.current.then(async () => {
      try {
        const r = await planApi.update(versionId, { ...body, revision: revision.current });
        revision.current = r.revision;
        setV(r);
        if (latest.current === body.inputs) { setInputs(r.inputs); latest.current = null; }
        if (latest.current === null) setSaving("Saved");
      } catch (e) { setSaving("Not saved"); setError(`Not saved: ${e.message}`); }
    });
  }, [versionId]);

  // Every change saves itself a moment after typing stops, so no work is lost.
  const change = (next) => {
    setInputs(next);
    latest.current = next;
    setSaving("Changes not saved yet…");
    clearTimeout(timer.current);
    timer.current = setTimeout(() => save({ inputs: next }), 900);
  };
  useEffect(() => () => clearTimeout(timer.current), []);
  useEffect(() => {
    const warn = (e) => { if (saving && saving !== "Saved") { e.preventDefault(); e.returnValue = ""; } };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [saving]);

  const act = async (fn, done) => {
    if (pending) return null;
    setBusy(true); setError(null); setNotice(null);
    try { const r = await fn(); if (r?.id === versionId) { revision.current = r.revision; setV(r); setInputs(r.inputs); } if (done) setNotice(done(r)); return r; } catch (e) { setError(e.message); return null; } finally { setBusy(false); }
  };
  const copy = async (revise) => {
    const r = await act(() => planApi.create({ schoolKey: schoolId, from: versionId, revision: v.revision, revise }));
    if (r) router.push(`/school/${schoolId}/plan/${r.id}`);
  };

  if (!v || !inputs || v.id !== versionId || v.schoolKey !== schoolId) {
    return <PlanFrame schoolId={schoolId} tab="year">{error ? <Alert severity="error">{error}</Alert> : <Skeleton height={300} />}</PlanFrame>;
  }
  const locked = !v.editable || busy;
  const tuitionLocked = locked || v.tuitionLocked;
  const c = v.computed;
  const set = (path, value) => {
    const next = structuredClone(inputs);
    const keys = path.split(".");
    let o = next;
    for (const k of keys.slice(0, -1)) o = o[k];
    o[keys[keys.length - 1]] = value;
    change(next);
  };
  const programNames = inputs.enrollment.programs.map((p) => [p.name, p.name]);

  return (
    <PlanFrame schoolId={schoolId} tab="year" title={v.name}>
      <Stack spacing={2}>
        <Box sx={{ display: "flex", gap: 1.5, alignItems: "center", flexWrap: "wrap" }}>
          <Link href={`/school/${schoolId}/plan`}><Typography variant="bodySmall">Versions</Typography></Link>
          <Typography variant="bodySmall" lightened>/ {v.fiscalLabel}</Typography>
          {v.revises || v.copiedFrom ? <Link href={`/school/${schoolId}/plan/${v.revises || v.copiedFrom}`}><Typography variant="bodySmall">{v.revises ? "Earlier budget" : "Source version"}</Typography></Link> : null}
          <Chip size="small" color={STATUS[v.status].color} label={STATUS[v.status].label} />
          {v.tuitionStatus !== "draft" && v.tuitionStatus !== v.status ? <Chip size="small" color={STATUS[v.tuitionStatus].color} label={`Tuition: ${STATUS[v.tuitionStatus].label.toLowerCase()}`} /> : null}
          {v.canChange ? <Box sx={{ ml: "auto", display: "flex", gap: 1, flexWrap: "wrap" }}>
            <Button small variant="light" disabled={pending} onClick={() => copy(false)}><Typography variant="bodySmall" bold>Copy as a new scenario</Typography></Button>
            {v.status === "approved" ? <Button small disabled={pending} onClick={() => copy(true)}><Typography variant="bodySmall" bold light>Revise this budget</Typography></Button> : null}
          </Box> : null}
        </Box>
        <Box sx={{ display: "flex", gap: 1.5, flexWrap: "wrap" }}>
          <TextField size="small" label="Name" defaultValue={v.name} disabled={locked} sx={{ width: 360, maxWidth: "100%" }}
            onBlur={(e) => e.target.value.trim() && e.target.value !== v.name && save({ name: e.target.value })} />
          <TextField size="small" label="Notes" defaultValue={v.notes} disabled={locked} sx={{ flex: "1 1 300px" }}
            onBlur={(e) => e.target.value !== v.notes && save({ notes: e.target.value })} />
        </Box>
        {!v.canChange ? <Alert severity="info">You can review the school’s plan here. Teacher leaders make changes.</Alert> : !v.editable ? <Alert severity="info">This version has gone to the board, so it no longer changes. Copy it to try something else{v.status === "approved" ? ", or revise it to change the approved budget" : ""}.</Alert> : null}
        {error ? <Alert severity="error" onClose={() => setError(null)}>{error}</Alert> : null}
        {notice ? <Alert severity="success" onClose={() => setNotice(null)}>{notice}</Alert> : null}
        <Summary s={v.summary} saving={locked ? "" : saving} />
        <Box sx={{ display: "flex", gap: 1, flexWrap: "wrap" }}>
          {PARTS.map(([k, label]) => (
            <Chip key={k} label={label} clickable color={part === k ? "primary" : "default"} variant={part === k ? "filled" : "outlined"} onClick={() => setPart(k)} />
          ))}
        </Box>

        {part === "enrollment" ? (
          <Panel title="Enrollment plan" intro="Each program (classroom type): its seats, the students you plan on, its age group (for the ratios) and how many rooms it uses.">
            <Rows disabled={locked} rows={inputs.enrollment.programs} onChange={(r) => set("enrollment.programs", r)} addLabel="Add a program"
              blank={{ name: "", seats: 0, students: 0, ageGroup: "preschool", rooms: 1 }}
              columns={[{ key: "name", label: "Program", type: "text" }, { key: "seats", label: "Seats", type: "number", width: 90 }, { key: "students", label: "Students", type: "number", width: 100 },
                { key: "ageGroup", label: "Age group", type: "select", options: ageOptions }, { key: "rooms", label: "Rooms", type: "number", width: 80 }]} />
            <Box sx={{ mt: 2, display: "flex", gap: 2 }}>
              <TextField select size="small" label="School type" value={inputs.kind} disabled={locked} sx={{ width: 180 }} onChange={(e) => set("kind", e.target.value)}>
                <MenuItem value="independent">Independent</MenuItem><MenuItem value="charter">Charter</MenuItem>
              </TextField>
            </Box>
          </Panel>
        ) : null}

        {part === "tuition" ? (
          <Stack spacing={2}>
            {v.tuitionLocked && !locked ? <Alert severity="info">Your board adopted this tuition schedule{v.tuitionApprovedOn ? ` on ${v.tuitionApprovedOn}` : ""}. It stays as adopted; the rest of the plan can still change.</Alert> : null}
            <Panel title="Tuition schedule" intro="The yearly price for each program and option. Choose the option to use for each program with more than one rate.">
              <Rows disabled={tuitionLocked} rows={inputs.tuition.rates} onChange={(r) => set("tuition.rates", r)} addLabel="Add a rate"
                blank={{ program: inputs.enrollment.programs[0]?.name || "", option: "Full day, 5 days", annual: 0 }}
                columns={[{ key: "program", label: "Program", type: programNames.length ? "select" : "text", options: programNames }, { key: "option", label: "Option", type: "text" }, { key: "annual", label: "A year", type: "money", width: 140 }]} />
              {inputs.enrollment.programs.map((p, n) => {
                const choices = inputs.tuition.rates.filter(t => t.program.toLowerCase() === p.name.toLowerCase());
                if (choices.length < 2) return null;
                return <TextField key={n} select label={`Budget rate for ${p.name}`} disabled={tuitionLocked} size="small" fullWidth sx={{ mt: 1.5 }}
                  value={p.tuitionOption || ""} onChange={e => set(`enrollment.programs.${n}.tuitionOption`, e.target.value)}>
                  <MenuItem value="">Choose a schedule</MenuItem>
                  {choices.map((t, k) => <MenuItem key={k} value={t.option}>{t.option} · {money(t.annual)}</MenuItem>)}
                </TextField>;
              })}
            </Panel>
            <Panel title="Flexible tuition and aid" intro="The share of students at each level, and how much less the two lower levels pay than full tuition. Students on subsidies or vouchers pay no tuition here: list their funding under Public funding.">
              <Box sx={{ display: "flex", gap: 1.5, flexWrap: "wrap" }}>
                <Num label="Full" suffix="%" value={inputs.tuition.mix.full} disabled={tuitionLocked} onChange={(x) => set("tuition.mix.full", x)} />
                <Num label="Moderate" suffix="%" value={inputs.tuition.mix.moderate} disabled={tuitionLocked} onChange={(x) => set("tuition.mix.moderate", x)} />
                <Num label="Reduced" suffix="%" value={inputs.tuition.mix.reduced} disabled={tuitionLocked} onChange={(x) => set("tuition.mix.reduced", x)} />
                <Num label="Vouchers" suffix="%" value={inputs.tuition.mix.voucher ?? 0} disabled={tuitionLocked} onChange={(x) => set("tuition.mix.voucher", x)} />
                <Num label="Moderate pays less by" suffix="%" width={170} value={inputs.tuition.moderateDiscount} disabled={tuitionLocked} onChange={(x) => set("tuition.moderateDiscount", x)} />
                <Num label="Reduced pays less by" suffix="%" width={170} value={inputs.tuition.reducedDiscount} disabled={tuitionLocked} onChange={(x) => set("tuition.reducedDiscount", x)} />
              </Box>
            </Panel>
            <Panel title="Other program fees" intro="Before care, after care, summer: the yearly price per child and how many children.">
              <Rows disabled={tuitionLocked} rows={inputs.tuition.fees} onChange={(r) => set("tuition.fees", r)} addLabel="Add a fee" blank={{ name: "", perStudent: 0, students: 0 }}
                columns={[{ key: "name", label: "Fee", type: "text" }, { key: "perStudent", label: "A year, per child", type: "money", width: 160 }, { key: "students", label: "Children", type: "number", width: 100 }]} />
            </Panel>
            <Panel title="Public funding" intro="Child care subsidies, public pre-K, or a charter's per-pupil funding: per student, and how many students.">
              <Rows disabled={locked} rows={inputs.publicFunding} onChange={(r) => set("publicFunding", r)} addLabel="Add funding" blank={{ name: "", perStudent: 0, students: 0 }}
                columns={[{ key: "name", label: "Source", type: "text" }, { key: "perStudent", label: "Per student", type: "money", width: 140 }, { key: "students", label: "Students", type: "number", width: 100 }]} />
            </Panel>
          </Stack>
        ) : null}

        {part === "schedule" ? (
          <Panel title="Daily schedule" intro="The parts of your day, and the share of enrolled children there in each (before and after care are usually a share). Staffing is checked against each part.">
            <Rows disabled={locked} rows={inputs.schedule.blocks} onChange={(r) => set("schedule.blocks", r)} addLabel="Add a part of the day"
              blank={{ name: "", start: "08:00", end: "09:00", attendance: 100 }}
              columns={[{ key: "name", label: "Part of the day", type: "text" }, { key: "start", label: "From", type: "time" }, { key: "end", label: "To", type: "time" }, { key: "attendance", label: "Children there", type: "percent", width: 140 }]} />
            <Box sx={{ mt: 1.5 }}><Typography variant="bodySmall" lightened>Open {c.coverage.hoursOpen} hours a day.</Typography></Box>
          </Panel>
        ) : null}

        {part === "staffing" ? <Link href={`/school/${schoolId}/staff`}><Typography variant="bodySmall">Open staff records</Typography></Link> : null}
        {part === "staffing" ? <Staffing inputs={inputs} c={c} needs={v.staffingNeeds} locked={locked} set={set} programNames={programNames} versionId={v.id} schoolKey={v.schoolKey} saving={saving} /> : null}

        {part === "fundraising" ? <Fundraising inputs={inputs} c={c} locked={locked} set={set} schoolId={schoolId} v={v} /> : null}

        {part === "budget" ? <Budget inputs={inputs} c={c} locked={locked} set={set} /> : null}

        {part === "outlook" || part === "approval" ? <Outlook v={v} act={act} pending={pending} /> : null}
        {part === "approval" ? <Approval v={v} schoolId={schoolId} act={act} pending={pending} /> : null}

        {c.warnings.length ? (
          <Alert severity="warning"><Stack spacing={0.5}>{c.warnings.map((w) => <span key={w}>{w}</span>)}</Stack></Alert>
        ) : null}
      </Stack>
    </PlanFrame>
  );
}

function Staffing({ inputs, c, needs, locked, set, programNames, versionId, schoolKey, saving }) {
  const [card, setCard] = useState(null);
  const [states, setStates] = useState([]);
  const [rules, setRules] = useState(null);
  const [people, setPeople] = useState(null);
  const [check, setCheck] = useState(null);
  useEffect(() => { stateCardsApi.meta().then((m) => setStates(m.states || [])).catch(() => {}); }, []);
  useEffect(() => {
    if (!inputs.state) { setCard(null); setRules(null); return; }
    stateCardsApi.card("licensing", inputs.state).then(setCard).catch(() => setCard({ found: false }));
    planApi.staffingRules(inputs.state).then(setRules).catch(() => setRules(null));
  }, [inputs.state]);
  useEffect(() => { planApi.schoolPeople(schoolKey).then(setPeople).catch(() => setPeople(null)); }, [schoolKey]);
  // The check reads the saved plan, so it runs again each time a change is saved.
  useEffect(() => {
    if (saving && saving !== "Saved") return;
    planApi.staffCheck(versionId).then(setCheck).catch(() => setCheck(null));
  }, [versionId, saving]);
  const stateRatios = (rules?.ratios || []).filter((r) => AGE_GROUPS[r.key]);
  const useStateNumbers = () => set("ratios", [
    ...inputs.ratios.filter((r) => !stateRatios.some((s) => s.key === r.ageGroup)),
    ...stateRatios.map((r) => ({ ageGroup: r.key, childrenPerAdult: r.childrenPerAdult, maxGroup: r.maxGroup || 0 })),
  ]);
  const personOptions = [["", "Not named yet"], ...((people?.people || []).map((p) => [p.personId, p.name]))];
  for (const p of inputs.staffing.positions) if (p.personId && !personOptions.some(([id]) => id === p.personId)) personOptions.push([p.personId, p.personName || "Someone no longer listed"]);
  const groups = Array.from(new Set(inputs.enrollment.programs.map((p) => p.ageGroup)));
  const ratios = groups.map((g) => inputs.ratios.find((r) => r.ageGroup === g) || { ageGroup: g, childrenPerAdult: 0, maxGroup: 0 });
  const setRatio = (g, k, val) => set("ratios", [...ratios.filter((r) => r.ageGroup !== g), { ...ratios.find((r) => r.ageGroup === g), [k]: val }]);
  const facts = card?.facts?.filter((f) => RATIO_FACTS.includes(f.label)) || [];
  const blocks = c.coverage.blocks;

  return (
    <Stack spacing={2}>
      <Panel title="Licensing ratios" intro="Children per adult and the largest group in one room, for each age group you serve. Take them from your state's licensing rules; the state card is beside them.">
        <Box sx={{ display: "grid", gridTemplateColumns: { xs: "1fr", md: "minmax(0,1fr) minmax(0,1fr)" }, gap: 3 }}>
          <Stack spacing={1.5}>
            <TextField select size="small" label="State" value={inputs.state || ""} disabled={locked} sx={{ width: 220 }} onChange={(e) => set("state", e.target.value)}>
              {states.map((s) => <MenuItem key={s.code} value={s.code}>{s.name}</MenuItem>)}
            </TextField>
            {ratios.map((r) => (
              <Box key={r.ageGroup} sx={{ display: "flex", gap: 1.5, alignItems: "center", flexWrap: "wrap" }}>
                <Box sx={{ width: 170 }}><Typography variant="bodyRegular" bold>{AGE_GROUPS[r.ageGroup]}</Typography></Box>
                <Num label="Children per adult" width={150} value={r.childrenPerAdult} disabled={locked} onChange={(x) => setRatio(r.ageGroup, "childrenPerAdult", x)} />
                <Num label="Largest group" width={130} value={r.maxGroup} disabled={locked} onChange={(x) => setRatio(r.ageGroup, "maxGroup", x)} />
              </Box>
            ))}
            <Typography variant="bodySmall" lightened>Leave "Largest group" at 0 if your state has no limit.</Typography>
            {stateRatios.length ? (
              <Box sx={{ bgcolor: "#F2F7F5", borderRadius: 2, p: 1.5 }}>
                <Typography variant="bodySmall" bold>{rules.entry?.title || inputs.state}: the numbers Wildflower has</Typography>
                {stateRatios.map((r) => {
                  const g = rules.ageGroups.find((x) => x.key === r.key);
                  return <Typography key={r.key} variant="bodySmall">{g?.name || AGE_GROUPS[r.key]}{g ? ` (${g.fromMonths} to ${g.toMonths} months)` : ""}: {r.childrenPerAdult} children per adult{r.maxGroup ? `, groups of up to ${r.maxGroup}` : ", no group limit"}</Typography>;
                })}
                {rules.entry && rules.entry.researchStatus !== "verified" ? <Typography variant="bodySmall" lightened>Suggested and not yet checked by Wildflower staff. Check them against the state's rules before you rely on them.</Typography> : null}
                {locked ? null : <Box sx={{ mt: 1 }}><Button small variant="light" onClick={useStateNumbers}><Typography variant="bodySmall" bold>Use these numbers</Typography></Button></Box>}
              </Box>
            ) : null}
          </Stack>
          <Box sx={{ bgcolor: "#F7FAF9", borderRadius: 2, p: 2 }}>
            {!inputs.state ? <Typography variant="bodySmall" lightened>Pick your state to see its rules here.</Typography>
              : !card ? <Skeleton height={80} />
              : !facts.length ? <Typography variant="bodySmall" lightened>Wildflower doesn't have this state's licensing card yet. Check the state's rules and ask support@ if you're unsure.</Typography>
              : (
                <Stack spacing={1.5}>
                  <Typography variant="bodySmall" bold>{card.stateName}: what the rules say</Typography>
                  {facts.map((f) => (
                    <Box key={f.label}>
                      <Typography variant="bodySmall" bold>{f.label}</Typography>
                      <Typography variant="bodySmall">{f.value}</Typography>
                      {f.note ? <Typography variant="bodySmall" lightened>Wildflower know-how: {f.note}</Typography> : null}
                    </Box>
                  ))}
                  <Link href={`/library/state/${card.state}`}><Typography variant="bodySmall">The whole {card.stateName} licensing card</Typography></Link>
                </Stack>
              )}
          </Box>
        </Box>
      </Panel>

      <Panel title="Staff" intro="Who works in which room, and their usual hours. Leave the room blank for someone who floats wherever they're needed. Salary is for one full-time person. Name the person in a job, and the licensing role they fill, to check their qualifications below.">
        <Rows disabled={locked} rows={inputs.staffing.positions} onChange={(r) => set("staffing.positions", r)} addLabel="Add a position"
          blank={{ role: "", count: 1, fte: 1, salary: 0, room: programNames[0]?.[0] || "", start: "08:00", end: "16:00", licensedRole: "", personId: "", personName: "" }}
          columns={[{ key: "role", label: "Role", type: "text", width: 200 },
            { key: "licensedRole", label: "Licensing role", type: "select", options: [["", "None"], ...Object.entries(LICENSED_ROLES)], width: 170 },
            { key: "personId", label: "Person", type: "select", options: personOptions, width: 200,
              pick: (id) => ({ personId: id, personName: personOptions.find(([x]) => x === id)?.[1] || "", ...(id ? { count: 1 } : {}) }) },
            { key: "count", label: "How many", type: "number", width: 95 },
            { key: "room", label: "Room", type: "select", options: [["", "Floats"], ...programNames], width: 170 },
            { key: "start", label: "From", type: "time" }, { key: "end", label: "To", type: "time" },
            { key: "fte", label: "Full-time share", type: "number", width: 130 }, { key: "salary", label: "Salary", type: "money", width: 130 }]} />
        <Box sx={{ mt: 2, display: "flex", gap: 1.5, flexWrap: "wrap" }}>
          <Num label="Payroll taxes" suffix="% of salaries" width={200} value={inputs.staffing.payrollTaxPct} disabled={locked} onChange={(x) => set("staffing.payrollTaxPct", x)} />
          <Num label="Benefits per full-time person" prefix="$" width={230} value={inputs.staffing.benefitsPerFte} disabled={locked} onChange={(x) => set("staffing.benefitsPerFte", x)} />
        </Box>
      </Panel>

      <Panel title="Is the whole day covered?" intro="For each part of the day: the children there, the adults the ratio needs, and the adults whose hours cover it. Floating staff fill gaps.">
        <Stack spacing={0.5} sx={{ mb: 1.5 }}>{(needs || []).map((n) => <Typography key={n} variant="bodySmall">{n}</Typography>)}</Stack>
        <Box sx={{ overflowX: "auto" }}>
          <Table size="small">
            <TableHead>
              <TableRow>
                <TableCell>Part of the day</TableCell><TableCell>Program</TableCell><TableCell align="right">Children</TableCell>
                <TableCell align="right">Rooms</TableCell><TableCell align="right">Adults needed</TableCell><TableCell align="right">Adults there</TableCell><TableCell>Result</TableCell>
              </TableRow>
            </TableHead>
            <TableBody>
              {c.coverage.rows.map((r, i) => {
                const b = blocks.find((x) => x.block === r.block && x.start === r.start);
                const first = i === 0 || c.coverage.rows[i - 1].block !== r.block || c.coverage.rows[i - 1].start !== r.start;
                return (
                  <TableRow key={`${r.block}-${r.start}-${r.program}`}>
                    <TableCell>{first ? `${r.block}, ${r.start} to ${r.end}` : ""}</TableCell>
                    <TableCell>{r.program}</TableCell>
                    <TableCell align="right">{r.children}</TableCell>
                    <TableCell align="right">{r.rooms}</TableCell>
                    <TableCell align="right">{r.need ?? "?"}</TableCell>
                    <TableCell align="right">{r.have}</TableCell>
                    <TableCell>
                      {r.ok === null ? <Chip size="small" label="Enter the ratio" />
                        : r.ok ? <Chip size="small" color="success" variant="outlined" label="OK" />
                        : !r.groupOk ? <Chip size="small" color="warning" label="Group too big" />
                        : b?.ok ? <Chip size="small" color="success" variant="outlined" label="OK with floaters" />
                        : <Chip size="small" color="warning" label={`Short ${r.need - r.have}`} />}
                    </TableCell>
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
        </Box>
        <Box sx={{ mt: 1.5 }}>
          <Typography variant="bodySmall" lightened>
            This checks adults against children for each part of the day as you've described it. Breaks, nap-time rules and mixed-age rooms
            are in your state's rules: check them too.
          </Typography>
        </Box>
      </Panel>

      <Qualifications check={check} people={people} rules={rules} state={inputs.state} />
    </Stack>
  );
}

function Budget({ inputs, c, locked, set }) {
  return (
    <Stack spacing={2}>
      <Box sx={{ display: "grid", gridTemplateColumns: { xs: "1fr", md: "repeat(2, minmax(0,1fr))" }, gap: 2 }}>
        <Panel title="Income" action={<Typography variant="bodySmall" bold>{money(c.totalIncome)}</Typography>}>
          {c.income.map((l) => <Line key={l.name} l={l} />)}
          <Box sx={{ mt: 1 }}><Typography variant="bodySmall" lightened>{money(c.perStudent.income)} per student</Typography></Box>
        </Panel>
        <Panel title="Expenses" action={<Typography variant="bodySmall" bold>{money(c.totalExpenses)}</Typography>}>
          {c.expenses.map((l) => <Line key={l.name} l={l} />)}
          <Box sx={{ mt: 1 }}><Typography variant="bodySmall" lightened>{money(c.perStudent.expenses)} per student · staff {c.personnelShare}% · facility {c.facilityShare}%</Typography></Box>
        </Panel>
      </Box>
      <Panel title="Facility" intro="Rent, utilities and other facility costs.">
        <Box sx={{ display: "flex", gap: 1.5, flexWrap: "wrap" }}>
          <Num label="Rent a month" prefix="$" width={150} value={inputs.facilities.rentMonthly} disabled={locked} onChange={(x) => set("facilities.rentMonthly", x)} />
          <Num label="Months of rent" width={130} value={inputs.facilities.rentMonths} disabled={locked} onChange={(x) => set("facilities.rentMonths", x)} />
          <Num label="Utilities a month" prefix="$" width={160} value={inputs.facilities.utilitiesMonthly} disabled={locked} onChange={(x) => set("facilities.utilitiesMonthly", x)} />
          <Num label="Other facility costs a year" prefix="$" width={210} value={inputs.facilities.otherAnnual} disabled={locked} onChange={(x) => set("facilities.otherAnnual", x)} />
          <Num label="Square feet" width={130} value={inputs.facilities.squareFeet} disabled={locked} onChange={(x) => set("facilities.squareFeet", x)} />
        </Box>
      </Panel>
      <Panel title="Other income" intro="Anything else, for the year. Gifts and grants go in the Fundraising part.">
        <Rows disabled={locked} rows={inputs.otherIncome} onChange={(r) => set("otherIncome", r)} addLabel="Add income" blank={{ name: "", amount: 0 }}
          columns={[{ key: "name", label: "Line", type: "text", width: 280 }, { key: "amount", label: "A year", type: "money", width: 150 }]} />
      </Panel>
      <Panel title="Other expenses" intro="Everything that isn't staff or the facility, for the year.">
        <Rows disabled={locked} rows={inputs.otherExpenses} onChange={(r) => set("otherExpenses", r)} addLabel="Add an expense" blank={{ name: "", amount: 0, group: "education" }}
          columns={[{ key: "name", label: "Line", type: "text", width: 280 }, { key: "group", label: "Group", type: "select", options: Object.entries(EXPENSE_GROUPS), width: 240 }, { key: "amount", label: "A year", type: "money", width: 150 }]} />
      </Panel>
    </Stack>
  );
}

/** Who the school will ask, and through which campaigns: a short list (most schools get 10 to 20 gifts a year). */
function Fundraising({ inputs, c, locked, set, schoolId, v }) {
  const f = c.fundraising;
  const campaignOptions = [["", "None"], ...inputs.fundraising.campaigns.map((x) => [x.name, x.name])];
  return (
    <Stack spacing={2}>
      <Panel title="What fundraising should bring" action={<Typography variant="bodySmall" bold>{money(f.total)}</Typography>}
        intro="Each ask counts at its amount times how likely it is; an awarded grant counts in full. These go into the budget.">
        <Box sx={{ display: "flex", gap: 4, flexWrap: "wrap" }}>
          <Fact label="From people" value={money(f.people + f.otherGifts)} />
          <Fact label="From institutions" value={money(f.institutions)} />
          <Fact label="Costs" value={money(f.cost)} />
          <Fact label="Net" value={money(f.net)} />
          {f.restricted ? <Fact label="Restricted to a purpose" value={money(f.restricted)} /> : null}
        </Box>
        <Box sx={{ mt: 1.5 }}>
          <Link href={`/school/${schoolId}/fundraising?year=${v.fiscalYear}&version=${v.id}`}><Typography variant="bodySmall" bold highlight>Gifts received so far, against this plan</Typography></Link>
        </Box>
      </Panel>
      <Panel title="Campaigns" intro="Your appeals, events and giving days. 'Gifts from others' is what a campaign should bring from people you haven't listed by name below.">
        <Rows disabled={locked} rows={inputs.fundraising.campaigns} onChange={(r) => set("fundraising.campaigns", r)} addLabel="Add a campaign"
          blank={{ name: "", kind: "appeal", month: "", goal: 0, otherGifts: 0, cost: 0 }}
          columns={[{ key: "name", label: "Campaign", type: "text", width: 220 }, { key: "kind", label: "Kind", type: "select", options: Object.entries(CAMPAIGN_KINDS), width: 140 },
            { key: "month", label: "Month", type: "month", width: 160 }, { key: "goal", label: "Goal", type: "money", width: 130 },
            { key: "otherGifts", label: "Gifts from others", type: "money", width: 150 }, { key: "cost", label: "Cost", type: "money", width: 120 }]} />
        {f.campaigns.length ? (
          <Box sx={{ mt: 1.5 }}>
            {f.campaigns.map((x) => <Typography key={x.name} variant="bodySmall">{x.name}: expected {money(x.expected)}{x.goal ? ` of a ${money(x.goal)} goal` : ""}</Typography>)}
          </Box>
        ) : null}
      </Panel>
      <Panel title="People" intro="Families, board members and friends you'll ask, with how likely you think they are to give.">
        <Rows disabled={locked} rows={inputs.fundraising.people} onChange={(r) => set("fundraising.people", r)} addLabel="Add a person"
          blank={{ name: "", ask: 0, likelihood: 50, campaign: "", month: "", note: "" }}
          columns={[{ key: "name", label: "Name", type: "text", width: 220 }, { key: "ask", label: "Ask", type: "money", width: 120 },
            { key: "likelihood", label: "How likely", type: "percent", width: 120 }, { key: "campaign", label: "Campaign", type: "select", options: campaignOptions, width: 180 },
            { key: "month", label: "Month", type: "month", width: 160 }]} />
      </Panel>
      <Panel title="Institutions" intro="Foundations, businesses and government grants: what you'll ask for, where it stands, and when it's due.">
        <Rows disabled={locked} rows={inputs.fundraising.institutions} onChange={(r) => set("fundraising.institutions", r)} addLabel="Add a funder"
          blank={{ name: "", kind: "foundation", ask: 0, likelihood: 50, status: "prospect", deadline: "", campaign: "", restricted: "no", note: "" }}
          columns={[{ key: "name", label: "Funder", type: "text", width: 220 }, { key: "kind", label: "Kind", type: "select", options: Object.entries(FUNDER_KINDS), width: 140 },
            { key: "ask", label: "Ask", type: "money", width: 120 }, { key: "status", label: "Where it stands", type: "select", options: Object.entries(FUNDER_STATUS), width: 160 },
            { key: "likelihood", label: "How likely", type: "percent", width: 120 }, { key: "deadline", label: "Due", type: "date", width: 160 },
            { key: "restricted", label: "Restricted", type: "select", options: [["no", "No"], ["yes", "Yes"]], width: 120 }]} />
      </Panel>
    </Stack>
  );
}

const Fact = ({ label, value }) => (
  <Box>
    <Typography variant="bodySmall" lightened>{label}</Typography>
    <Typography variant="bodyRegular" bold>{value}</Typography>
  </Box>
);

const Line = ({ l }) => (
  <Box sx={{ display: "flex", gap: 2, py: 0.75, borderTop: "1px solid #F0F0F0" }}>
    <Box sx={{ flex: 1 }}>
      <Typography variant="bodyRegular">{l.name}</Typography>
      {l.note ? <Typography variant="bodySmall" lightened>{l.note}</Typography> : null}
    </Box>
    <Typography variant="bodyRegular" bold>{money(l.amount)}</Typography>
  </Box>
);

const dollars = (n) => n == null ? "—" : n.toLocaleString("en-US", { style: "currency", currency: "USD" });

function Outlook({ v, act, pending }) {
  const o = v.outlook;
  const vision = o?.assumptions.vision;
  const refresh = () => {
    if (o && !window.confirm("Replace this draft’s five-year assumptions with the latest saved copy? Your annual lines will stay in place.")) return;
    act(() => planApi.update(v.id, { revision: v.revision, attachOutlook: true }), () => "Five-year assumptions attached. Review the result before proposing it.");
  };
  return <Panel title="Five-year outlook" intro={o ? `Based on the plan saved ${new Date(o.sourceUpdatedAt).toLocaleString()}. Annual edits apply to the highlighted year. Opening costs appear once in the outlook.` : "This version has no saved five-year outlook."}>
    <Stack spacing={1.5}>
      {o ? <>
        {vision ? <Typography variant="bodySmall">Annual growth · tuition {vision.tuitionGrowth}% · pay {vision.wageGrowth}% · rent {vision.rentGrowth}%</Typography> : null}
        {o.calendar.source === "default" ? <Alert severity="info">The legal entity’s fiscal calendar is unavailable. Verify the year starts below before confirming.</Alert> : null}
        <Box sx={{ overflowX: "auto" }}>
          <Table size="small" aria-label="Five-year plan">
            <TableHead><TableRow>{["Year starts", "Children", "Income", "Expenses", "Net", "Cash change"].map(h => <TableCell key={h}>{h}</TableCell>)}</TableRow></TableHead>
            <TableBody>{o.years.map(y => <TableRow key={y.startsOn} selected={y.fiscalYear === v.fiscalYear}>
              <TableCell component="th" scope="row" sx={{ whiteSpace: "nowrap" }}>{y.startsOn}</TableCell>
              <TableCell>{y.students}</TableCell>
              {[y.totalIncome, y.totalExpenses, y.net, y.cashChange].map((a, i) => <TableCell key={i}>{dollars(a)}</TableCell>)}
            </TableRow>)}</TableBody>
          </Table>
        </Box>
        {o.months ? <details>
          <summary>Monthly cash for {v.fiscalLabel}</summary>
          <Typography variant="bodySmall">Unconfirmed gifts stay out of cash. {o.tentativeLoan ? "This projection includes a tentative loan. Check the balance without it." : ""}</Typography>
          <Box sx={{ overflowX: "auto" }}>
            <Table size="small" aria-label="Monthly cash">
              <TableHead><TableRow>{["Month","Opening","Receipts","Payments","Closing", ...(o.tentativeLoan ? ["Without loan"] : [])].map(h => <TableCell key={h}>{h}</TableCell>)}</TableRow></TableHead>
              <TableBody>{o.months.map(m => <TableRow key={m.label}><TableCell component="th" scope="row">{m.label}</TableCell>
                {[m.opening, m.receipts, m.payments, m.closing, ...(o.tentativeLoan ? [m.withoutLoan] : [])].map((a, i) => <TableCell key={i}>{dollars(a)}</TableCell>)}
              </TableRow>)}</TableBody>
            </Table>
          </Box>
        </details> : null}
        <details>
          <summary>Saved assumptions</summary>
          {vision?.rooms.map(r => <Typography key={r.id} variant="bodySmall">{r.name} · {r.seats} places · {r.weeks} weeks · {dollars(r.tuition)} base tuition</Typography>)}
          <Typography variant="bodySmall">Opening costs {dollars(o.years[0].startup)} · Deposit {dollars(o.years[0].deposit)}</Typography>
          {o.years.map(y => <Typography key={y.startsOn} variant="bodySmall">{y.label} · {y.seats} places · {dollars(y.personnel)} personnel · {dollars(y.facility)} premises</Typography>)}
        </details>
      </> : null}
      {v.editable && !v.tuitionLocked ? <Box><Button small variant="light" disabled={pending} onClick={refresh}><Typography variant="bodySmall" bold>{o ? "Refresh assumptions from the saved plan" : "Attach the saved five-year plan"}</Typography></Button></Box> : null}
    </Stack>
  </Panel>;
}

function Approval({ v, schoolId, act, pending }) {
  const [on, setOn] = useState("");
  const [note, setNote] = useState("");
  const [meeting, setMeeting] = useState("");
  const draft = v.editable && !v.reviewIssue;
  const reviewed = { scope: "plan", revision: v.revision, confirm: true };
  const send = () => {
    if (window.confirm(`Freeze revision ${v.revision} of “${v.name}” and create one resolution for this school’s board?`)) {
      act(() => planApi.send(v.id, { ...reviewed, meetingId: meeting || undefined }), () => "The board can review one resolution for this plan.");
    }
  };
  const decide = (decision) => {
    if (window.confirm(`Record that the board ${decision === "approved" ? "ratified" : "did not ratify"} the complete plan on ${on}? This locks the version.`)) {
      act(() => planApi.decision(v.id, { ...reviewed, decision, approvedOn: on, note }), () => "Decision recorded.");
    }
  };
  const waiting = v.status === "proposed" || v.tuitionStatus === "proposed";
  return (
    <Panel title="Board review" intro="One vote covers the annual detail, tuition schedule, assumptions and five dated years. New changes to the working plan leave this proposal intact.">
      <Stack spacing={1.5}>
        {v.wholePlan ? <Typography variant="bodyRegular" bold>{STATUS[v.status].label} {v.decidedOn ? `· vote ${v.decidedOn}` : ""}{v.effectiveFrom ? ` · effective ${v.effectiveFrom}` : ""}</Typography>
          : <Typography variant="bodyRegular">Budget · {STATUS[v.status].label} {v.approvedOn} · Tuition · {STATUS[v.tuitionStatus].label} {v.tuitionApprovedOn}</Typography>}
        {v.approvalNote ? <Typography variant="bodySmall" lightened>{v.approvalNote}</Typography> : null}
        {v.factsToFieldGuide?.map((item, n) => <Alert key={n} severity={item.state === "written" && !item.skipped.length ? "success" : "warning"}>
          Field Guide · {item.state === "written" ? item.skipped.length ? `${item.skipped.length} fields need review` : "Synced" : item.state === "waiting" ? "Pending" : "Needs review"} {item.message}
        </Alert>)}
        {v.reviewIssue ? <Alert severity="warning">{v.reviewIssue}</Alert> : null}
        {draft && v.boardId ? <>
          <TextField label="Board meeting" size="small" select value={meeting} onChange={e => setMeeting(e.target.value)}>
            <MenuItem value="">Choose a meeting later</MenuItem>
            {v.meetings?.map(m => <MenuItem key={m.id} value={m.id}>{m.date} · {m.title}</MenuItem>)}
          </TextField>
          <Box><Button small disabled={pending} onClick={send}><Typography variant="bodySmall" bold light>Propose the complete plan</Typography></Button></Box>
        </> : null}
        {waiting && v.canChange ? <Box><Button small variant="light" disabled={pending} onClick={() => act(() => planApi.withdraw(v.id), () => "The proposal is a draft again.")}><Typography variant="bodySmall" bold>Withdraw proposal</Typography></Button></Box> : null}
        {v.boardId ? [...new Set([v.resolutionId, v.tuitionResolutionId].filter(Boolean))].map(rid =>
          <Link key={rid} href={`/board/${v.boardId}?tab=resolutions&resolution=${rid}`}><Typography variant="bodySmall">Open {rid === v.resolutionId ? v.wholePlan ? "plan" : "budget" : "tuition"} resolution</Typography></Link>) : null}
        {draft ? <details>
          <summary>Record a vote held outside MyWildflower</summary>
          <Stack spacing={1.5} sx={{ pt: 2 }}>
            <Typography variant="bodySmall">Use only after the board has reviewed this exact version and voted.</Typography>
            <TextField size="small" type="date" label="Date of the vote" InputLabelProps={{ shrink: true }} value={on} onChange={e => setOn(e.target.value)} />
            <TextField size="small" label="Meeting and vote" value={note} onChange={e => setNote(e.target.value)} />
            <Box sx={{ display: "flex", gap: 1, flexWrap: "wrap" }}>
              <Button small disabled={!on || pending} onClick={() => decide("approved")}><Typography variant="bodySmall" bold light>Record ratification</Typography></Button>
              <Button small disabled={!on || pending} variant="light" onClick={() => decide("not_approved")}><Typography variant="bodySmall" bold>Record a vote against</Typography></Button>
            </Box>
          </Stack>
        </details> : null}
        {v.editable && !v.tuitionLocked ? <Box>
          <Button small disabled={pending} variant="text" onClick={async () => { if (window.confirm("Delete this draft?")) { const r = await act(() => planApi.remove(v.id)); if (r) window.location.href = `/school/${schoolId}/plan`; } }}>
            <Typography variant="bodySmall">Delete this draft</Typography>
          </Button>
        </Box> : null}
      </Stack>
    </Panel>
  );
}

export async function getServerSideProps({ locale }) {
  return { props: { ...(await serverSideTranslations(locale, ["common"])) } };
}

/** Each named person checked against the state's rules for their licensing role, with certificates that run out soon. */
function Qualifications({ check, people, rules, state }) {
  const fmt = (d) => new Date(`${d}T12:00:00`).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });
  let body;
  if (!check) body = <Skeleton height={60} />;
  else if (!check.connected) body = <Typography variant="bodySmall" lightened>MyWildflower isn't connected to Field Guide yet, so qualifications can't be checked here.</Typography>;
  else if (!state) body = <Typography variant="bodySmall" lightened>Pick your state above.</Typography>;
  else if (people && !people.linked) body = <Typography variant="bodySmall" lightened>Your school's board isn't linked to Field Guide yet, so MyWildflower doesn't know who works here. Set up your board, or ask support@.</Typography>;
  else if (!check.people.length) body = <Typography variant="bodySmall" lightened>Name a person and their licensing role in a position above to check them.</Typography>;
  else body = (
    <Stack spacing={1.5}>
      {!check.rulesFound ? <Alert severity="info">Wildflower doesn't have {state}'s staffing qualifications yet. Check the state's rules yourself.</Alert> : null}
      {check.people.map((p, i) => (
        <Box key={`${p.personId}-${p.licensedRole}-${i}`} sx={{ borderBottom: "1px solid #EEE", pb: 1 }}>
          <Box sx={{ display: "flex", gap: 1, alignItems: "center", flexWrap: "wrap" }}>
            <Typography variant="bodyRegular" bold>{p.name || "Someone"}</Typography>
            <Typography variant="bodySmall" lightened>as {LICENSED_ROLES[p.licensedRole] || p.licensedRole}</Typography>
            {p.qualified === true ? <Chip size="small" color="success" variant="outlined" label="Meets the rules" />
              : p.qualified === false ? <Chip size="small" color="warning" label="Not yet qualified" /> : <Chip size="small" label="Not checked" />}
            {p.qualified !== null && !p.hasFirstAidCpr ? <Chip size="small" color="warning" variant="outlined" label="No first aid or CPR on record" /> : null}
            {p.expiring.map((x) => <Chip key={x.title + x.expiresOn} size="small" color={x.expired ? "error" : "warning"} variant="outlined" label={`${x.title} ${x.expired ? "expired" : "expires"} ${fmt(x.expiresOn)}`} />)}
          </Box>
          {p.met ? <Typography variant="bodySmall">Qualifies by: {p.met}</Typography> : null}
          {p.closest ? <Typography variant="bodySmall">Closest way to qualify: {p.closest}. Still needs {p.missing.join("; ")}.</Typography> : null}
          {p.note ? <Typography variant="bodySmall" lightened>{p.note}</Typography> : null}
        </Box>
      ))}
      <Typography variant="bodySmall" lightened>
        Qualifications come from Field Guide: what each person has reported, and what Wildflower staff have checked. People add theirs
        under <Link href="/qualifications">Your qualifications</Link>.
        {rules?.entry?.sourceUrl ? <> The rules are from <Link href={rules.entry.sourceUrl} target="_blank" rel="noopener">the state's rules</Link>.</> : null}
      </Typography>
    </Stack>
  );
  return <Panel title="Are your people qualified?" intro="Each named person against your state's minimum qualifications for their licensing role, and any first aid, CPR or other certificate that has run out or runs out within 60 days.">{body}</Panel>;
}

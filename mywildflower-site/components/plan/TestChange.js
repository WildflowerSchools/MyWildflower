// "Test a change" on one version of an annual plan (outside review, item A; Matt, Dec 17 2026). A teacher fills in a
// sentence ("We may have 16 children", "We may open 1 month late") and reads what it would do: in sentences first, then
// the plan beside the change, then month-end cash when a starting amount is given. Nothing is saved until "Save as a
// draft", which makes a new draft of the same year and leaves this version as it is. The arithmetic is the server's
// (server/platform/plan/scenario.ts), the same the plan itself uses.
import { useEffect, useMemo, useRef, useState } from "react";
import { Alert, Box, Dialog, DialogActions, DialogContent, DialogTitle, MenuItem, Table, TableBody, TableCell, TableHead, TableRow, TextField } from "@mui/material";
import { Typography, Button, Link } from "@ui";
import { planApi, fiscalLabel, money } from "@lib/plan";

const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
const blankToNull = (s) => (String(s ?? "").trim() === "" ? null : Number(String(s).replace(/[$,\s]/g, "")));
const share = (n) => (n === null || n === undefined ? "Can't say yet" : `${n}%`);
const signed = (n) => (n === 0 ? "No change" : `${n > 0 ? "+" : "-"}${money(Math.abs(n))}`);
const result = (n) => (n >= 0 ? `${money(n)} ahead` : `${money(-n)} short`);

/** A short number box that sits inside a sentence. */
function Fill({ label, value, onChange, width = 90, prefix, placeholder }) {
  return (
    <TextField size="small" value={value} placeholder={placeholder} onChange={(e) => onChange(e.target.value)} sx={{ width, mx: 0.75, verticalAlign: "middle" }}
      inputProps={{ "aria-label": label, inputMode: "decimal" }}
      InputProps={{ startAdornment: prefix ? <Box component="span" sx={{ mr: 0.5, color: "#666666" }}>{prefix}</Box> : undefined }} />
  );
}
const Line = ({ children }) => <Box sx={{ display: "flex", alignItems: "center", flexWrap: "wrap", rowGap: 0.5, minHeight: 44 }}><Typography variant="bodyRegular" component="div">{children}</Typography></Box>;

export default function TestChange({ version, schoolId, open, onClose }) {
  const programs = version.inputs.enrollment.programs;
  const start = useMemo(() => ({
    students: Object.fromEntries(programs.map((p) => [p.name, String(p.students)])),
    openLate: "0", leavingChildren: "0", leavingAfter: "1",
    rent: String(version.inputs.facilities.rentMonthly), utilities: String(version.inputs.facilities.utilitiesMonthly),
    cash: "", firstMonth: 9, teachingMonths: "10",
  }), [version.id]); // eslint-disable-line react-hooks/exhaustive-deps
  const [f, setF] = useState(start);
  const [p, setP] = useState(null);
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(null);
  const [stale, setStale] = useState(false);
  const asked = useRef(0);
  const set = (k) => (value) => { setSaved(null); setF((x) => ({ ...x, [k]: value })); };

  // A different version, or the panel opened again: start from the plan as it is.
  useEffect(() => { setF(start); setP(null); setError(null); setSaved(null); setStale(false); asked.current += 1; }, [start, open]);

  const body = useMemo(() => ({
    change: {
      students: programs.map((q) => ({ program: q.name, students: blankToNull(f.students[q.name]) ?? q.students })),
      openLateMonths: blankToNull(f.openLate) ?? 0,
      leaving: (blankToNull(f.leavingChildren) ?? 0) ? { children: blankToNull(f.leavingChildren), afterMonth: blankToNull(f.leavingAfter) ?? 0 } : null,
      rentMonthly: blankToNull(f.rent), utilitiesMonthly: blankToNull(f.utilities),
    },
    basis: { startingCash: blankToNull(f.cash), firstMonth: f.firstMonth, teachingMonths: blankToNull(f.teachingMonths) ?? 10 },
  }), [f, programs]);

  // Ask the server a moment after the last keystroke; an answer to an older question is dropped.
  useEffect(() => {
    if (!open) return undefined;
    const mine = ++asked.current;
    setBusy(true);
    const t = setTimeout(() => {
      planApi.testChange(version.id, body)
        .then((r) => { if (asked.current === mine) { setP(r); setError(null); } })
        .catch((e) => { if (asked.current === mine) setError(e.message); })
        .finally(() => { if (asked.current === mine) setBusy(false); });
    }, 350);
    return () => clearTimeout(t);
  }, [body, open, version.id]);

  const canSave = p && !p.nothingChanged && !error && !busy && !saving && !saved;
  const save = async () => {
    if (!canSave) return;
    setSaving(true); setStale(false);
    try {
      const d = await planApi.saveTestChange(version.id, { ...body, digest: p.digest });
      setSaved(d);
    } catch (e) {
      if (/changed since you tested/.test(e.message)) {
        // The plan moved under the test: show today's numbers and let the person decide again.
        setStale(true);
        try { setP(await planApi.testChange(version.id, body)); } catch (again) { setError(again.message); }
      } else setError(e.message);
    } finally { setSaving(false); }
  };

  const rows = p ? [
    ["Children", p.before.students, p.after.students, p.after.students - p.before.students === 0 ? "No change" : `${p.after.students - p.before.students > 0 ? "+" : ""}${p.after.students - p.before.students}`],
    ["This year's income", money(p.before.income), money(p.after.income), signed(p.after.income - p.before.income)],
    ["This year's expenses", money(p.before.expenses), money(p.after.expenses), signed(p.after.expenses - p.before.expenses)],
    ["How the year ends", result(p.before.net), result(p.after.net), signed(p.after.net - p.before.net)],
    ["The space, for a year", money(p.before.spaceCost), money(p.after.spaceCost), signed(p.after.spaceCost - p.before.spaceCost)],
    ["The space as a share of a full year's income", share(p.before.spaceShare), share(p.after.spaceShare), "Guideline: 16%"],
  ] : [];

  return (
    <Dialog open={open} onClose={onClose} maxWidth="md" fullWidth aria-labelledby="test-change-title">
      <DialogTitle id="test-change-title">
        <Typography variant="h4" bold component="span">Test a change</Typography>
        <Box><Typography variant="bodySmall" lightened>{version.name} · {fiscalLabel(version.fiscalYear)}. Nothing here changes this plan.</Typography></Box>
      </DialogTitle>
      <DialogContent dividers>
        <Box sx={{ display: "grid", gap: 2 }}>
          <Box>
            <Typography variant="bodyLarge" bold>What might change?</Typography>
            <Typography variant="bodySmall" lightened>Change one line or several. Leave the rest as they are in the plan.</Typography>
            <Box sx={{ mt: 1 }}>
              {programs.map((q) => (
                <Line key={q.name}>We may have<Fill label={`Children in ${q.name}`} value={f.students[q.name] ?? ""} onChange={(v) => set("students")({ ...f.students, [q.name]: v })} />children in {q.name}. <Typography variant="bodySmall" lightened component="span">&nbsp;The plan has {q.students}{q.seats ? `, with ${q.seats} seats` : ""}.</Typography></Line>
              ))}
              <Line>We may open<Fill label="Months late" value={f.openLate} onChange={set("openLate")} width={70} />months late.</Line>
              <Line><Fill label="Children who may stop paying" value={f.leavingChildren} onChange={set("leavingChildren")} width={70} />children may stop paying after month<Fill label="The last month of the school year they pay for" value={f.leavingAfter} onChange={set("leavingAfter")} width={70} />of the school year.</Line>
              <Line>The rent may be<Fill label="Monthly rent" value={f.rent} onChange={set("rent")} width={130} prefix="$" />a month, with utilities of<Fill label="Monthly utilities" value={f.utilities} onChange={set("utilities")} width={110} prefix="$" />a month.</Line>
              <Line>At the start of the school year we expect to have<Fill label="Cash at the start of the school year" value={f.cash} onChange={set("cash")} width={140} prefix="$" placeholder="optional" />on hand.</Line>
              <Line>
                Teaching starts in
                <TextField select size="small" value={f.firstMonth} onChange={(e) => set("firstMonth")(Number(e.target.value))} sx={{ width: 150, mx: 0.75 }} inputProps={{ "aria-label": "The month teaching starts" }}>
                  {MONTHS.map((m, i) => <MenuItem key={m} value={i + 1}>{m}</MenuItem>)}
                </TextField>
                and families pay for<Fill label="Months families pay for" value={f.teachingMonths} onChange={set("teachingMonths")} width={70} />months.
              </Line>
            </Box>
          </Box>

          {error ? <Alert severity="error">{error}</Alert> : null}
          {stale ? <Alert severity="warning">This plan changed while you were testing. These are today's numbers. Save again if they still look right.</Alert> : null}

          <Box aria-live="polite" aria-busy={busy}>
            {!p ? <Typography variant="bodySmall" lightened>Working it out…</Typography> : p.nothingChanged ? (
              <Typography variant="bodyRegular">Nothing is changed yet, so these are the plan's own numbers.</Typography>
            ) : (
              <Box sx={{ bgcolor: "#F2FAF8", border: "1px solid #BFE3DC", borderRadius: 2, p: 2, display: "grid", gap: 0.75 }}>
                <Typography variant="bodyLarge" bold>What it would mean</Typography>
                {p.sentences.map((s) => <Typography key={s} variant="bodyRegular" component="p" sx={{ m: 0 }}>{s}</Typography>)}
              </Box>
            )}
          </Box>

          {p ? (
            <>
              <Box sx={{ overflowX: "auto" }}>
                <Table size="small" aria-label="The plan beside the change">
                  <TableHead><TableRow><TableCell /><TableCell align="right">The plan</TableCell><TableCell align="right">With the change</TableCell><TableCell align="right">Difference</TableCell></TableRow></TableHead>
                  <TableBody>
                    {rows.map(([label, a, b, d]) => (
                      <TableRow key={label}><TableCell component="th" scope="row">{label}</TableCell><TableCell align="right">{a}</TableCell><TableCell align="right" sx={{ fontWeight: 700 }}>{b}</TableCell><TableCell align="right">{d}</TableCell></TableRow>
                    ))}
                  </TableBody>
                </Table>
              </Box>

              {p.months ? (
                <Box>
                  <Typography variant="bodyLarge" bold>Cash at each month's end</Typography>
                  <Typography variant="bodySmall" lightened>An estimate from the plan's yearly totals. It does not show whether a payroll in the middle of a month is covered.</Typography>
                  <Box sx={{ overflowX: "auto", mt: 1 }}>
                    <Table size="small" aria-label="Cash at each month's end">
                      <TableHead><TableRow><TableCell>Month</TableCell><TableCell align="right">The plan</TableCell><TableCell align="right">With the change</TableCell></TableRow></TableHead>
                      <TableBody>
                        {p.months.map((m) => (
                          <TableRow key={m.label}>
                            <TableCell component="th" scope="row">{m.label}</TableCell>
                            <TableCell align="right">{money(m.before)}{m.before < 0 ? " (short)" : ""}</TableCell>
                            <TableCell align="right" sx={{ fontWeight: 700, color: m.after < 0 ? "#B3261E" : undefined }}>{money(m.after)}{m.after < 0 ? " (short)" : ""}</TableCell>
                          </TableRow>
                        ))}
                      </TableBody>
                    </Table>
                  </Box>
                </Box>
              ) : null}

              <Box>
                <Typography variant="bodyLarge" bold>Before you rely on this</Typography>
                <Box component="ul" sx={{ m: 0, mt: 0.5, pl: 2.5 }}>
                  {p.cautions.map((c) => <li key={c}><Typography variant="bodySmall">{c}</Typography></li>)}
                </Box>
              </Box>
              <Box component="details">
                <Box component="summary" sx={{ cursor: "pointer" }}><Typography variant="bodySmall" bold component="span">What counts in this estimate?</Typography></Box>
                <Box component="ul" sx={{ m: 0, mt: 0.5, pl: 2.5 }}>
                  {p.counts.map((c) => <li key={c}><Typography variant="bodySmall">{c}</Typography></li>)}
                </Box>
              </Box>
            </>
          ) : null}

          {saved ? (
            <Alert severity="success">
              Saved as the draft "{saved.name}". This plan is unchanged.{" "}
              <Link href={`/school/${schoolId}/plan/${saved.id}`}>Open the draft</Link>{" or "}
              <Link href={`/school/${schoolId}/plan/compare?ids=${version.id},${saved.id}`}>see the two side by side</Link>.
            </Alert>
          ) : null}
        </Box>
      </DialogContent>
      <DialogActions sx={{ px: 3, py: 2, gap: 1 }}>
        <Button small variant="text" onClick={onClose}><Typography variant="bodySmall">{saved ? "Close" : "Discard"}</Typography></Button>
        <Button small disabled={!canSave} onClick={save}><Typography variant="bodySmall" bold light>{saving ? "Saving…" : "Save as a draft"}</Typography></Button>
      </DialogActions>
    </Dialog>
  );
}

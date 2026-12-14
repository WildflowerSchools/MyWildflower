// Finance, Tuition, Family tuition: what each family pays, set against the school's adopted tuition plan (Matt, Dec 13 2026).
// For each child: the plan's rate (program and schedule) and the flexible tuition level, or a set amount. Totals
// show what the families will pay, the aid that adds up to, and the share at each level next to the plan's.
import { useCallback, useEffect, useMemo, useState } from "react";
import { Alert, Box, Chip, MenuItem, Skeleton, TextField, ToggleButton, ToggleButtonGroup } from "@mui/material";
import { Card, Stack, Typography, Link } from "@ui";
import { enrollmentApi } from "@lib/enrollment";
import { schoolYears } from "@lib/enrollmentOutlook";
import { LEVELS, amountFor, familiesFrom, money, payingChildren, rateFor, rateKey, tuitionPlanFor } from "@lib/families";

// "Primary class: 3 to 6 years · Full day, 5 days" reads as "Primary class · Full day, 5 days" in the list.
const shortRate = (r) => `${r.program.split(":")[0]} · ${r.option}`;

const Stat = ({ label, value, note }) => (
  <Box sx={{ flex: "1 1 160px", border: "1px solid #E5E5E5", borderRadius: 2, p: 2, bgcolor: "white" }}>
    <Typography variant="bodySmall" lightened>{label}</Typography>
    <Typography variant="h3" bold>{value}</Typography>
    {note ? <Typography variant="bodyMini" lightened>{note}</Typography> : null}
  </Box>
);

export default function TuitionTab({ schoolId, kids, adopted }) {
  const yrs = schoolYears();
  const [which, setWhich] = useState("next");
  const year = which === "now" ? yrs.now : yrs.next;
  const startYear = Number(year.slice(0, 4));
  const plan = tuitionPlanFor(adopted, startYear);
  const [set, setSet] = useState(null); // childId -> saved row
  const [error, setError] = useState(null);
  const [amounts, setAmounts] = useState({}); // typed set amounts, before saving

  const load = useCallback(async () => {
    setSet(null);
    try {
      const r = await enrollmentApi.tuition(schoolId, year);
      setSet(Object.fromEntries(r.tuition.map((t) => [t.childId, t])));
    } catch (e) { setError(e.message); setSet({}); }
  }, [schoolId, year]);
  useEffect(() => { load(); }, [load]);

  const children = payingChildren(kids, which);
  const families = familiesFrom(children).filter((f) => f.children.length);

  const rowFor = (c) => {
    const t = set?.[c.id];
    const rate = rateFor(plan, c, t?.rate);
    const level = t?.level ?? "full";
    const amount = t ? (level === "custom" ? t.annual : amountFor(plan, rate, level)) : amountFor(plan, rate, "full");
    return { t, rate, level, amount, full: rate?.annual ?? null };
  };

  const totals = useMemo(() => {
    let paid = 0, full = 0, priced = 0; const byLevel = { full: 0, moderate: 0, reduced: 0, custom: 0 };
    for (const c of children) {
      const r = rowFor(c);
      if (r.t) priced++;
      const w = which === "next" ? c.expected ?? 1 : 1;
      paid += (r.amount ?? 0) * w; full += (r.full ?? r.amount ?? 0) * w;
      byLevel[r.level] += w;
    }
    return { paid, full, aid: Math.max(0, full - paid), priced, byLevel };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [children, set, plan]);

  const save = async (c, patch) => {
    const r = rowFor(c);
    const next = { schoolYear: year, rate: r.rate ? rateKey(r.rate) : null, level: r.level, annual: r.level === "custom" ? r.t?.annual : null, note: r.t?.note ?? null, ...patch };
    if (next.level !== "custom") next.annual = amountFor(plan, rateFor(plan, c, next.rate), next.level);
    if (next.level === "custom" && next.annual == null) next.annual = r.amount ?? 0;
    try {
      const row = await enrollmentApi.saveTuition(c.id, next);
      setSet((s) => ({ ...s, [c.id]: row }));
    } catch (e) { setError(e.message); }
  };

  const cell = { px: 1.25, py: 1, borderBottom: "1px solid #F0F0F0", fontSize: 14, textAlign: "left", verticalAlign: "middle" };
  const mixTotal = Object.values(totals.byLevel).reduce((a, b) => a + b, 0) || 1;
  const pct = (n) => `${Math.round((n / mixTotal) * 100)}%`;

  return (
    <Stack spacing={3}>
      <Stack direction="row" spacing={2} alignItems="center" flexWrap="wrap">
        <ToggleButtonGroup size="small" exclusive value={which} onChange={(_, v) => v && setWhich(v)}>
          <ToggleButton value="now">This year ({yrs.now})</ToggleButton>
          <ToggleButton value="next">Next year ({yrs.next})</ToggleButton>
        </ToggleButtonGroup>
        <Typography variant="bodySmall" lightened>
          {which === "next" ? "Children likely to come back, plus new families enrolled or accepted for next year." : "Children enrolled this year."}
        </Typography>
      </Stack>
      {error ? <Alert severity="error" onClose={() => setError(null)}>{error}</Alert> : null}
      {!plan ? (
        <Alert severity="warning">
          There's no adopted tuition plan yet, so there are no rates to start from. Set rates and flexible tuition levels in
          the <Link href={`/school/${schoolId}/plan`}>annual plan</Link> and have the board adopt it; you can still give a family a set amount.
        </Alert>
      ) : !plan.exact ? (
        <Alert severity="info">There's no adopted tuition plan for {year} yet, so these use the {plan.from} rates.</Alert>
      ) : null}

      <Box sx={{ display: "flex", gap: 2, flexWrap: "wrap" }}>
        <Stat label={`Tuition from families, ${year}`} value={money(totals.paid)} note={which === "next" ? "Returners weighted by how likely they are" : undefined} />
        <Stat label="At full rates" value={money(totals.full)} />
        <Stat label="Flexible tuition and aid" value={money(totals.aid)} note={totals.full ? `${Math.round((totals.aid / totals.full) * 100)}% of full tuition` : undefined} />
        <Stat label="Tuition set" value={`${totals.priced} of ${children.length}`} note="The rest show the plan's full rate" />
      </Box>

      {plan ? (
        <Card>
          <Stack spacing={1}>
            <Typography variant="h4" bold>Levels against the plan</Typography>
            <Box component="table" sx={{ borderCollapse: "collapse", maxWidth: 560 }}>
              <thead><tr>
                <Box component="th" sx={cell}>Level</Box>
                <Box component="th" sx={{ ...cell, textAlign: "right" }}>Discount</Box>
                <Box component="th" sx={{ ...cell, textAlign: "right" }}>Plan</Box>
                <Box component="th" sx={{ ...cell, textAlign: "right" }}>Families now</Box>
              </tr></thead>
              <tbody>
                {[["full", "Full", 0, plan.mix?.full], ["moderate", "Moderately reduced", plan.moderateDiscount, plan.mix?.moderate], ["reduced", "Significantly reduced", plan.reducedDiscount, plan.mix?.reduced]].map(([k, l, d, m]) => (
                  <tr key={k}>
                    <Box component="td" sx={cell}>{l}</Box>
                    <Box component="td" sx={{ ...cell, textAlign: "right" }}>{d ? `${d}% off` : "–"}</Box>
                    <Box component="td" sx={{ ...cell, textAlign: "right" }}>{m ?? 0}%</Box>
                    <Box component="td" sx={{ ...cell, textAlign: "right", fontWeight: 700 }}>{pct(totals.byLevel[k])}</Box>
                  </tr>
                ))}
                {totals.byLevel.custom ? (
                  <tr><Box component="td" sx={cell}>Set amount</Box><Box component="td" sx={cell} /><Box component="td" sx={cell} /><Box component="td" sx={{ ...cell, textAlign: "right", fontWeight: 700 }}>{pct(totals.byLevel.custom)}</Box></tr>
                ) : null}
              </tbody>
            </Box>
            <Typography variant="bodyMini" lightened>Rates and levels come from the {plan.from} tuition plan. Change them in the <Link href={`/school/${schoolId}/plan`}>annual plan</Link>.</Typography>
          </Stack>
        </Card>
      ) : null}

      <Card>
        <Stack spacing={1.5}>
          <Typography variant="h4" bold>Each family</Typography>
          {!set ? <Skeleton height={160} /> : !families.length ? (
            <Typography variant="bodySmall" lightened>No children pay tuition for {year} yet.</Typography>
          ) : (
            <Box sx={{ overflowX: "auto" }}>
              <Box component="table" sx={{ borderCollapse: "collapse", width: "100%", minWidth: 860 }}>
                <thead><tr>
                  <Box component="th" sx={cell}>Family</Box>
                  <Box component="th" sx={cell}>Child</Box>
                  <Box component="th" sx={cell}>Rate</Box>
                  <Box component="th" sx={cell}>Level</Box>
                  <Box component="th" sx={{ ...cell, textAlign: "right" }}>Per year</Box>
                </tr></thead>
                <tbody>
                  {families.map((f) => {
                    const familyTotal = f.children.reduce((n, c) => n + (rowFor(c).amount ?? 0), 0);
                    return f.children.map((c, i) => {
                      const r = rowFor(c);
                      return (
                        <tr key={c.id}>
                          {i === 0 ? (
                            <Box component="td" rowSpan={f.children.length} sx={{ ...cell, verticalAlign: "top", minWidth: 140 }}>
                              <Link href={`/school/${schoolId}/families/${f.id}?tab=tuition`}><Typography variant="bodySmall" bold highlight>{f.name}</Typography></Link>
                              {f.children.length > 1 ? <Typography variant="bodyMini" lightened>{money(familyTotal)} for {f.children.length} children</Typography> : null}
                            </Box>
                          ) : null}
                          <Box component="td" sx={{ ...cell, whiteSpace: "nowrap" }}>
                            {c.childName}
                            {!r.t ? <Chip size="small" label="Not set" sx={{ ml: 1 }} /> : null}
                            {which === "next" && c.pct != null && c.pct < 100 ? <Typography variant="bodyMini" lightened>{c.pct}% likely back</Typography> : null}
                          </Box>
                          <Box component="td" sx={cell}>
                            <TextField select size="small" value={r.rate ? rateKey(r.rate) : ""} disabled={!plan} sx={{ width: 250, "& .MuiSelect-select": { fontSize: 14 } }}
                              onChange={(e) => save(c, { rate: e.target.value })} SelectProps={{ displayEmpty: true }}>
                              <MenuItem value="" disabled>Choose a rate</MenuItem>
                              {(plan?.rates || []).map((x) => <MenuItem key={rateKey(x)} value={rateKey(x)}>{shortRate(x)} · {money(x.annual)}</MenuItem>)}
                            </TextField>
                          </Box>
                          <Box component="td" sx={cell}>
                            <TextField select size="small" value={r.level} sx={{ width: 200, "& .MuiSelect-select": { fontSize: 14 } }} onChange={(e) => save(c, { level: e.target.value })}>
                              {LEVELS.map((l) => <MenuItem key={l.key} value={l.key}>{l.label}</MenuItem>)}
                            </TextField>
                          </Box>
                          <Box component="td" sx={{ ...cell, textAlign: "right", fontWeight: 700, whiteSpace: "nowrap", minWidth: 110 }}>
                            {r.level === "custom" ? (
                              <TextField size="small" type="number" sx={{ width: 120 }} inputProps={{ min: 0, step: 50, "aria-label": `Yearly tuition for ${c.childName}` }}
                                value={amounts[c.id] ?? r.t?.annual ?? ""}
                                onChange={(e) => setAmounts((a) => ({ ...a, [c.id]: e.target.value }))}
                                onBlur={() => amounts[c.id] !== undefined && save(c, { level: "custom", annual: amounts[c.id] === "" ? 0 : Number(amounts[c.id]) })} />
                            ) : money(r.amount)}
                          </Box>
                        </tr>
                      );
                    });
                  })}
                </tbody>
              </Box>
            </Box>
          )}
        </Stack>
      </Card>
    </Stack>
  );
}

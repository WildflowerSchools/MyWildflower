// Families, Students tab (Matt, Dec 14 2026): every current student, grouped by their year in the class (years 1 to 3
// of a primary class, 1 to 6 of a two-plane elementary), with infants and toddlers listed by age and the month they
// move on, since they enroll month by month. Re-enrollment is a filter: every year but the last, each with how likely
// the family is to come back. Totals: expected back next fall and the open spots that leaves.
import { useState } from "react";
import { Box, Chip, MenuItem, TextField, ToggleButton, ToggleButtonGroup } from "@mui/material";
import { Card, Stack, Typography, Link } from "@ui";
import { LIKELIHOODS, one } from "@lib/enrollmentOutlook";

const Stat = ({ label, value, note, tone }) => (
  <Box sx={{ flex: "1 1 160px", border: "1px solid #E5E5E5", borderRadius: 2, p: 2, bgcolor: "white" }}>
    <Typography variant="bodySmall" lightened>{label}</Typography>
    <Typography variant="h3" bold style={tone ? { color: tone } : undefined}>{value}</Typography>
    {note ? <Typography variant="bodyMini" lightened>{note}</Typography> : null}
  </Box>
);
const month = (d) => (d ? d.toLocaleDateString("en-US", { month: "short", year: "numeric" }) : "–");
const ageLabel = (r) => (r.kind === "monthly" ? (r.months == null ? "–" : `${r.months} months`) : r.ageNow == null ? "–" : `${r.ageNow}`);

export default function StudentsTab({ schoolId, re, seats, onPct, familyOf }) {
  const [show, setShow] = useState("all");
  const open = seats ? seats.seats - re.expected : null;
  const rows = re.rows.filter((r) => show === "all" || (show === "re" ? !r.agingOut : r.agingOut));

  // Groups: each class year in order, then infants and toddlers by age, then anyone whose year isn't known.
  const groups = [];
  const byYear = new Map();
  for (const r of rows) {
    const k = r.kind === "monthly" ? "monthly" : r.year == null ? "unknown" : `y${r.year}`;
    if (!byYear.has(k)) byYear.set(k, []);
    byYear.get(k).push(r);
  }
  const yearKeys = [...byYear.keys()].filter((k) => k.startsWith("y")).sort((a, b) => Number(a.slice(1)) - Number(b.slice(1)));
  for (const k of yearKeys) {
    const list = byYear.get(k);
    const y = Number(k.slice(1)), of = list[0].years;
    groups.push({ key: k, title: `Year ${y}${y === of ? " (final year)" : ""}`, list: list.sort((a, b) => a.childName.localeCompare(b.childName)) });
  }
  if (byYear.has("monthly")) groups.push({ key: "monthly", title: "Infants and toddlers, youngest first", note: "They enroll month by month and move on when they reach the top age of their program.", list: byYear.get("monthly").sort((a, b) => (a.months ?? 0) - (b.months ?? 0)) });
  if (byYear.has("unknown")) groups.push({ key: "unknown", title: "Year not known", note: "Add a birthday, and a program with an age range like \"3 to 6 years\".", list: byYear.get("unknown") });

  const cell = { px: 1.5, py: 1, borderBottom: "1px solid #F0F0F0", fontSize: 14, textAlign: "left" };
  return (
    <Stack spacing={3}>
      <Box sx={{ display: "flex", gap: 2, flexWrap: "wrap" }}>
        <Stat label={`Students now (${re.years.now})`} value={re.current} />
        <Stat label="Final year or moving on" value={re.agingOut} note="Not counted as coming back" />
        <Stat label={`Expected back in ${re.years.next}`} value={one(re.expected)} note={re.notSet ? `${re.notSet} not rated yet, counted as 100%` : "Weighted by how likely each family is"} />
        <Stat label="Open spots next fall" value={open === null ? "–" : one(open)} tone={open !== null && open < 0 ? "#C2410C" : "#007E77"}
          note={seats ? `${seats.seats} seats in the ${seats.from} plan` : <>Set seats in the <Link href={`/school/${schoolId}/plan`}>annual plan</Link></>} />
      </Box>

      <Stack direction="row" spacing={2} alignItems="center" flexWrap="wrap" useFlexGap>
        <ToggleButtonGroup size="small" exclusive value={show} onChange={(_, v) => v && setShow(v)}>
          <ToggleButton value="all">All students ({re.current})</ToggleButton>
          <ToggleButton value="re">Re-enrolling ({re.current - re.agingOut})</ToggleButton>
          <ToggleButton value="final">Final year ({re.agingOut})</ToggleButton>
        </ToggleButtonGroup>
        {show === "re" ? <Typography variant="bodySmall" lightened>Everyone but the final year. Rate how likely each family is to come back.</Typography> : null}
      </Stack>

      {!groups.length ? <Typography variant="bodySmall" lightened>No students here.</Typography> : groups.map((g) => (
        <Card key={g.key}>
          <Stack spacing={1}>
            <Stack direction="row" spacing={1.5} alignItems="baseline">
              <Typography variant="h4" bold>{g.title}</Typography>
              <Typography variant="bodySmall" lightened>{g.list.length} {g.list.length === 1 ? "student" : "students"}{g.key !== "monthly" && !g.title.includes("final") ? ` · ${one(g.list.reduce((n, r) => n + r.expected, 0))} expected back` : ""}</Typography>
            </Stack>
            {g.note ? <Typography variant="bodySmall" lightened>{g.note}</Typography> : null}
            <Box sx={{ overflowX: "auto" }}>
              <Box component="table" sx={{ borderCollapse: "collapse", width: "100%", minWidth: 640 }}>
                <thead><tr>
                  {["Student", "Family", g.key === "monthly" ? "Age" : "Age now", g.key === "monthly" ? "Moves on" : "Program", "Likely to re-enroll"].map((h) => <Box component="th" key={h} sx={cell}>{h}</Box>)}
                </tr></thead>
                <tbody>
                  {g.list.map((r) => {
                    const fam = familyOf?.(r.id);
                    return (
                      <tr key={r.id}>
                        <Box component="td" sx={cell}><Link href={`/school/${schoolId}/enrollment/${r.id}`}>{r.childName}</Link></Box>
                        <Box component="td" sx={cell}>{fam ? <Link href={`/school/${schoolId}/families/${fam.id}`}>{fam.name}</Link> : r.guardianName || "–"}</Box>
                        <Box component="td" sx={cell}>{ageLabel(r)}</Box>
                        <Box component="td" sx={{ ...cell, color: "#6B6B6B" }}>{g.key === "monthly" ? month(r.moveOn) : (r.program || "–").split(":")[0]}</Box>
                        <Box component="td" sx={cell}>
                          {r.agingOut ? <Chip size="small" label={r.kind === "monthly" ? `Moves on ${month(r.moveOn)}` : "Final year"} /> : (
                            <TextField select size="small" value={r.pct ?? ""} onChange={(e) => onPct(r.id, e.target.value === "" ? null : Number(e.target.value))}
                              SelectProps={{ displayEmpty: true }} sx={{ minWidth: 130 }} inputProps={{ "aria-label": `How likely ${r.childName} is to re-enroll` }}>
                              <MenuItem value=""><span style={{ color: "#8A8A8A" }}>Not rated</span></MenuItem>
                              {LIKELIHOODS.map((p) => <MenuItem key={p} value={p}>{p}%</MenuItem>)}
                            </TextField>
                          )}
                        </Box>
                      </tr>
                    );
                  })}
                </tbody>
              </Box>
            </Box>
          </Stack>
        </Card>
      ))}
    </Stack>
  );
}

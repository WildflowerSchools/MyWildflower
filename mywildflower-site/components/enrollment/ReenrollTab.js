// Enrollment, first tab: every current child, who ages out of the school, and for the rest how likely they are to
// re-enroll (0 to 100%). The expected number back, by age next fall, and the open spots that leaves.
import { Box, Chip, MenuItem, TextField } from "@mui/material";
import { Card, Stack, Typography, Link } from "@ui";
import { LIKELIHOODS, one } from "@lib/enrollmentOutlook";

const Stat = ({ label, value, note, tone }) => (
  <Box sx={{ flex: "1 1 160px", border: "1px solid #E5E5E5", borderRadius: 2, p: 2, bgcolor: "white" }}>
    <Typography variant="bodySmall" lightened>{label}</Typography>
    <Typography variant="h3" bold style={tone ? { color: tone } : undefined}>{value}</Typography>
    {note ? <Typography variant="bodyMini" lightened>{note}</Typography> : null}
  </Box>
);

export default function ReenrollTab({ schoolId, re, seats, onPct }) {
  const open = seats ? seats.seats - re.expected : null;
  const cell = { px: 1.5, py: 1, borderBottom: "1px solid #F0F0F0", fontSize: 14, textAlign: "left" };
  return (
    <Stack spacing={3}>
      <Box sx={{ display: "flex", gap: 2, flexWrap: "wrap" }}>
        <Stat label={`Enrolled now (${re.years.now})`} value={re.current} />
        <Stat label="Aging out" value={re.agingOut} note="Too old for their program next fall" />
        <Stat label={`Expected back in ${re.years.next}`} value={one(re.expected)} note={re.notSet ? `${re.notSet} not set yet, counted as 100%` : "Weighted by how likely each family is"} />
        <Stat label="Open spots" value={open === null ? "–" : one(open)} tone={open !== null && open < 0 ? "#C2410C" : "#007E77"}
          note={seats ? `${seats.seats} seats in the ${seats.from} plan` : <>Set seats in the <Link href={`/school/${schoolId}/plan`}>annual plan</Link></>} />
      </Box>

      <Card>
        <Stack spacing={1.5}>
          <Typography variant="h4" bold>Expected back, by age next fall</Typography>
          {re.cohorts.length ? (
            <Box component="table" sx={{ borderCollapse: "collapse", width: "100%", maxWidth: 560 }}>
              <thead><tr>
                <Box component="th" sx={cell}>Age on September 1</Box>
                <Box component="th" sx={{ ...cell, textAlign: "right" }}>Children</Box>
                <Box component="th" sx={{ ...cell, textAlign: "right" }}>Expected back</Box>
              </tr></thead>
              <tbody>
                {re.cohorts.map((g) => (
                  <tr key={g.label}>
                    <Box component="td" sx={cell}>{g.label}</Box>
                    <Box component="td" sx={{ ...cell, textAlign: "right" }}>{g.children}</Box>
                    <Box component="td" sx={{ ...cell, textAlign: "right", fontWeight: 700 }}>{one(g.expected)}</Box>
                  </tr>
                ))}
                {re.agingOut ? (
                  <tr>
                    <Box component="td" sx={{ ...cell, color: "#6B6B6B" }}>Aging out</Box>
                    <Box component="td" sx={{ ...cell, textAlign: "right", color: "#6B6B6B" }}>{re.agingOut}</Box>
                    <Box component="td" sx={{ ...cell, textAlign: "right", color: "#6B6B6B" }}>0</Box>
                  </tr>
                ) : null}
              </tbody>
            </Box>
          ) : <Typography variant="bodySmall" lightened>No children are enrolled for {re.years.now} yet.</Typography>}
        </Stack>
      </Card>

      <Card>
        <Stack spacing={1.5}>
          <Typography variant="h4" bold>Every current child</Typography>
          <Typography variant="bodySmall" lightened>Set how likely each family is to come back. Children who are too old for their program next fall are marked as aging out.</Typography>
          <Box sx={{ overflowX: "auto" }}>
            <Box component="table" sx={{ borderCollapse: "collapse", width: "100%", minWidth: 620 }}>
              <thead><tr>
                {["Child", "Program", "Age now", "Next fall", "Likely to re-enroll"].map((h) => <Box component="th" key={h} sx={cell}>{h}</Box>)}
              </tr></thead>
              <tbody>
                {re.rows.map((r) => (
                  <tr key={r.id}>
                    <Box component="td" sx={cell}><Link href={`/school/${schoolId}/enrollment/${r.id}`}>{r.childName}</Link></Box>
                    <Box component="td" sx={{ ...cell, color: "#6B6B6B" }}>{r.program || "–"}</Box>
                    <Box component="td" sx={cell}>{r.ageNow ?? "–"}</Box>
                    <Box component="td" sx={cell}>{r.ageNext ?? "–"}</Box>
                    <Box component="td" sx={cell}>
                      {r.agingOut ? <Chip size="small" label="Aging out" /> : (
                        <TextField select size="small" value={r.pct ?? ""} onChange={(e) => onPct(r.id, e.target.value === "" ? null : Number(e.target.value))}
                          SelectProps={{ displayEmpty: true }} sx={{ minWidth: 130 }}>
                          <MenuItem value=""><span style={{ color: "#8A8A8A" }}>Not set</span></MenuItem>
                          {LIKELIHOODS.map((p) => <MenuItem key={p} value={p}>{p}%</MenuItem>)}
                        </TextField>
                      )}
                    </Box>
                  </tr>
                ))}
              </tbody>
            </Box>
          </Box>
          {re.rows.some((r) => r.ageNext === null) ? <Typography variant="bodySmall" lightened>Add a birthday to see whether a child ages out.</Typography> : null}
        </Stack>
      </Card>
    </Stack>
  );
}

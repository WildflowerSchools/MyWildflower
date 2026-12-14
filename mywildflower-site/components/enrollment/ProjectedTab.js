// Finance, Tuition, Next year's class: the projected class. The children expected back (from Families, Students), families
// already enrolled for next year, and the admissions pipeline, each stage weighted by how likely it is to end in
// enrollment. The weights are the school's own and are saved for next time.
import { Box, InputAdornment, TextField } from "@mui/material";
import { Card, Stack, Typography, Link } from "@ui";
import { one } from "@lib/enrollmentOutlook";

const LABEL = { inquiry: "Inquiry", visit: "Visit", applied: "Applied", accepted: "Accepted", waitlist: "Waitlist" };

export default function ProjectedTab({ schoolId, projection, seats, onWeight, saving }) {
  const p = projection;
  const open = seats ? seats.seats - p.total : null;
  const cell = { px: 1.5, py: 1.1, borderBottom: "1px solid #F0F0F0", fontSize: 14, textAlign: "right" };
  const left = { ...cell, textAlign: "left" };
  return (
    <Stack spacing={3}>
      <Card>
        <Stack spacing={2}>
          <Box sx={{ display: "flex", alignItems: "baseline", gap: 2, flexWrap: "wrap" }}>
            <Typography variant="h4" bold>Projected class, {p.re.years.next}</Typography>
            <Box sx={{ ml: "auto" }}><Typography variant="bodySmall" lightened>{saving}</Typography></Box>
          </Box>
          <Box sx={{ overflowX: "auto" }}>
            <Box component="table" sx={{ borderCollapse: "collapse", width: "100%", minWidth: 520 }}>
              <thead><tr>
                <Box component="th" sx={left} />
                <Box component="th" sx={cell}>Children</Box>
                <Box component="th" sx={cell}>Counts as</Box>
                <Box component="th" sx={cell}>Expected</Box>
              </tr></thead>
              <tbody>
                <tr>
                  <Box component="td" sx={left}>Returning children <Typography variant="bodyMini" lightened><Link href={`/school/${schoolId}/families?tab=students`}>from Families, Students</Link></Typography></Box>
                  <Box component="td" sx={cell}>{p.re.current - p.re.agingOut}</Box>
                  <Box component="td" sx={{ ...cell, color: "#6B6B6B" }}>each family&apos;s likelihood</Box>
                  <Box component="td" sx={{ ...cell, fontWeight: 600 }}>{one(p.re.expected)}</Box>
                </tr>
                <tr>
                  <Box component="td" sx={left}>New families already enrolled</Box>
                  <Box component="td" sx={cell}>{p.enrolledNext}</Box>
                  <Box component="td" sx={{ ...cell, color: "#6B6B6B" }}>100%</Box>
                  <Box component="td" sx={{ ...cell, fontWeight: 600 }}>{p.enrolledNext}</Box>
                </tr>
                {p.stages.map((s) => (
                  <tr key={s.key}>
                    <Box component="td" sx={left}>{LABEL[s.key]}</Box>
                    <Box component="td" sx={cell}>{s.count}</Box>
                    <Box component="td" sx={cell}>
                      <TextField size="small" type="number" value={s.weight} inputProps={{ min: 0, max: 100, step: 5, "aria-label": `${LABEL[s.key]} weight` }}
                        onChange={(e) => onWeight(s.key, e.target.value)} sx={{ width: 96 }}
                        InputProps={{ endAdornment: <InputAdornment position="end">%</InputAdornment> }} />
                    </Box>
                    <Box component="td" sx={{ ...cell, fontWeight: 600 }}>{one(s.expected)}</Box>
                  </tr>
                ))}
                <tr>
                  <Box component="td" sx={{ ...left, fontWeight: 700, borderBottom: 0 }}>Projected class</Box>
                  <Box component="td" sx={{ ...cell, borderBottom: 0 }} />
                  <Box component="td" sx={{ ...cell, borderBottom: 0 }} />
                  <Box component="td" sx={{ ...cell, fontWeight: 700, fontSize: 18, borderBottom: 0 }}>{one(p.total)}</Box>
                </tr>
              </tbody>
            </Box>
          </Box>
          <Typography variant="bodyRegular" style={{ color: open === null ? undefined : open < 0 ? "#C2410C" : "#007E77" }}>
            {seats
              ? open >= 0 ? `${one(open)} of ${seats.seats} seats still to fill.` : `${one(-open)} more than the ${seats.seats} seats: the waitlist and weights matter.`
              : <>Set your seats in the <Link href={`/school/${schoolId}/plan`}>annual plan</Link> to see the spots left.</>}
          </Typography>
          <Typography variant="bodySmall" lightened>
            The weights are how many families at each stage usually end up enrolled. Change them to match your school&apos;s experience; they are saved for everyone at the school.
          </Typography>
        </Stack>
      </Card>
    </Stack>
  );
}

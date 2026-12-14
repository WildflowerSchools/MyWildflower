// A family's Academics tab, for a child who is in Transparent Classroom: recent observations, lessons and conference
// reports, read from TC each time the tab opens (MyWildflower doesn't keep them). Only the school's own people see it.
import { useEffect, useState } from "react";
import { Alert, Box, Skeleton } from "@mui/material";
import { Stack, Typography } from "@ui";
import { tcApi } from "@lib/tc";

const day = (d) => (d ? new Date(`${d}T12:00:00`).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" }) : "");
const Row = ({ left, right, children }) => (
  <Box sx={{ py: 1, borderTop: "1px solid #F0F0F0", "&:first-of-type": { borderTop: 0 } }}>
    <Stack direction="row" justifyContent="space-between" spacing={2}>
      <Typography variant="bodyRegular" bold>{left}</Typography>
      {right ? <Typography variant="bodySmall" lightened>{right}</Typography> : null}
    </Stack>
    {children}
  </Box>
);

export default function TcAcademics({ childId }) {
  const [a, setA] = useState(null);
  const [error, setError] = useState(null);
  const [more, setMore] = useState(false);
  useEffect(() => { if (childId) tcApi.academics(childId).then(setA, (e) => setError(e.message)); }, [childId]);
  if (error) return <Alert severity="warning">Transparent Classroom couldn't be read just now: {error}</Alert>;
  if (!a) return <Skeleton height={160} />;
  if (!a.inTc) return <Typography variant="bodySmall" lightened>This child isn't in Transparent Classroom.</Typography>;
  if (!a.connected) return <Typography variant="bodySmall" lightened>Transparent Classroom isn't connected any more. Connect it again in School settings.</Typography>;
  const obs = more ? a.observations : a.observations.slice(0, 5);
  return (
    <Stack spacing={3}>
      <Stack spacing={1}>
        <Typography variant="bodyLarge" bold>Recent observations</Typography>
        {!a.observations.length ? <Typography variant="bodySmall" lightened>None in the last 90 days.</Typography> : obs.map((o, i) => (
          <Row key={i} left={day(o.date)}><Typography variant="bodySmall" sx={{ whiteSpace: "pre-line" }}>{o.text}</Typography></Row>
        ))}
        {a.observations.length > 5 ? (
          <Typography variant="bodySmall" sx={{ cursor: "pointer", textDecoration: "underline" }} onClick={() => setMore(!more)}>
            {more ? "Show fewer" : `Show all ${a.observations.length}`}
          </Typography>
        ) : null}
      </Stack>
      <Stack spacing={1}>
        <Typography variant="bodyLarge" bold>Lessons, last six months</Typography>
        {!a.lessons.length ? <Typography variant="bodySmall" lightened>No lesson records in the last six months.</Typography> : (
          <Box component="table" sx={{ borderCollapse: "collapse", width: "100%", "& td": { py: 0.5, pr: 2, borderTop: "1px solid #F0F0F0", fontSize: 14 } }}>
            <tbody>
              {a.lessons.slice(0, 25).map((l, i) => (
                <tr key={i}><td>{day(l.date)}</td><td>{l.lesson}</td><td style={{ color: "#6B6B6B" }}>{l.level != null ? `Level ${l.level}` : ""}</td></tr>
              ))}
            </tbody>
          </Box>
        )}
      </Stack>
      <Stack spacing={1}>
        <Typography variant="bodyLarge" bold>Conference reports</Typography>
        {!a.conferences.length ? <Typography variant="bodySmall" lightened>None in the last two years.</Typography> : a.conferences.map((c, i) => (
          <Row key={i} left={c.name} right={day(c.date)}>
            {c.sections.map((s, j) => (
              <Box key={j} sx={{ mt: 1 }}>
                {s.title ? <Typography variant="bodySmall" bold>{s.title}</Typography> : null}
                <Typography variant="bodySmall" sx={{ whiteSpace: "pre-line" }}>{s.text}</Typography>
              </Box>
            ))}
          </Row>
        ))}
      </Stack>
      <Typography variant="bodySmall" lightened>From Transparent Classroom, read just now. Lesson levels are your school's levels there.</Typography>
    </Stack>
  );
}

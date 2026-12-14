// The school home's Enrollment card (Matt, Dec 14 2026). Open school: seats this year and next, enrolled now, next
// year's weighted returners and weighted new students, and the admissions pipeline by stage. Startup school: the same
// for its opening year. Each projection and pipeline number shows its change since last week: the card saves today's
// numbers and compares them with the latest saved a week or more ago (sql/033_enrollment_snapshots.sql).
import { useEffect, useState } from "react";
import { Skeleton } from "@mui/material";
import { Card, Stack, Typography, Button, Icon, Link } from "@ui";
import { enrollmentApi } from "@lib/enrollment";
import { planApi } from "@lib/plan";
import { DEFAULT_WEIGHTS, enrollmentSummary, one } from "@lib/enrollmentOutlook";
import { STAGE_LABELS } from "@lib/enrollmentStages";

const shortDay = (iso) => new Date(`${iso}T12:00:00Z`).toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" });

const Change = ({ now, before }) => {
  if (before === undefined || before === null || now === null || now === undefined) return null;
  const d = Math.round((now - before) * 10) / 10;
  if (!d) return <Typography variant="bodyMini" lightened>no change</Typography>;
  return (
    <Typography variant="bodyMini" bold sx={{ color: d > 0 ? "#00796B" : "#C2410C" }}>
      {d > 0 ? "+" : "−"}{one(Math.abs(d))}
    </Typography>
  );
};

const Stat = ({ label, value, note, change }) => (
  <Stack spacing={0.5} sx={{ minWidth: 120, flex: 1 }}>
    <Typography variant="bodySmall" lightened>{label}</Typography>
    <Stack direction="row" spacing={1} alignItems="baseline">
      <Typography variant="h3" bold>{value}</Typography>
      {change}
    </Stack>
    {note ? <Typography variant="bodyMini" lightened>{note}</Typography> : null}
  </Stack>
);

export default function EnrollmentCard({ schoolId, open, openingDate }) {
  const [data, setData] = useState(null);
  const [error, setError] = useState(null);

  useEffect(() => {
    if (!schoolId) return;
    let live = true;
    (async () => {
      try {
        const [board, adopted] = await Promise.all([enrollmentApi.board(schoolId), planApi.adopted(schoolId).catch(() => ({ years: [] }))]);
        const opening = openingDate ? new Date(`${String(openingDate).slice(0, 10)}T12:00:00Z`) : null;
        const openingFall = opening ? (opening.getUTCMonth() >= 6 ? opening.getUTCFullYear() : opening.getUTCFullYear() - 1) : null;
        const sum = enrollmentSummary(board.children || [], { ...DEFAULT_WEIGHTS, ...(board.settings?.stageWeights || {}) }, adopted, { open, openingFall });
        let previous = null;
        try {
          previous = (await enrollmentApi.snapshot(schoolId, { yearLabel: sum.target, numbers: sum.numbers })).previous;
        } catch { /* the change since last week is extra; the card still shows today's numbers */ }
        if (live) setData({ ...sum, previous });
      } catch (e) {
        if (live) setError(e.message);
      }
    })();
    return () => { live = false; };
  }, [schoolId, open, openingDate]);

  const href = `/school/${schoolId}/families`;
  const head = (
    <Stack direction="row" spacing={3} alignItems="center" justifyContent="space-between">
      <Stack direction="row" spacing={3} alignItems="center">
        <Icon type="group" variant="primary" />
        <Typography variant="h4" bold>Enrollment</Typography>
      </Stack>
      <Link href={href}>
        <Button variant="text" small><Typography variant="bodyRegular" bold highlight>Families</Typography></Button>
      </Link>
    </Stack>
  );
  if (error) return <Card sx={{ height: "100%" }}><Stack spacing={3}>{head}<Typography variant="bodySmall" lightened>Enrollment couldn't be loaded: {error}</Typography></Stack></Card>;
  if (!data) return <Card sx={{ height: "100%" }}><Stack spacing={3}>{head}<Skeleton height={220} /></Stack></Card>;

  const n = data.numbers, before = data.previous?.numbers || null;
  const ch = (k) => (before ? <Change now={n[k]} before={before[k]} /> : null);
  const seats = (v) => (v === null ? "—" : v);
  const noPlan = "Not in an adopted plan";
  return (
    <Card sx={{ height: "100%" }} data-cy="school-enrollment-card">
      <Stack spacing={4}>
        {head}
        {data.open ? (
          <Stack direction="row" spacing={3} flexWrap="wrap" useFlexGap>
            <Stat label={`Seats ${data.now}`} value={seats(n.capacityNow)} note={n.capacityNow === null ? noPlan : null} />
            <Stat label={`Enrolled ${data.now}`} value={n.enrolledNow} />
            <Stat label={`Seats ${data.target}`} value={seats(n.capacityNext)} note={n.capacityNext === null ? noPlan : null} />
          </Stack>
        ) : (
          <Stack direction="row" spacing={3} flexWrap="wrap" useFlexGap>
            <Stat label={`Seats in the opening year, ${data.target}`} value={seats(n.capacityNext)} note={n.capacityNext === null ? noPlan : null} />
          </Stack>
        )}
        <Stack spacing={1}>
          <Typography variant="bodySmall" bold>{data.open ? `Projected for ${data.target}` : `Projected for opening, ${data.target}`}</Typography>
          <Stack direction="row" spacing={3} flexWrap="wrap" useFlexGap>
            {data.open ? <Stat label="Returning (weighted)" value={one(n.reenrollExpected)} change={ch("reenrollExpected")}
              note={data.re?.notSet ? `${data.re.notSet} not yet asked, counted as returning` : `${data.re?.agingOut || 0} moving on`} /> : null}
            <Stat label="New students (weighted)" value={one(n.newExpected)} change={ch("newExpected")} note={n.enrolledNext ? `${n.enrolledNext} already enrolled` : null} />
            <Stat label="Total" value={one(n.total)} change={ch("total")}
              note={n.capacityNext ? `${Math.round((n.total / n.capacityNext) * 100)}% of seats` : null} />
          </Stack>
        </Stack>
        <Stack spacing={1}>
          <Typography variant="bodySmall" bold>Admissions pipeline</Typography>
          <Stack direction="row" spacing={2} flexWrap="wrap" useFlexGap>
            {data.stages.map((s) => (
              <Stack key={s.key} spacing={0.25} sx={{ px: 2, py: 1, borderRadius: 1, background: "#F4F7F6", minWidth: 84 }}>
                <Typography variant="bodyMini" lightened>{STAGE_LABELS[s.key]} · {s.weight}%</Typography>
                <Stack direction="row" spacing={1} alignItems="baseline">
                  <Typography variant="bodyLarge" bold>{s.count}</Typography>
                  {ch(s.key)}
                </Stack>
              </Stack>
            ))}
          </Stack>
        </Stack>
        <Typography variant="bodyMini" lightened>
          {data.previous ? `Changes are since ${shortDay(data.previous.takenOn)}.` : "Changes since last week show once this card has a week of history."}
          {" "}Weights for each stage are set in Finance, Tuition, Next year's class.
        </Typography>
      </Stack>
    </Card>
  );
}

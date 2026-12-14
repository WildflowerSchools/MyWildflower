// The open-school home's Staffing card (Matt, Dec 14 2026): everyone on staff now, from the Staff section (Field Guide
// staff and the school's own rows). More will go on it later.
import { useEffect, useState } from "react";
import { Skeleton } from "@mui/material";
import { Card, Stack, Typography, Button, Icon, Link } from "@ui";
import { staffApi } from "@lib/staff";

export default function StaffingCard({ schoolId }) {
  const [staff, setStaff] = useState(null);
  const [error, setError] = useState(null);
  useEffect(() => {
    if (!schoolId) return;
    let live = true;
    staffApi.list(schoolId).then((r) => live && setStaff((r.staff || []).filter((p) => p.status === "current")), (e) => live && setError(e.message));
    return () => { live = false; };
  }, [schoolId]);

  return (
    <Card sx={{ height: "100%" }} data-cy="school-staffing-card">
      <Stack spacing={3}>
        <Stack direction="row" spacing={3} alignItems="center" justifyContent="space-between">
          <Stack direction="row" spacing={3} alignItems="center">
            <Icon type="user" variant="primary" />
            <Typography variant="h4" bold>Staffing</Typography>
          </Stack>
          <Link href={`/school/${schoolId}/staff`}>
            <Button variant="text" small><Typography variant="bodyRegular" bold highlight>Staff</Typography></Button>
          </Link>
        </Stack>
        {error ? (
          <Typography variant="bodySmall" lightened>Staff couldn't be loaded: {error}</Typography>
        ) : !staff ? (
          <Skeleton height={160} />
        ) : !staff.length ? (
          <Typography variant="bodySmall" lightened>No current staff yet. Add them in Staff.</Typography>
        ) : (
          <Stack spacing={0}>
            <Typography variant="bodySmall" lightened>{staff.length} on staff now</Typography>
            {staff.map((p) => (
              <Link key={p.id} href={`/school/${schoolId}/staff/${encodeURIComponent(p.id)}`}>
                <Stack direction="row" justifyContent="space-between" spacing={2} sx={{ py: 1.25, borderBottom: "1px solid #EFEFEF" }}>
                  <Typography variant="bodyRegular" bold>{p.name}</Typography>
                  <Typography variant="bodySmall" lightened sx={{ textAlign: "right" }}>
                    {p.role || "Role not set"}{p.hours ? ` · ${p.hours} hrs/wk` : ""}
                  </Typography>
                </Stack>
              </Link>
            ))}
          </Stack>
        )}
      </Stack>
    </Card>
  );
}

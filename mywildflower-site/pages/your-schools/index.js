import { useRouter } from "next/router";
import useSWR from "swr";
import moment from "moment";
import Skeleton from "@mui/material/Skeleton";

import useAuth from "@lib/utils/useAuth";
import { supportedSchools } from "@api/schools";
import PhaseChip from "../../components/PhaseChip";
import {
  PageContainer,
  Grid,
  Typography,
  Card,
  Stack,
  Button,
  Icon,
} from "@ui";

// The order the groups are shown in (the server names each school's group).
const PHASES = [
  "Visioning",
  "Planning",
  "Startup",
  "Open",
  "Paused",
  "Closing",
  "Other",
];

// Every school the person supports now, by Field Guide's support assignments
// (any status or stage), grouped by where the school is.
const YourSchools = () => {
  useAuth("/login");
  const { data, error } = useSWR(supportedSchools.key, supportedSchools.fetcher);
  const isLoading = !data && !error;
  const schools = data?.schools ?? [];
  const groups = PHASES.map((phase) => ({
    phase,
    schools: schools.filter((s) => s.phase === phase),
  })).filter((g) => g.schools.length);

  return (
    <PageContainer title="Your Schools">
      <Grid container spacing={16}>
        <Grid item xs={12}>
          <Stack spacing={6}>
            {isLoading ? (
              <Stack spacing={6}>
                <Skeleton width={120} height={48} />
                <Stack spacing={3}>
                  {Array.from({ length: 5 }, (_, j) => (
                    <Skeleton key={j} height={64} m={0} variant="rounded" />
                  ))}
                </Stack>
              </Stack>
            ) : null}
            {error ? (
              <Typography variant="bodyRegular" lightened>
                {error.message}
              </Typography>
            ) : null}
            {groups.map((g) => (
              <Stack spacing={6} key={g.phase}>
                <Grid item>
                  <PhaseChip phase={g.phase} size="large" />
                </Grid>
                <Stack spacing={3}>
                  {g.schools.map((s) => (
                    <SchoolCard key={s.fieldGuideId} school={s} />
                  ))}
                </Stack>
              </Stack>
            ))}
            {data && !schools.length ? (
              <Typography variant="bodyRegular" lightened>
                {data.inFieldGuide
                  ? "Field Guide doesn't list you as a current support partner for any school."
                  : "Field Guide has no record matching your account, so there are no schools to show. Ask Wildflower to check your email address in Field Guide."}
              </Typography>
            ) : null}
          </Stack>
        </Grid>
      </Grid>
    </PageContainer>
  );
};

export default YourSchools;

const supportWords = (support) =>
  support
    .map(
      (a) =>
        [a.type, a.subType].filter(Boolean).join(", ") +
        (a.isPrimary ? " (primary)" : "")
    )
    .join("; ");

const SchoolCard = ({ school }) => {
  const router = useRouter();
  const opened = school.openedOn && school.status !== "emerging";
  const date = opened ? school.openedOn : school.projectedOpenOn;

  return (
    <Card size="small">
      <Grid container alignItems="center" spacing={6}>
        <Grid item xs={12} sm={6}>
          <Stack sx={{ width: "85%" }}>
            <Typography variant="bodyLarge" bold noWrap sx={{ width: "100%" }}>
              {school.name}
            </Typography>
            <Stack direction="row" spacing={3}>
              <Stack direction="row" alignItems="center" spacing={1}>
                <Icon type="map" variant="lightened" size="small" />
                <Typography variant="bodyRegular" lightened>
                  {school.location || "Location TBD"}
                </Typography>
              </Stack>
              <Stack direction="row" alignItems="center" spacing={1}>
                <Icon type="calendar" variant="lightened" size="small" />
                <Typography variant="bodyRegular" lightened>
                  {opened ? "Opened" : "Open Date"}{" "}
                  {date ? moment(date).format("MMMM D, YYYY") : "TBD"}
                </Typography>
              </Stack>
            </Stack>
          </Stack>
        </Grid>
        <Grid item xs={12} sm={6}>
          <Grid container alignItems="center">
            <Grid item flex={1}>
              <Stack>
                <Typography variant="bodyRegular">
                  {supportWords(school.support) || "Support"}
                </Typography>
                <Typography variant="bodySmall" lightened>
                  Your support role
                </Typography>
              </Stack>
            </Grid>
            <Grid item>
              {school.link ? (
                <Button
                  variant="text"
                  small
                  onClick={() => router.push(school.link)}
                >
                  <Typography variant="bodyRegular" bold>
                    View
                  </Typography>
                </Button>
              ) : (
                <Typography variant="bodySmall" lightened>
                  Not in MyWildflower yet
                </Typography>
              )}
            </Grid>
          </Grid>
        </Grid>
      </Grid>
    </Card>
  );
};

import { serverSideTranslations } from "next-i18next/serverSideTranslations";

export async function getServerSideProps({ locale }) {
  return {
    props: {
      ...(await serverSideTranslations(locale, ["common"])),
      // Add any additional props you need to pass to the page component
    },
  };
}

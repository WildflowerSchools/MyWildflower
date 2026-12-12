import { useEffect, useState } from "react";
import { useRouter } from "next/router";
import { Skeleton } from "@mui/material";

import { getScreenSize } from "@hooks/react-responsive";
import { useUserContext } from "@lib/useUserContext";
import { handleFindMatchingItems } from "@lib/utils/usefulHandlers";
import usePerson from "@hooks/usePerson";
import useMilestones from "@hooks/useMilestones";

import {
  PageContainer,
  Grid,
  Typography,
  Avatar,
  Card,
  Stack,
  Button,
  Icon,
  Chip,
  Link,
} from "@ui";

// The school's home once it is open: what needs doing this month, what is coming up, and every
// area of running the school one click away. Board, facilities and the Library are parts of the
// same app that live outside this site's pages, so their links are ordinary ones.

const pad = (n) => String(n).padStart(2, "0");
const firstOfMonth = (y, m) => `${y}-${pad(m)}-01`;
const monthName = (y, m) =>
  new Date(Date.UTC(y, m - 1, 1)).toLocaleString("en-US", { month: "long", timeZone: "UTC" });
const shortDate = (iso) =>
  iso
    ? new Date(`${String(iso).slice(0, 10)}T12:00:00Z`).toLocaleDateString("en-US", {
        month: "short",
        day: "numeric",
        timeZone: "UTC",
      })
    : "";
const notDone = (m) => m.attributes.status !== "done";

const OpenSchool = () => {
  const [mySchoolWorkflowId, setMySchoolWorkflowId] = useState();
  useEffect(() => {
    sessionStorage.getItem("mySchoolWorkflowId") &&
      setMySchoolWorkflowId(sessionStorage.getItem("mySchoolWorkflowId"));
  }, []);
  const { currentUser } = useUserContext();
  const router = useRouter();
  const { workflow, schoolId } = router.query;
  const { screenSize } = getScreenSize();

  const now = new Date();
  const thisYear = now.getFullYear();
  const thisMonth = now.getMonth() + 1; // the checklist's address counts January as 1
  const nextYear = thisMonth === 12 ? thisYear + 1 : thisYear;
  const nextMonth = thisMonth === 12 ? 1 : thisMonth + 1;

  const { data: personData, isLoading } = usePerson(currentUser?.id, { network: true });
  const { milestones: thisMonthData, isLoading: loadingThisMonth } = useMilestones(workflow, {
    timeframe: firstOfMonth(thisYear, thisMonth),
    omit_include: true,
    include_overdue: true,
  });
  const { milestones: nextMonthData, isLoading: loadingNextMonth } = useMilestones(workflow, {
    timeframe: firstOfMonth(nextYear, nextMonth),
    omit_include: true,
  });

  if (isLoading || !personData) return <PageContainer isLoading={true} />;

  const included = personData?.included;
  const schools = personData?.data?.relationships?.schools?.data;
  const mySchoolName = currentUser?.attributes?.schools?.find(
    (s) => s.workflowId === mySchoolWorkflowId
  )?.name;
  const userSchool = handleFindMatchingItems(included, schools, "id");
  const school =
    (mySchoolName && userSchool.find((s) => s.attributes.name === mySchoolName)) ||
    userSchool.find((s) => String(s.id) === String(schoolId)) ||
    userSchool[0];

  const checklistHref = (y, m) => `/school/${schoolId}/open-school/${workflow}/checklist/${y}/${m}`;
  const thisMonthStart = firstOfMonth(thisYear, thisMonth);
  const thisMonthItems = (thisMonthData?.data?.data || []).filter(notDone);
  const stillOpen = thisMonthItems.filter((m) => m.attributes.dueDate && m.attributes.dueDate < thisMonthStart);
  const dueNow = thisMonthItems.filter((m) => !(m.attributes.dueDate && m.attributes.dueDate < thisMonthStart));
  const shownNow = new Set(thisMonthItems.map((m) => m.id));
  const comingUp = (nextMonthData?.data?.data || []).filter((m) => notDone(m) && !shownNow.has(m.id));

  const areas = [
    {
      name: "Open School Checklist",
      about: "Everything the school does each month and year, together with your team.",
      icon: "calendarCheck",
      href: checklistHref(thisYear, thisMonth),
    },
    {
      name: "Board",
      about: "Your board year: meetings, agendas, minutes, votes and filings.",
      icon: "group",
      href: "/board",
      outside: true,
    },
    {
      name: "Facilities",
      about: "Plan, find and lease a space, with the facilities toolkit.",
      icon: "buildingHouse",
      href: "/facilities",
      outside: true,
    },
    {
      name: "Library",
      about: "Wildflower's guides, templates, examples and policies.",
      icon: "bookOpen",
      href: "/library",
    },
    {
      name: "Finance & Operations",
      about: "Budget, cash, tuition, payroll and the books.",
      icon: "pieChart",
      href: `/school/${schoolId}/open-school/${workflow}/finance-and-operations`,
      soon: true,
    },
    {
      name: "Enrollment & Families",
      about: "Inquiries, tours, applications, re-enrollment and family messages.",
      icon: "highlight",
      href: `/school/${schoolId}/open-school/${workflow}/enrollment-and-communications`,
      soon: true,
    },
    {
      name: "Support@",
      about: "Ask Wildflower for help, and see where your requests stand.",
      icon: "homeHeart",
      href: `/school/${schoolId}/open-school/${workflow}/support`,
    },
  ];

  return (
    <PageContainer>
      <Grid container spacing={6}>
        <Grid item xs={12}>
          <Card data-cy="open-school-dashboard-card">
            <Grid container justifyContent="space-between" spacing={6}>
              <Grid item flex={1}>
                <Stack direction="row" alignItems="center" spacing={6}>
                  <Avatar
                    size="lg"
                    src={school?.attributes?.logoUrl}
                    sx={{ borderRadius: 4, border: "1px solid #f1f1f1" }}
                    imgProps={{ sx: { objectFit: "contain" } }}
                  />
                  <Stack spacing={1}>
                    <Typography variant="bodyRegular">
                      Welcome, {currentUser?.attributes?.firstName}
                    </Typography>
                    <Typography variant="h3">{school?.attributes?.name}</Typography>
                    <Typography variant="bodyLarge" lightened>
                      {school?.attributes?.location}
                    </Typography>
                  </Stack>
                </Stack>
              </Grid>
              {school ? (
                <Grid item flex={screenSize.isSm ? 1 : null}>
                  <Link href={`/network/schools/${school.id}`}>
                    <Button variant="lightened" small full={screenSize.isSm}>
                      <Typography variant="bodyRegular" bold>
                        View school profile
                      </Typography>
                    </Button>
                  </Link>
                </Grid>
              ) : null}
            </Grid>
          </Card>
        </Grid>

        <Grid item xs={12} md={7}>
          <Card sx={{ height: "100%" }} data-cy="open-school-this-month">
            <Stack spacing={4}>
              <Stack direction="row" spacing={3} alignItems="center" justifyContent="space-between">
                <Stack direction="row" spacing={3} alignItems="center">
                  <Icon type="calendarCheck" variant="primary" />
                  <Typography variant="h4" bold>
                    This month
                  </Typography>
                  {!loadingThisMonth ? (
                    <Typography variant="bodyRegular" lightened>
                      {thisMonthItems.length} to do
                    </Typography>
                  ) : null}
                </Stack>
                <Link data-cy="open-school-checklist-cta" href={checklistHref(thisYear, thisMonth)}>
                  <Button variant="text" small>
                    <Typography variant="bodyRegular" bold highlight>
                      See all of {monthName(thisYear, thisMonth)}
                    </Typography>
                  </Button>
                </Link>
              </Stack>
              {loadingThisMonth ? (
                Array.from({ length: 4 }, (_, i) => <Skeleton key={i} height={28} />)
              ) : thisMonthItems.length ? (
                <Stack spacing={2}>
                  {[...stillOpen, ...dueNow].slice(0, 8).map((m) => (
                    <ItemRow
                      key={m.id}
                      item={m}
                      href={`${checklistHref(thisYear, thisMonth)}/${m.id}`}
                      late={stillOpen.includes(m)}
                    />
                  ))}
                  {thisMonthItems.length > 8 ? (
                    <Typography variant="bodySmall" lightened>
                      and {thisMonthItems.length - 8} more in the checklist
                    </Typography>
                  ) : null}
                </Stack>
              ) : (
                <Typography variant="bodyRegular" lightened>
                  Nothing left to do this month.
                </Typography>
              )}
            </Stack>
          </Card>
        </Grid>

        <Grid item xs={12} md={5}>
          <Card variant="lightened" sx={{ height: "100%" }}>
            <Stack spacing={4}>
              <Stack direction="row" spacing={3} alignItems="center" justifyContent="space-between">
                <Stack direction="row" spacing={3} alignItems="center">
                  <Icon type="calendarWeek" variant="primary" />
                  <Typography variant="h4" bold>
                    Coming up in {monthName(nextYear, nextMonth)}
                  </Typography>
                </Stack>
              </Stack>
              {loadingNextMonth ? (
                Array.from({ length: 3 }, (_, i) => <Skeleton key={i} height={28} />)
              ) : comingUp.length ? (
                <Stack spacing={2}>
                  {comingUp.slice(0, 6).map((m) => (
                    <ItemRow key={m.id} item={m} href={`${checklistHref(nextYear, nextMonth)}/${m.id}`} />
                  ))}
                  {comingUp.length > 6 ? (
                    <Link href={checklistHref(nextYear, nextMonth)}>
                      <Typography variant="bodySmall" highlight>
                        and {comingUp.length - 6} more
                      </Typography>
                    </Link>
                  ) : null}
                </Stack>
              ) : (
                <Typography variant="bodyRegular" lightened>
                  Nothing new starts next month.
                </Typography>
              )}
            </Stack>
          </Card>
        </Grid>

        <Grid item xs={12}>
          <Stack spacing={2} pt={6}>
            <Typography variant="h3" bold>
              Running your school
            </Typography>
            <Typography variant="bodyLarge" lightened>
              Each part of the school's work, in one place.
            </Typography>
          </Stack>
        </Grid>
        <Grid item xs={12}>
          <Grid container spacing={6} alignItems="stretch">
            {areas.map((a) => (
              <Grid item xs={12} sm={6} xl={4} key={a.name}>
                <AreaCard area={a} />
              </Grid>
            ))}
          </Grid>
        </Grid>

        <Grid item xs={12}>
          <Card variant="lightened">
            <Stack spacing={2}>
              <Stack direction="row" spacing={3} alignItems="center">
                <Icon type="loader" variant="primary" />
                <Typography variant="bodyRegular" bold>
                  Coming to this page
                </Typography>
              </Stack>
              <Typography variant="bodyRegular" lightened>
                The school calendar from Google Calendar, families waiting on an answer, requests
                to Wildflower and where they stand, and the school's core numbers: cash, tuition
                collected and enrollment against budget.
              </Typography>
            </Stack>
          </Card>
        </Grid>
      </Grid>
    </PageContainer>
  );
};

const ItemRow = ({ item, href, late = false }) => (
  <Link href={href}>
    <Stack direction="row" spacing={3} alignItems="center" justifyContent="space-between">
      <Stack direction="row" spacing={3} alignItems="center" sx={{ minWidth: 0 }}>
        <Icon
          type={item.attributes.status === "in progress" ? "rightArrowCircleSolid" : "rightArrowCircle"}
          variant="primary"
          size="small"
        />
        <Typography variant="bodyRegular" sx={{ overflow: "hidden", textOverflow: "ellipsis" }}>
          {item.attributes.title}
        </Typography>
      </Stack>
      <Stack direction="row" spacing={2} alignItems="center">
        {late ? <Chip label="From an earlier month" size="small" /> : null}
        {item.attributes.dueDate ? (
          <Typography variant="bodySmall" lightened noWrap>
            Due {shortDate(item.attributes.dueDate)}
          </Typography>
        ) : null}
      </Stack>
    </Stack>
  </Link>
);

const AreaCard = ({ area }) => {
  const card = (
    <Card elevated sx={{ height: "100%" }}>
      <Stack spacing={3} justifyContent="space-between" sx={{ height: "100%" }}>
        <Stack direction="row" spacing={3} alignItems="center">
          <Icon type={area.icon} variant="primary" />
          <Typography variant="bodyLarge" bold>
            {area.name}
          </Typography>
          {area.soon ? <Chip label="Coming soon" size="small" /> : null}
        </Stack>
        <Typography variant="bodyRegular" lightened>
          {area.about}
        </Typography>
      </Stack>
    </Card>
  );
  // Board and facilities are pages of the same app outside this site: an ordinary link.
  return area.outside ? (
    <a href={area.href} style={{ textDecoration: "none", color: "inherit" }}>
      {card}
    </a>
  ) : (
    <Link href={area.href} style={{ color: "inherit" }}>
      {card}
    </Link>
  );
};

export default OpenSchool;

import { serverSideTranslations } from "next-i18next/serverSideTranslations";

export async function getServerSideProps({ locale }) {
  return {
    props: {
      ...(await serverSideTranslations(locale, ["common"])),
    },
  };
}

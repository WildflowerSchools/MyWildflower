import { Skeleton } from "@mui/material";

import { getScreenSize } from "@hooks/react-responsive";
import { useUserContext } from "@lib/useUserContext";
import { useFacilitiesProjects } from "@lib/platform";
import useMilestones from "@hooks/useMilestones";
import { AreaSection } from "./AreaCards";
import CalendarConnect from "@components/CalendarConnect";

import {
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

// The home of an open school: what needs doing this month, what is coming up, the areas of
// running the school, and, in a quieter row, the things a school needs only now and then
// (facilities, unless a facilities project is under way, and the story of how the school started).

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

export default function OpenSchoolHome({ schoolId, workflow, ssjWorkflowId, school }) {
  const { currentUser } = useUserContext();
  const { screenSize } = getScreenSize();
  const facilities = useFacilitiesProjects();

  const now = new Date();
  const thisYear = now.getFullYear();
  const thisMonth = now.getMonth() + 1; // the checklist's address counts January as 1
  const nextYear = thisMonth === 12 ? thisYear + 1 : thisYear;
  const nextMonth = thisMonth === 12 ? 1 : thisMonth + 1;

  const { milestones: thisMonthData, isLoading: loadingThisMonth } = useMilestones(workflow, {
    timeframe: firstOfMonth(thisYear, thisMonth),
    omit_include: true,
    include_overdue: true,
  });
  const { milestones: nextMonthData, isLoading: loadingNextMonth } = useMilestones(workflow, {
    timeframe: firstOfMonth(nextYear, nextMonth),
    omit_include: true,
  });

  const attrs = school?.attributes || {};
  const checklistHref = (y, m) => `/school/${schoolId}/open-school/${workflow}/checklist/${y}/${m}`;
  const thisMonthStart = firstOfMonth(thisYear, thisMonth);
  const thisMonthItems = (thisMonthData?.data?.data || []).filter(notDone);
  const stillOpen = thisMonthItems.filter((m) => m.attributes.dueDate && m.attributes.dueDate < thisMonthStart);
  const dueNow = thisMonthItems.filter((m) => !(m.attributes.dueDate && m.attributes.dueDate < thisMonthStart));
  const shownNow = new Set(thisMonthItems.map((m) => m.id));
  const comingUp = (nextMonthData?.data?.data || []).filter((m) => notDone(m) && !shownNow.has(m.id));

  const facilitiesActive = facilities.active.length > 0;
  const facilitiesArea = {
    name: "Facilities",
    about: facilitiesActive
      ? "Your facilities project: space needs, the search, the numbers and the lease."
      : "Plan, find and lease a space, or plan a move or renewal, with the facilities toolkit.",
    icon: "buildingHouse",
    href: facilitiesActive && facilities.active.length === 1 ? `/facilities/${facilities.active[0].id}` : "/facilities",
    outside: true,
    note: facilitiesActive ? "Project under way" : null,
  };

  // The work of every month and year.
  const everyday = [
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
      name: "Finance & Operations",
      about: "Cash, tuition, payroll, the budget and the books, with a bookkeeper to ask. Preview with sample numbers.",
      icon: "pieChart",
      href: `/school/${schoolId}/finance`,
    },
    {
      name: "Enrollment & Families",
      about: "Inquiries, visits, applications and enrollment forms, for schools not using Transparent Classroom for admissions.",
      icon: "highlight",
      href: `/school/${schoolId}/enrollment`,
    },
    {
      name: "Classrooms & Learning",
      about: "Children's records, observations and progress, with Transparent Classroom.",
      icon: "glasses",
      href: `/school/${schoolId}/open-school/${workflow}/resources`,
      soon: true,
    },
    {
      name: "School documents",
      about: "Your school's own Docs and Sheets, from Wildflower templates, edited together here.",
      icon: "fileBlank",
      href: `/school/${schoolId}/documents`,
    },
    {
      name: "Support@",
      about: "Ask Wildflower for help, and see where your requests stand.",
      icon: "homeHeart",
      href: `/school/${schoolId}/support`,
    },
    {
      name: "Library",
      about: "Wildflower's guides, templates, examples and policies.",
      icon: "bookOpen",
      href: "/library",
    },
  ];
  if (facilitiesActive) everyday.splice(2, 0, facilitiesArea);

  // Things a school needs only now and then.
  const now_and_then = [
    {
      name: "Annual plan",
      about: "Next year's enrollment, tuition, schedule, staffing, fundraising and budget, built in scenarios and adopted by the board.",
      icon: "calendarStar",
      href: `/school/${schoolId}/plan`,
    },
    ...(facilitiesActive ? [] : [facilitiesArea]),
    ...(ssjWorkflowId
      ? [
          {
            name: "Your Startup Journey",
            about: "Look back at how the school was started: every milestone and what was decided.",
            icon: "map",
            href: `/school/${schoolId}/ssj/${ssjWorkflowId}/milestones`,
          },
        ]
      : []),
    {
      name: "School profile",
      about: "Your founding decisions: program and ages, size, hours, ratios, pay, tuition and space. The annual plan starts from them.",
      icon: "palette",
      href: `/school/${schoolId}/profile`,
    },
    {
      name: "Network listing",
      about: "How the school appears in the Wildflower network.",
      icon: "globe",
      href: `/network/schools/${schoolId}`,
    },
  ];

  return (
    <Grid container spacing={6}>
      <Grid item xs={12}>
        <Card data-cy="open-school-dashboard-card">
          <Grid container justifyContent="space-between" spacing={6}>
            <Grid item flex={1}>
              <Stack direction="row" alignItems="center" spacing={6}>
                <Avatar
                  size="lg"
                  src={attrs.logoUrl}
                  sx={{ borderRadius: 4, border: "1px solid #f1f1f1" }}
                  imgProps={{ sx: { objectFit: "contain" } }}
                />
                <Stack spacing={1}>
                  <Typography variant="bodyRegular">
                    Welcome, {currentUser?.attributes?.firstName}
                  </Typography>
                  <Typography variant="h3">{attrs.name}</Typography>
                  <Typography variant="bodyLarge" lightened>
                    {attrs.location}
                  </Typography>
                </Stack>
              </Stack>
            </Grid>
            {ssjWorkflowId ? (
              <Grid item flex={screenSize.isSm ? 1 : null}>
                <Link href={`/school/${schoolId}/ssj/${ssjWorkflowId}/milestones`}>
                  <Button variant="lightened" small full={screenSize.isSm}>
                    <Typography variant="bodyRegular" bold>
                      Look back at your Startup Journey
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
            <Stack direction="row" spacing={3} alignItems="center">
              <Icon type="calendarWeek" variant="primary" />
              <Typography variant="h4" bold>
                Coming up in {monthName(nextYear, nextMonth)}
              </Typography>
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
            <CalendarConnect />
          </Stack>
        </Card>
      </Grid>

      <AreaSection title="Running your school" intro="The school's everyday work, in one place." areas={everyday} />
      <AreaSection title="When you need it" areas={now_and_then} quiet />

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
  );
}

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


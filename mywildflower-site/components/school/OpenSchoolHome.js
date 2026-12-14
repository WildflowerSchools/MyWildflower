import { Skeleton } from "@mui/material";

import { getScreenSize } from "@hooks/react-responsive";
import { useUserContext } from "@lib/useUserContext";
import useMilestones from "@hooks/useMilestones";
import { Bar } from "@components/finance/FinanceFrame";
import { SAMPLE as F, money } from "@lib/financeSample";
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

// The home of an open school: what needs doing this month, what is coming up, and cards for what
// to keep an eye on (the year's financial projection, expenses waiting to be reconciled). The areas
// of the school are in the left menu, so they aren't repeated here. More cards will come.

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

      <Grid item xs={12} md={6}>
        <ProjectionCard schoolId={schoolId} />
      </Grid>
      <Grid item xs={12} md={6}>
        <UnreconciledCard schoolId={schoolId} />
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


const SampleNote = () => (
  <Typography variant="bodySmall" lightened>
    Sample numbers until the school's QuickBooks is connected.
  </Typography>
);

const CardHead = ({ icon, title, href, cta }) => (
  <Stack direction="row" spacing={3} alignItems="center" justifyContent="space-between">
    <Stack direction="row" spacing={3} alignItems="center">
      <Icon type={icon} variant="primary" />
      <Typography variant="h4" bold>
        {title}
      </Typography>
    </Stack>
    <Link href={href}>
      <Button variant="text" small>
        <Typography variant="bodyRegular" bold highlight>
          {cta}
        </Typography>
      </Button>
    </Link>
  </Stack>
);

// The school year's financial projection: income and expenses against the adopted budget, the year-end
// result, and the lowest point for cash.
const ProjectionCard = ({ schoolId }) => {
  const p = F.projection;
  const net = p.income.projected - p.expenses.projected;
  const budgetNet = p.income.budget - p.expenses.budget;
  const maxCash = Math.max(...p.cashByMonth.map((c) => c.cash));
  const line = (label, v) => (
    <Stack spacing={1}>
      <Stack direction="row" justifyContent="space-between">
        <Typography variant="bodyRegular">{label}</Typography>
        <Stack direction="row" spacing={2} alignItems="baseline">
          <Typography variant="bodyRegular" bold>
            {money(v.projected)}
          </Typography>
          <Typography variant="bodySmall" lightened>
            of {money(v.budget)} budgeted
          </Typography>
        </Stack>
      </Stack>
      <Bar value={v.projected} max={Math.max(v.budget, v.projected)} />
    </Stack>
  );
  return (
    <Card sx={{ height: "100%" }} data-cy="open-school-projection">
      <Stack spacing={4}>
        <CardHead icon="pieChart" title="Financial projections" href={`/school/${schoolId}/finance/budget`} cta="Budget" />
        <Typography variant="bodyRegular" lightened>
          {p.year}, projected through {p.through}
        </Typography>
        {line("Income", p.income)}
        {line("Expenses", p.expenses)}
        <Stack direction="row" justifyContent="space-between" alignItems="baseline">
          <Typography variant="bodyRegular" bold>
            Year-end {net >= 0 ? "surplus" : "deficit"}
          </Typography>
          <Typography variant="h4" bold>
            {money(Math.abs(net))}
          </Typography>
        </Stack>
        <Typography variant="bodySmall" lightened>
          The budget planned {budgetNet >= 0 ? "a surplus" : "a deficit"} of {money(Math.abs(budgetNet))}.
        </Typography>
        <Stack spacing={1}>
          <Typography variant="bodyRegular">
            Cash is lowest in {p.lowCash.month}: {money(p.lowCash.amount)}
          </Typography>
          <Stack direction="row" spacing={1} alignItems="flex-end" sx={{ height: 56 }}>
            {p.cashByMonth.map((c) => (
              <Stack key={c.m} alignItems="center" spacing={0.5} sx={{ flex: 1 }}>
                <div
                  title={`${c.m}: ${money(c.cash)}`}
                  style={{
                    width: "100%",
                    height: Math.max(4, Math.round((c.cash / maxCash) * 40)),
                    background: c.m === p.lowCash.month.slice(0, 3) ? "#F2A93B" : "#00A69C",
                    borderRadius: 3,
                  }}
                />
                <Typography variant="bodyMini" lightened>
                  {c.m}
                </Typography>
              </Stack>
            ))}
          </Stack>
        </Stack>
        <SampleNote />
      </Stack>
    </Card>
  );
};

// Bank and card transactions that don't have a category yet, with Claude's suggestion for each.
const UnreconciledCard = ({ schoolId }) => {
  const rows = F.review;
  const total = rows.reduce((n, r) => n + Math.abs(r.amount), 0);
  return (
    <Card sx={{ height: "100%" }} data-cy="open-school-unreconciled">
      <Stack spacing={4}>
        <CardHead icon="wallet" title="Unreconciled expenses" href={`/school/${schoolId}/finance/review`} cta="Check them" />
        <Typography variant="bodyRegular" lightened>
          {rows.length} transactions, {money(total, true)}, need a category
        </Typography>
        <Stack spacing={2}>
          {rows.map((r) => (
            <Link key={r.id} href={`/school/${schoolId}/finance/review`}>
              <Stack direction="row" spacing={3} alignItems="center" justifyContent="space-between">
                <Stack sx={{ minWidth: 0 }}>
                  <Typography variant="bodyRegular" sx={{ overflow: "hidden", textOverflow: "ellipsis" }} noWrap>
                    {r.what}
                  </Typography>
                  <Typography variant="bodySmall" lightened>
                    {r.date} · {r.suggest ? `Claude suggests ${r.suggest}` : "Claude isn't sure"}
                  </Typography>
                </Stack>
                <Typography variant="bodyRegular" bold noWrap>
                  {money(r.amount, true)}
                </Typography>
              </Stack>
            </Link>
          ))}
        </Stack>
        <SampleNote />
      </Stack>
    </Card>
  );
};

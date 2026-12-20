import { useEffect, useState } from "react";
import { Skeleton } from "@mui/material";

import { getScreenSize } from "@hooks/react-responsive";
import { useUserContext } from "@lib/useUserContext";
import useMilestones from "@hooks/useMilestones";
import { SAMPLE as F, cashOutlook, money } from "@lib/financeSample";
import { useFinance, cashOutlookFromBooks, shortDay } from "@lib/finance";
import { planApi } from "@lib/plan";
import CalendarConnect from "@components/CalendarConnect";
import EnrollmentCard from "@components/school/EnrollmentCard";
import StaffingCard from "@components/school/StaffingCard";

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
  const fin = useFinance(schoolId);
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
        <ProjectionCard schoolId={schoolId} fin={fin} />
      </Grid>
      <Grid item xs={12} md={6}>
        <UnreconciledCard schoolId={schoolId} fin={fin} />
      </Grid>

      <Grid item xs={12} md={7}>
        <EnrollmentCard schoolId={schoolId} open />
      </Grid>
      <Grid item xs={12} md={5}>
        <StaffingCard schoolId={schoolId} />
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


const BooksNote = ({ qb }) => (
  <Typography variant="bodySmall" lightened>
    From the school's QuickBooks as of {shortDay(qb.asOf)}. Months to come are projected from the adopted budget.
  </Typography>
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

// The school year's financial projection: income and expenses against the adopted budget, with the part already
// earned or spent in orange, then monthly cash flow (columns) with the cash balance (line). The cash range follows
// the school's fiscal year (its end month from Field Guide): through this year's end, or in the year's last three
// months, through the end of next year (Matt, Dec 13 2026).
const EARNED = "#F2A93B";
const TEAL = "#00A69C";

const SplitBar = ({ toDate, projected, budget }) => {
  const max = Math.max(1, budget, projected);
  const pct = (n) => `${Math.max(0, Math.min(100, (n / max) * 100))}%`;
  return (
    <div style={{ position: "relative", height: 10, background: "#EEF2F1", borderRadius: 5, overflow: "hidden" }}>
      <div style={{ position: "absolute", left: 0, top: 0, bottom: 0, width: pct(projected), background: TEAL, opacity: 0.45 }} />
      <div style={{ position: "absolute", left: 0, top: 0, bottom: 0, width: pct(toDate), background: EARNED }} />
      {budget >= max ? null : <div style={{ position: "absolute", top: 0, bottom: 0, left: `calc(${pct(budget)} - 2px)`, width: 2, background: "#6B6B6B" }} />}
    </div>
  );
};

const CashChart = ({ o }) => {
  const W = 640, H = 210, top = 14, bottom = 36, left = 8, right = 8;
  const ms = o.months;
  const n = ms.length;
  const slot = (W - left - right) / n;
  const nets = ms.map((m) => m.net), bals = ms.map((m) => m.balance);
  const hi = Math.max(0, ...nets, ...bals), lo = Math.min(0, ...nets, ...bals);
  const y = (v) => top + ((hi - v) / (hi - lo || 1)) * (H - top - bottom);
  const x = (i) => left + slot * i + slot / 2;
  const line = ms.map((m, i) => `${i ? "L" : "M"}${x(i).toFixed(1)},${y(m.balance).toFixed(1)}`).join(" ");
  const yearBreak = ms.findIndex((m) => m.nextYear);
  return (
    <svg viewBox={`0 0 ${W} ${H}`} width="100%" role="img" aria-label="Monthly cash flow and cash balance">
      <line x1={left} x2={W - right} y1={y(0)} y2={y(0)} stroke="#D6D6D6" />
      {yearBreak > 0 ? <line x1={left + slot * yearBreak} x2={left + slot * yearBreak} y1={top - 6} y2={H - bottom + 4} stroke="#BDBDBD" strokeDasharray="3 3" /> : null}
      {ms.map((m, i) => {
        const h = Math.abs(y(m.net) - y(0));
        return (
          <g key={m.key}>
            <rect x={x(i) - slot * 0.32} width={slot * 0.64} y={m.net >= 0 ? y(m.net) : y(0)} height={Math.max(1, h)} rx={2}
              fill={m.net >= 0 ? TEAL : "#C2410C"} opacity={m.actual ? 0.95 : 0.4}>
              <title>{`${m.label} ${m.year}: ${m.net >= 0 ? "in" : "out"} ${money(Math.abs(m.net))} net, cash ${money(m.balance)}${m.actual ? "" : " (projected)"}`}</title>
            </rect>
            <text x={x(i)} y={H - bottom + 16} textAnchor="middle" fontSize="11" fill="#8A8A8A">{m.label}</text>
            {m.label === "Jan" || i === 0 ? <text x={x(i)} y={H - bottom + 30} textAnchor="middle" fontSize="10" fill="#B0B0B0">{m.year}</text> : null}
          </g>
        );
      })}
      <path d={line} fill="none" stroke="#1F4E4A" strokeWidth="2.2" />
      {ms.map((m, i) => <circle key={m.key} cx={x(i)} cy={y(m.balance)} r={m.key === o.low.key ? 4.5 : 2.5} fill={m.key === o.low.key ? EARNED : "#1F4E4A"} />)}
    </svg>
  );
};

const ProjectionCard = ({ schoolId, fin }) => {
  const [fyEnd, setFyEnd] = useState(null);
  useEffect(() => {
    if (!schoolId) return;
    planApi.fiscalYear(schoolId).then((r) => setFyEnd(r), () => setFyEnd({ month: 6, source: "default" }));
  }, [schoolId]);
  if (!fyEnd || fin.loading) return <Card sx={{ height: "100%" }}><Skeleton height={360} /></Card>;
  const real = !!fin.qb;
  const o = real ? cashOutlookFromBooks(fin.qb, fin.budget) : cashOutlook(fyEnd.month);
  const cash = real && fin.budget?.cash;
  const net = o.income.projected - o.expenses.projected;
  const budgetNet = o.income.budget == null ? null : o.income.budget - o.expenses.budget;
  const line = (label, v, done) => (
    <Stack spacing={1}>
      <Stack direction="row" justifyContent="space-between">
        <Typography variant="bodyRegular">{label}</Typography>
        <Stack direction="row" spacing={2} alignItems="baseline">
          <Typography variant="bodyRegular" bold>{money(v.projected)}</Typography>
          {v.budget != null ? <Typography variant="bodySmall" lightened>of {money(v.budget)} budgeted</Typography> : null}
        </Stack>
      </Stack>
      <SplitBar toDate={v.toDate} projected={v.projected} budget={v.budget ?? v.projected} />
      <Typography variant="bodyMini" lightened>{money(v.toDate)} {done} so far</Typography>
    </Stack>
  );
  const dot = (color, round) => <span style={{ display: "inline-block", width: 10, height: round ? 3 : 10, borderRadius: round ? 2 : 2, background: color, marginRight: 6, verticalAlign: "middle" }} />;
  return (
    <Card sx={{ height: "100%" }} data-cy="open-school-projection">
      <Stack spacing={4}>
        <CardHead icon="pieChart" title="Financial projections" href={`/school/${schoolId}/finance/budget`} cta="Budget" />
        {cash ? <>
          <Typography variant="bodyRegular">QuickBooks showed {money(cash.actual)} on {shortDay(cash.anchor)}. If the remaining months follow the ratified plan, cash ends the year at {money(cash.ending)}.</Typography>
          <Typography variant="bodySmall" warning={cash.pressure.low < cash.reserve}>Lowest month-end · {cash.pressure.lowMonth} · {money(cash.pressure.low)}</Typography>
          {cash.pressure.firstNegative && <Typography variant="bodySmall" warning>Check payments due in {cash.pressure.firstNegative} before committing to another expense.</Typography>}
        </> : <>
        {real && <Typography variant="bodySmall" lightened>Rough estimate only. Amounts are spread evenly across remaining months. Check your monthly plan before relying on this estimate.</Typography>}
        <Typography variant="bodyRegular" lightened>
          Fiscal year {o.year}: a year-end {net >= 0 ? "surplus" : "deficit"} of {money(Math.abs(net))} is projected
          {budgetNet != null ? <> (the budget planned {money(Math.abs(budgetNet))}{budgetNet < 0 ? " deficit" : ""}).</> : real ? ", at the pace so far: no budget is adopted for this year yet." : "."}
        </Typography>
        {o.needsReview ? (
          <Typography variant="bodySmall" sx={{ color: "#C2410C" }} data-cy="projection-needs-review">{o.needsReview}</Typography>
        ) : null}
        {line("Income", o.income, "earned")}
        {line("Expenses", o.expenses, "spent")}
        <Stack spacing={1}>
          <Stack direction="row" justifyContent="space-between" alignItems="baseline">
            <Typography variant="bodyRegular" bold>Cash, month by month</Typography>
            <Typography variant="bodySmall" lightened>through {o.endLabel}</Typography>
          </Stack>
          <CashChart o={o} />
          <Typography variant="bodySmall" lightened>
            {dot(TEAL)}money in, net{"   "}{dot("#C2410C")}money out, net{"   "}{dot("#1F4E4A", true)}cash balance. Paler columns are projected.
            {" "}Cash is lowest in {o.low.label} {o.low.year}: {money(o.low.balance)}.
          </Typography>
        </Stack>
        </>}
        {real ? <BooksNote qb={fin.qb} /> : <SampleNote />}
        {!real && fyEnd.source === "default" ? <Typography variant="bodyMini" lightened>Fiscal year assumed to end in June: Field Guide doesn&apos;t have this school&apos;s fiscal year end yet.</Typography> : null}
      </Stack>
    </Card>
  );
};

// Bank and card transactions that don't have a category yet, with sample suggestions in preview.
const UnreconciledCard = ({ schoolId, fin }) => {
  if (fin.loading) return <Card sx={{ height: "100%" }}><Skeleton height={300} /></Card>;
  const real = !!fin.qb;
  const rows = real
    ? fin.qb.uncategorized.slice(0, 5).map((r, i) => ({ id: i, what: r.what, date: shortDay(r.date), amount: r.amount, note: r.account }))
    : F.review.map((r) => ({ ...r, note: r.suggest ? `Example category ${r.suggest}` : "Needs review" }));
  const count = real ? fin.qb.uncategorized.length : rows.length;
  const total = (real ? fin.qb.uncategorized : rows).reduce((n, r) => n + Math.abs(r.amount), 0);
  return (
    <Card sx={{ height: "100%" }} data-cy="open-school-unreconciled">
      <Stack spacing={4}>
        <CardHead icon="wallet" title="Unreconciled expenses" href={`/school/${schoolId}/finance/review`} cta="Check them" />
        <Typography variant="bodyRegular" lightened>
          {count ? `${count} transactions, ${money(total, true)}${real && count > rows.length ? " (latest 5 shown)" : ""}, need a category` : "Nothing is waiting for a category."}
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
                    {r.date} · {r.note}
                  </Typography>
                </Stack>
                <Typography variant="bodyRegular" bold noWrap>
                  {money(r.amount, true)}
                </Typography>
              </Stack>
            </Link>
          ))}
        </Stack>
        {real ? <Typography variant="bodySmall" lightened>Open Finance to review categories or ask your bookkeeper.</Typography> : <SampleNote />}
      </Stack>
    </Card>
  );
};

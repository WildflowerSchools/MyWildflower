// Read-only, under the caller's school policies. Only these aggregates can leave this module.
// Plan names, notes, donor details, position holders and family records stay out of the packet.
import type { Q } from "../db";
import { cleanInputs, compute, type AgeGroup } from "../plan/model";

export interface BoardPlan {
  id: string;
  fiscalYear: number;
  approvedOn: string | null;
  updatedAt: string;
  income: number;
  expenses: number;
  net: number;
  studentEarnings: number;
  fundraising: number;
  students: number;
  seats: number;
  fte: number;
  programs: { ageGroup: AgeGroup; students: number; seats: number }[];
  lines: {
    tuition: number; publicFunding: number; otherIncome: number;
    personnel: number; facilities: number; otherExpenses: number;
  };
  subsidyPct: number | null; // voucher share of the mix, in percent
  supportPct: number | null; // any flexible tuition level or voucher
}

type Group = { label: string; students: number };
export interface BoardEnrollment {
  month: string;
  students: number | null;
  classrooms: Group[];
  ages: Group[];
  subsidized: number | null;
  supportPct: number | null;
}

export interface BoardSources {
  original: BoardPlan | null;
  ratified: BoardPlan | null;
  forecast: BoardPlan | null;
  forecastChoices: { id: string; updatedAt: string; label: string }[];
  enrollment: BoardEnrollment[];
  actualFte: number | null;
  loans: null;
}

interface Version {
  id: string;
  fiscal_year: number;
  approved_on: string | null;
  updated_at: Date;
  status: "approved" | "replaced" | "draft";
  inputs: unknown;
}

// Both the tuition fees and public funding tables are priced by student in Planning.
// Explicitly non-student lines sometimes get put there too. Free-text "other income"
// has no reliable student basis, even if its label includes the word "tuition".
function studentLine(name: string) {
  return !/\b(?:teachers?|staff|employees?|grants?|gifts?|donations?|fundraising|reimburs\w*|refunds?|deposits?|prepaid|deferred|unearned|unapplied|interest)\b/i.test(name);
}

function summarize(v: Version | undefined): BoardPlan | null {
  if (!v) return null;
  const i = cleanInputs(v.inputs);
  const c = compute(i);
  // Use the same per-line rounding as Planning, including its three fundraising sources.
  const fundraising = c.fundraising.people + c.fundraising.institutions + c.fundraising.otherGifts;
  const perStudent = (rows: typeof i.publicFunding) => rows.reduce((n, r) => n + Math.round(r.students * r.perStudent), 0);
  const publicFunding = perStudent(i.publicFunding);
  const fees = perStudent(i.tuition.fees);
  const otherIncome = i.otherIncome.reduce((n, l) => n + Math.round(l.amount), 0);
  const tuition = c.totalIncome - fundraising - publicFunding - otherIncome - fees;
  const studentEarnings = tuition + perStudent([...i.publicFunding, ...i.tuition.fees].filter(r => studentLine(r.name)));
  const cost = (...names: string[]) => c.expenses.reduce((n, l) => n + (names.includes(l.name) ? l.amount : 0), 0);
  const personnel = cost("Salaries", "Payroll taxes and benefits");
  const facilities = cost("Rent", "Utilities and other facility costs");
  const { full, moderate, reduced, voucher = 0 } = i.tuition.mix;
  const mix = full + moderate + reduced + voucher;
  const share = (n: number) => i.kind === "independent" && c.students > 0 && Math.abs(mix - 100) <= 0.5
    ? Math.round(1000 * n / mix) / 10 : null;
  return {
    id: v.id, fiscalYear: v.fiscal_year, approvedOn: v.approved_on, updatedAt: v.updated_at.toISOString(),
    income: c.totalIncome, expenses: c.totalExpenses, net: c.net, studentEarnings, fundraising,
    students: c.students, seats: c.seats, fte: c.fte,
    programs: i.enrollment.programs.map(({ ageGroup, students, seats }) => ({ ageGroup, students, seats })),
    lines: { tuition, publicFunding, otherIncome: otherIncome + fees,
      personnel, facilities, otherExpenses: c.totalExpenses - personnel - facilities },
    subsidyPct: share(voucher), supportPct: share(moderate + reduced + voucher),
  };
}

const dateLabel = new Intl.DateTimeFormat("en-US", {
  month: "short", day: "numeric", year: "numeric", hour: "numeric", minute: "2-digit", timeZone: "UTC", timeZoneName: "short",
});

export async function readBoardSources(
  q: Q, schoolKey: string, fy: number, through: string, forecastId?: string | null, start = `${fy}-07-01`,
): Promise<BoardSources> {
  // Budget status and tuition_status are independent. Ratifying tuition alone leaves
  // status='draft'. A revision changes the old budget's status, not its approved_on.
  // Replacing a plan bumps updated_at, so use adoption dates for the original.
  // Every draft is a possible scenario. Load its inputs only by explicit selection.
  const rows = await q<Version>(`
    SELECT id, fiscal_year, approved_on::text, updated_at, status,
      CASE WHEN status <> 'draft' OR id::text=$3 THEN inputs END AS inputs
    FROM plan_versions WHERE school_key=$1 AND fiscal_year=$2
      AND status IN ('approved', 'replaced', 'draft')
    ORDER BY approved_on ASC NULLS LAST, (status='approved'),
      CASE WHEN status='draft' THEN updated_at END DESC, created_at, id`,
  [schoolKey, fy, forecastId ?? null]);
  const drafts = rows.filter(v => v.status === "draft");
  const original = rows.find(v => v.status !== "draft");
  const ratified = rows.filter(v => v.status === "approved").at(-1);
  const choice = drafts.find(v => v.id === forecastId);
  return {
    original: summarize(original), ratified: summarize(ratified), forecast: summarize(choice),
    forecastChoices: drafts.map((v, index) => ({
      id: v.id, updatedAt: v.updated_at.toISOString(), label: `Draft ${index + 1} · updated ${dateLabel.format(v.updated_at)}`,
    })),
    enrollment: await readEnrollment(q, schoolKey, start, through),
    // Payroll headcount isn't FTE. The startup loan model isn't a servicing schedule.
    actualFte: null, loans: null,
  };
}

// Families has a mutable roster. Its daily enrollment_snapshots are pipeline forecasts,
// not dated attendance. Only use starts recorded by the cutoff. If a later edit, exit
// or missing start makes that month's roster ambiguous, leave the whole month unknown.
// The Families session changes in July even where the fiscal year starts in another month.
async function readEnrollment(q: Q, schoolKey: string, start: string, through: string): Promise<BoardEnrollment[]> {
  return q<BoardEnrollment>(`
    WITH months AS (
      SELECT to_char(d, 'YYYY-MM') AS month, (d + interval '1 month - 1 day')::date AS cutoff,
        date_trunc('year', d - interval '6 months') + interval '6 months' AS fall
      FROM generate_series($2::date::timestamp,
        least($3::date, ($2::date + interval '1 year - 1 day')::date)::timestamp, interval '1 month') d
    ), periods AS (
      SELECT month, cutoff, fall,
        to_char(fall, 'YYYY') || '-' || to_char(fall + interval '1 year', 'YY') AS session
      FROM months
    ), roster AS (
      SELECT p.month,
        c.stage = 'enrolled' AND c.start_on IS NOT NULL AND c.created_at::date <= p.cutoff
          AND c.stage_changed_at::date <= p.cutoff AND c.updated_at::date <= p.cutoff AS observed,
        CASE WHEN t.updated_at::date <= p.cutoff THEN t.level END AS level,
        nullif(trim(c.tc_classroom), '') AS room,
        CASE WHEN c.birthday <= p.cutoff THEN extract(year FROM age(p.cutoff, c.birthday)) END AS years
      FROM periods p JOIN enrollment_children c ON c.school_key=$1
      LEFT JOIN enrollment_tuition t ON t.child_id=c.id AND t.school_year=p.session
      WHERE p.cutoff <= current_date AND (
        (c.stage='enrolled' AND ((c.start_on IS NULL AND c.created_at::date <= p.cutoff) OR c.start_on <= p.cutoff)
          AND (c.session=p.session OR (nullif(trim(c.session), '') IS NULL
            AND (c.start_on IS NULL OR c.start_on >= p.fall))))
        OR (c.created_at::date <= p.cutoff AND (c.start_on <= p.cutoff OR c.stage='withdrawn')
          AND (c.stage_changed_at::date > p.cutoff OR (c.stage='enrolled' AND c.updated_at::date > p.cutoff)))
      )
    ), totals AS (
      SELECT month, count(*)::int AS students, count(room)>0 AS has_rooms, count(years)>0 AS has_ages,
        CASE WHEN count(*) FILTER (WHERE level IN ('full','moderate','reduced')) = count(*)
          THEN round(100.0 * count(*) FILTER (WHERE level IN ('moderate','reduced')) / count(*), 1)::float8
        END AS support_pct
      FROM roster GROUP BY month HAVING bool_and(observed)
    ), rooms AS (
      SELECT month, CASE WHEN room IS NULL THEN 'Classroom unknown'
        ELSE 'Classroom ' || dense_rank() OVER (ORDER BY room) END AS label,
        count(*) AS students
      FROM roster GROUP BY month, room
    ), age_counts AS (
      SELECT month, CASE WHEN years IS NULL THEN 'Age unknown' WHEN years < 1 THEN 'Under 1'
          WHEN years < 3 THEN '1–2' WHEN years < 6 THEN '3–5' WHEN years < 9 THEN '6–8'
          WHEN years < 12 THEN '9–11' ELSE '12 and older' END AS label,
        min(years) AS youngest, count(*) AS students
      FROM roster GROUP BY month, label
    )
    SELECT p.month, t.students, NULL AS subsidized, t.support_pct AS "supportPct",
      ARRAY(SELECT json_build_object('label', r.label, 'students', r.students)
        FROM rooms r WHERE t.has_rooms AND r.month=t.month ORDER BY r.label) AS classrooms,
      ARRAY(SELECT json_build_object('label', a.label, 'students', a.students)
        FROM age_counts a WHERE t.has_ages AND a.month=t.month ORDER BY a.youngest) AS ages
    FROM periods p LEFT JOIN totals t ON p.month=t.month ORDER BY p.month`,
  [schoolKey, start, through]);
}

// One family (Matt, Dec 13 2026): its people and children, and a tab for each part of the school's relationship
// with them: admissions and enrollment, tuition and payments, financial aid, forms, messages, academics and
// donations (academics read from Transparent Classroom for TC schools). Built from the enrollment records (each child's details, forms and timeline), the tuition set in
// Enrollment, the adopted tuition plan and the school's gifts. The family's id is its first child's id.
import { useCallback, useEffect, useMemo, useState } from "react";
import { useRouter } from "next/router";
import { serverSideTranslations } from "next-i18next/serverSideTranslations";
import { Alert, Box, Chip, Skeleton, Tab, Tabs } from "@mui/material";
import { PageContainer, Card, Stack, Typography, Link, Button } from "@ui";
import useAuth from "@lib/utils/useAuth";
import { enrollmentApi, stageLabel, when, FORM_STATUSES } from "@lib/enrollment";
import { planApi } from "@lib/plan";
import { schoolYears, reenrollment } from "@lib/enrollmentOutlook";
import TcAcademics from "@components/tc/TcAcademics";
import { FAMILY_STATUS, amountFor, familiesFrom, levelLabel, money, rateFor, tuitionPlanFor } from "@lib/families";

const TABS = [
  ["overview", "Overview"],
  ["enrollment", "Admissions and enrollment"],
  ["tuition", "Tuition and payments"],
  ["aid", "Financial aid"],
  ["forms", "Forms"],
  ["messages", "Messages"],
  ["academics", "Academics"],
  ["donations", "Donations"],
];

const Section = ({ title, action, children }) => (
  <Card>
    <Stack spacing={1.5}>
      <Stack direction="row" justifyContent="space-between" alignItems="center" spacing={2}>
        <Typography variant="h4" bold>{title}</Typography>
        {action}
      </Stack>
      {children}
    </Stack>
  </Card>
);
const Line = ({ left, sub, right }) => (
  <Box sx={{ display: "flex", gap: 2, py: 1, borderTop: "1px solid #F0F0F0", "&:first-of-type": { borderTop: 0 } }}>
    <Box sx={{ flex: 1, minWidth: 0 }}>
      <Typography variant="bodyRegular">{left}</Typography>
      {sub ? <Typography variant="bodySmall" lightened>{sub}</Typography> : null}
    </Box>
    {right != null ? <Box sx={{ textAlign: "right" }}>{typeof right === "string" ? <Typography variant="bodyRegular" bold>{right}</Typography> : right}</Box> : null}
  </Box>
);
const Person = ({ g, label }) => (!g?.name ? null : (
  <Line left={`${g.name}${g.pronouns ? ` (${g.pronouns})` : ""}`} sub={[label, g.relationship, g.email, g.phone].filter(Boolean).join(" · ")}
    right={g.email ? <Link href={`mailto:${g.email}`}><Typography variant="bodySmall">Email</Typography></Link> : null} />
));

export default function Family() {
  const router = useRouter();
  const { schoolId, familyId } = router.query;
  useAuth("/login");
  const tab = TABS.some(([k]) => k === router.query.tab) ? router.query.tab : "overview";
  const setTab = (t) => router.replace({ pathname: router.pathname, query: { ...router.query, tab: t } }, undefined, { shallow: true });
  const yrs = schoolYears();
  const [board, setBoard] = useState(null);
  const [details, setDetails] = useState(null); // childId -> { child, forms, events }
  const [tuition, setTuition] = useState({});
  const [adopted, setAdopted] = useState(null);
  const [gifts, setGifts] = useState(null);
  const [error, setError] = useState(null);

  const family = useMemo(() => familiesFrom(board?.children || []).find((f) => f.children.some((c) => c.id === familyId)) || null, [board, familyId]);

  const load = useCallback(async () => {
    if (!schoolId) return;
    try { setBoard(await enrollmentApi.board(schoolId)); } catch (e) { setError(e.message); }
    planApi.adopted(schoolId).then(setAdopted, () => setAdopted({ years: [] }));
    Promise.all([yrs.now, yrs.next].map((y) => enrollmentApi.tuition(schoolId, y).catch(() => ({ schoolYear: y, tuition: [] }))))
      .then((rs) => setTuition(Object.fromEntries(rs.map((r) => [r.schoolYear, Object.fromEntries(r.tuition.map((t) => [t.childId, t]))]))));
    const fy = Number(yrs.now.slice(0, 4));
    Promise.all([fy, fy - 1].map((y) => planApi.fundraising(schoolId, y).catch(() => ({ gifts: [] }))))
      .then((rs) => setGifts(rs.flatMap((r) => r.gifts || [])));
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [schoolId]);
  useEffect(() => { load(); }, [load]);
  useEffect(() => {
    if (!family) return;
    Promise.all(family.children.map((c) => enrollmentApi.child(c.id))).then(
      (rs) => setDetails(Object.fromEntries(rs.map((r) => [r.child.id, r]))),
      (e) => setError(e.message));
  }, [family]);

  if (error) return <PageContainer title="Family"><Alert severity="error">{error}</Alert></PageContainer>;
  if (!board) return <PageContainer title="Family"><Skeleton height={300} /></PageContainer>;
  if (!family) return <PageContainer title="Family"><Alert severity="warning">This family isn't in your school's records. <Link href={`/school/${schoolId}/families`}>See all families</Link></Alert></PageContainer>;

  const kids = family.children;
  const first = details?.[kids[0].id]?.child;
  const re = reenrollment(board.children);
  const reRow = (id) => re.rows.find((r) => r.id === id);
  const tuitionRow = (year, c) => {
    const plan = tuitionPlanFor(adopted, Number(year.slice(0, 4)));
    const t = tuition[year]?.[c.id];
    const rate = rateFor(plan, c, t?.rate);
    const level = t?.level ?? "full";
    const amount = level === "custom" ? t?.annual : amountFor(plan, rate, level);
    return { t, rate, level, amount, full: rate?.annual ?? null, plan };
  };
  const billing = (year) => board.settings?.billing?.[year] || null;
  const names = [family.guardianName, family.guardian2Name].filter(Boolean).map((n) => n.toLowerCase());
  const familyGifts = (gifts || []).filter((g) => names.some((n) => (g.fromName || "").toLowerCase().includes(n) || n.includes((g.fromName || "").toLowerCase())));
  const tc = board.settings?.usesTc || board.settings?.admissions === "transparent_classroom";

  const body = {
    overview: (
      <>
        <Section title="People">
          {!details ? <Skeleton height={80} /> : (<>
            <Person g={first?.guardian1} label="Main contact" />
            <Person g={first?.guardian2} label="Parent or guardian" />
            {first?.guardian1?.address ? <Line left="Home" sub={first.guardian1.address} /> : null}
            {first?.homeLanguage ? <Line left="Language at home" sub={first.homeLanguage} /> : null}
          </>)}
        </Section>
        <Section title="Children">
          {kids.map((c) => {
            const r = reRow(c.id);
            return (
              <Line key={c.id} left={c.childName}
                sub={[c.program, c.session, stageLabel(c.stage), r?.agingOut ? "Ages out after this year" : r?.pct != null ? `${r.pct}% likely back next year` : null].filter(Boolean).join(" · ")}
                right={<Link href={`/school/${schoolId}/enrollment/${c.id}`}><Typography variant="bodySmall">Enrollment record</Typography></Link>} />
            );
          })}
        </Section>
        <Box sx={{ display: "grid", gridTemplateColumns: { xs: "1fr", md: "1fr 1fr 1fr" }, gap: 2 }}>
          <Section title={`Tuition ${yrs.now}`}>
            <Typography variant="h3" bold>{money(kids.reduce((n, c) => n + (tuitionRow(yrs.now, c).amount ?? 0), 0))}</Typography>
          </Section>
          <Section title="Forms">
            <Typography variant="h3" bold>{kids.reduce((n, c) => n + (c.formsDone || 0), 0)} of {kids.reduce((n, c) => n + (c.formsTotal || 0), 0)}</Typography>
          </Section>
          <Section title="Gifts">
            <Typography variant="h3" bold>{gifts ? money(familyGifts.reduce((n, g) => n + g.amount, 0)) : "…"}</Typography>
          </Section>
        </Box>
      </>
    ),
    enrollment: (
      <>
        {kids.map((c) => {
          const d = details?.[c.id];
          return (
            <Section key={c.id} title={c.childName} action={<Link href={`/school/${schoolId}/enrollment/${c.id}`}><Button small variant="light"><Typography variant="bodySmall" bold>Open the record</Typography></Button></Link>}>
              <Line left="Stage" right={<Chip size="small" label={stageLabel(c.stage)} />} />
              <Line left="Program and year" sub={[c.program, c.session].filter(Boolean).join(" · ") || "Not set"} />
              {d?.child?.startOn ? <Line left="Start date" sub={when(d.child.startOn)} /> : null}
              {d?.child?.heardFrom ? <Line left="Heard about the school from" sub={d.child.heardFrom} /> : null}
              {reRow(c.id) ? <Line left={`Coming back in ${yrs.next}`} sub={reRow(c.id).agingOut ? "Ages out" : reRow(c.id).pct == null ? "Not set (counted as likely)" : `${reRow(c.id).pct}% likely`} right={<Link href={`/school/${schoolId}/families?tab=students`}><Typography variant="bodySmall">Students</Typography></Link>} /> : null}
              <Typography variant="bodySmall" bold>Timeline</Typography>
              {!d ? <Skeleton height={60} /> : d.events.slice(0, 12).map((e, i) => (
                <Line key={i} left={e.detail || e.kind} sub={when(e.at)} />
              ))}
            </Section>
          );
        })}
      </>
    ),
    tuition: (
      <>
        {[yrs.now, yrs.next].map((year) => {
          const rows = kids.map((c) => ({ c, ...tuitionRow(year, c) }));
          const total = rows.reduce((n, r) => n + (r.amount ?? 0), 0);
          const b = billing(year);
          return (
            <Section key={year} title={`${year}: ${money(total)}`} action={<Link href={`/school/${schoolId}/finance/tuition?view=families`}><Typography variant="bodySmall">Set tuition</Typography></Link>}>
              {rows.map((r) => (
                <Line key={r.c.id} left={r.c.childName}
                  sub={r.t ? [r.t.rate, levelLabel(r.level)].filter(Boolean).join(" · ") : r.rate ? `Not set yet; the plan's full rate is ${money(r.full)}` : "Not set yet"}
                  right={money(r.amount)} />
              ))}
              <Typography variant="bodySmall" lightened>
                {b ? `${b.installments === 1 ? "One payment" : `${b.installments} payments`} of about ${money(total / (b.installments || 1))}${b.deposit ? `, less a ${money(b.deposit)} deposit` : ""}.` : <>The {year} billing plan isn't set yet. Set it in <Link href={`/school/${schoolId}/finance/tuition`}>Finance, Tuition</Link>.</>}
              </Typography>
            </Section>
          );
        })}
        <Section title="Payments" action={<Chip size="small" label="Stripe not connected" />}>
          <Typography variant="bodySmall">Once the school's Stripe account is connected, this family's payments, autopay and anything overdue show here.</Typography>
        </Section>
      </>
    ),
    aid: (
      <>
        {[yrs.now, yrs.next].map((year) => {
          const rows = kids.map((c) => ({ c, ...tuitionRow(year, c) }));
          const full = rows.reduce((n, r) => n + (r.full ?? r.amount ?? 0), 0);
          const pays = rows.reduce((n, r) => n + (r.amount ?? 0), 0);
          return (
            <Section key={year} title={`${year}: ${money(Math.max(0, full - pays))} in flexible tuition and aid`}>
              {rows.map((r) => (
                <Line key={r.c.id} left={r.c.childName} sub={`${levelLabel(r.level)}${r.full ? ` · full rate ${money(r.full)}` : ""}`}
                  right={r.full && r.amount != null ? `${Math.round((1 - r.amount / r.full) * 100)}% off` : "–"} />
              ))}
            </Section>
          );
        })}
        <Typography variant="bodySmall" lightened>
          The levels and discounts come from the school's tuition plan. Keep income documents and the family's application
          in the school's private files, not here.
        </Typography>
      </>
    ),
    forms: (
      <>
        {kids.map((c) => {
          const d = details?.[c.id];
          return (
            <Section key={c.id} title={c.childName} action={<Link href={`/school/${schoolId}/enrollment/${c.id}`}><Typography variant="bodySmall">Update forms</Typography></Link>}>
              {!d ? <Skeleton height={60} /> : !d.forms.length ? (
                <Typography variant="bodySmall" lightened>The forms checklist starts when the family is accepted.</Typography>
              ) : d.forms.map((f) => (
                <Line key={f.formKey} left={f.label} right={<Chip size="small" label={FORM_STATUSES.find((s) => s.value === f.status)?.label ?? f.status}
                  color={f.status === "received" ? "success" : f.status === "sent" ? "warning" : "default"} />} />
              ))}
            </Section>
          );
        })}
        <Typography variant="bodySmall" lightened>Which forms the school uses, and its document for each, are in <Link href={`/school/${schoolId}/families?tab=settings`}>Families settings, Enrollment forms</Link>.</Typography>
      </>
    ),
    messages: (
      <>
        <Section title="Write to the family" action={first?.guardian1?.email ? (
          <Link href={`mailto:${[first.guardian1.email, first?.guardian2?.email].filter(Boolean).join(",")}`}><Button small variant="contained"><Typography variant="bodySmall" bold>Email both parents</Typography></Button></Link>
        ) : null}>
          <Typography variant="bodySmall">Opens your own email. Messages sent from MyWildflower, with a shared history for everyone at the school, are coming.</Typography>
        </Section>
        <Section title="Notes and history">
          {!details ? <Skeleton height={80} /> : kids.flatMap((c) => (details[c.id]?.events || []).filter((e) => e.kind === "note").map((e) => ({ ...e, child: c.childName })))
            .sort((a, b) => String(b.at).localeCompare(String(a.at)))
            .map((e, i) => <Line key={i} left={e.detail} sub={`${when(e.at)} · ${e.child}`} />)}
          {details && !kids.some((c) => (details[c.id]?.events || []).some((e) => e.kind === "note")) ? (
            <Typography variant="bodySmall" lightened>No notes yet. Add one on a child's enrollment record.</Typography>
          ) : null}
        </Section>
      </>
    ),
    academics: (
      <>
        {kids.map((c) => (
          <Section key={c.id} title={c.childName}>
            <Line left="Program" sub={c.program || "Not set"} />
            {reRow(c.id)?.ageNow != null ? <Line left="Age" sub={`${reRow(c.id).ageNow}`} /> : null}
            {c.fromTc && c.stage === "enrolled" ? <Box sx={{ mt: 2 }}><TcAcademics childId={c.id} /></Box> : null}
          </Section>
        ))}
        {!kids.some((c) => c.fromTc && c.stage === "enrolled") ? (
          <Section title="Lessons, observations and progress reports">
            <Typography variant="bodySmall">
              {tc
                ? <>Connect your Transparent Classroom in <Link href={`/school/${schoolId}/families?tab=settings`}>Families settings</Link> and each child's observations, lessons and conference reports show here.</>
                : "Most Wildflower schools keep these in Transparent Classroom. If yours does, say so and connect it in Families settings, and they show here."}
            </Typography>
          </Section>
        ) : null}
      </>
    ),
    donations: (
      <Section title="Gifts from this family" action={<Link href={`/school/${schoolId}/plan`}><Typography variant="bodySmall">Fundraising</Typography></Link>}>
        {!gifts ? <Skeleton height={60} /> : familyGifts.length ? familyGifts.map((g) => (
          <Line key={g.id} left={g.fromName} sub={[when(g.receivedOn), g.campaign, g.restricted ? `Restricted: ${g.restriction}` : null].filter(Boolean).join(" · ")} right={money(g.amount)} />
        )) : <Typography variant="bodySmall" lightened>No gifts recorded under this family's names this year or last.</Typography>}
      </Section>
    ),
  };

  return (
    <PageContainer title={family.name}>
      <Stack spacing={3}>
        <Link href={`/school/${schoolId}/families`}><Typography variant="bodySmall">← All families</Typography></Link>
        <Stack direction="row" spacing={2} alignItems="center" flexWrap="wrap" useFlexGap>
          <Typography variant="h3" bold>{family.name}{family.guardian2Name ? ` and ${family.guardian2Name}` : ""}</Typography>
          <Chip size="small" label={FAMILY_STATUS[family.status].label} color={FAMILY_STATUS[family.status].color} />
        </Stack>
        <Typography variant="bodySmall" lightened>{kids.map((c) => c.childName).join(", ")}</Typography>
        <Tabs value={tab} onChange={(_, t) => setTab(t)} variant="scrollable" scrollButtons="auto" sx={{ borderBottom: "1px solid #E5E5E5" }}>
          {TABS.map(([k, l]) => <Tab key={k} value={k} label={l} />)}
        </Tabs>
        {body[tab]}
      </Stack>
    </PageContainer>
  );
}

export async function getServerSideProps({ locale }) {
  return { props: { ...(await serverSideTranslations(locale, ["common"])) } };
}

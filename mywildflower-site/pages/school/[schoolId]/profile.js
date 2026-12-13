// The school profile (Matt, Dec 13 2026): the founding decisions a school makes during the Startup Journey's planning
// (kind of school, program and ages, size, hours and care options, ratios, pay, tuition, space), from Wildflower's
// Budget Planning Exercises. They are answered once and change only when the school reconsiders one. The annual plan
// starts its first draft from them; later years start from the plan adopted the year before, and a change such as adding
// summer care is tried as a scenario in the plan. Answers save as you type.
//
// The answers are school facts, kept in Field Guide when the school is linked there: working while they are worked out,
// decided once settled (usually at the end of the Planning Advice Process), ratified when the board approves them.
import { useCallback, useEffect, useRef, useState } from "react";
import { useRouter } from "next/router";
import { serverSideTranslations } from "next-i18next/serverSideTranslations";
import { Alert, Box, Chip, Skeleton } from "@mui/material";
import { PageContainer, Stack, Typography, Button, Link } from "@ui";
import useSchool from "@hooks/useSchool";
import useAuth from "@lib/utils/useAuth";
import { planApi, money } from "@lib/plan";
import { Panel } from "@components/plan/PlanParts";
import Question from "@components/plan/ProfileQuestion";

export default function SchoolProfile() {
  const router = useRouter();
  const { schoolId } = router.query;
  useAuth("/login");
  const { data: school } = useSchool(schoolId);
  const schoolName = school?.data?.attributes?.name;
  const [d, setD] = useState(null);
  const [adopted, setAdopted] = useState(null);
  const [answers, setAnswers] = useState({});
  const [section, setSection] = useState("enrollment");
  const [saving, setSaving] = useState("");
  const [error, setError] = useState(null);
  const timer = useRef(null);

  const load = useCallback(async () => {
    if (!schoolId) return;
    try {
      const [r, a] = await Promise.all([planApi.exercises(schoolId), planApi.adopted(schoolId).catch(() => null)]);
      setD(r); setAnswers(r.answers || {}); setAdopted(a);
    } catch (e) { setError(e.message); }
  }, [schoolId]);
  useEffect(() => { load(); }, [load]);
  useEffect(() => () => clearTimeout(timer.current), []);

  const set = (id, value) => {
    const next = { ...answers, [id]: value };
    setAnswers(next);
    setSaving("Changes not saved yet…");
    clearTimeout(timer.current);
    timer.current = setTimeout(async () => {
      setSaving("Saving…");
      try {
        const r = await planApi.saveExercises(schoolId, { answers: next, schoolName });
        setD((x) => ({ ...x, preview: r.preview, indoorSquareFeet: r.indoorSquareFeet, fieldGuide: r.fieldGuide }));
        setSaving(r.fieldGuide?.saved ? "Saved in Field Guide" : "Saved");
      }
      catch (e) { setSaving(""); setError(`Not saved: ${e.message}`); }
    }, 900);
  };

  const decide = async () => {
    const n = d?.fieldGuide?.toDecide || 0;
    if (!window.confirm(`Mark ${n === 1 ? "this answer" : `these ${n} answers`} decided? Decided answers are treated as final for now; you can still change one later, and the change will wait to be decided in the same way.`)) return;
    try { const r = await planApi.decideExercises(schoolId, {}); setD(r); setAnswers(r.answers || {}); setSaving(`${r.settled} marked decided`); }
    catch (e) { setError(e.message); }
  };

  const draft = async () => {
    try {
      const first = Number(answers.firstYear);
      const v = await planApi.create({ schoolKey: schoolId, schoolName, from: "exercises", fiscalYear: Number.isInteger(first) && first > 2000 ? first : undefined });
      router.push(`/school/${schoolId}/plan/${v.id}`);
    } catch (e) { setError(e.message); }
  };

  const latest = adopted?.years?.find((y) => y.plan || y.tuition) || null;
  const intro = (
    <Stack spacing={1}>
      <Typography variant="h2">School profile</Typography>
      <Typography variant="bodyRegular" lightened>
        The decisions that make your school what it is: your program and ages, size, hours and care options, ratios, pay,
        tuition and space. You work them out during the Startup Journey&apos;s planning, and they stay the same from year to
        year unless you decide to reconsider one. The annual plan starts from them.
      </Typography>
    </Stack>
  );

  if (!d) return <PageContainer title="School profile"><Stack spacing={3}>{intro}{error ? <Alert severity="error">{error}</Alert> : <Skeleton height={300} />}</Stack></PageContainer>;
  const kind = String(answers.kind || "").toLowerCase() === "charter" ? "charter" : "independent";
  const s = d.sections.find((x) => x.key === section) || d.sections[0];
  const p = d.preview;

  return (
    <PageContainer title="School profile">
      <Stack spacing={3}>
        {intro}
        {error ? <Alert severity="error" onClose={() => setError(null)}>{error}</Alert> : null}

        {latest ? (
          <Panel title={`Now, from your adopted plan for ${latest.fiscalLabel}`}
            intro="What your board adopted most recently. Reconsidering something, such as adding summer care or another classroom? Try it as a scenario in the annual plan; once it is adopted, update the answers below to match."
            action={<Link href={`/school/${schoolId}/plan`}><Button small variant="light"><Typography variant="bodySmall" bold>Open the annual plan</Typography></Button></Link>}>
            <Stack spacing={0.75}>
              {latest.plan?.programs?.length ? (
                <Typography variant="bodyRegular">
                  {latest.plan.programs.map((pr) => `${pr.name || "Program"}: ${pr.seats} seats, ${pr.students} enrolled`).join(" · ")}
                </Typography>
              ) : null}
              {latest.tuition?.rates?.length ? (
                <Typography variant="bodyRegular">
                  Tuition: {latest.tuition.rates.map((r) => `${[r.program, r.option].filter(Boolean).join(", ")} ${money(r.annual)}`).join(" · ")}
                </Typography>
              ) : null}
            </Stack>
          </Panel>
        ) : null}

        <FieldGuideStatus fg={d.fieldGuide} onDecide={decide} />

        <Box sx={{ display: "flex", gap: 1, flexWrap: "wrap", alignItems: "center" }}>
          {d.sections.map((x) => <Chip key={x.key} label={x.title} clickable color={x.key === section ? "primary" : "default"} variant={x.key === section ? "filled" : "outlined"} onClick={() => setSection(x.key)} />)}
          <Box sx={{ ml: "auto" }}><Typography variant="bodySmall" lightened>{saving}</Typography></Box>
        </Box>
        <Panel title={s.title} intro={s.intro}>
          <Stack spacing={2.5}>
            {s.questions.filter((q) => !q.only || q.only === kind).map((q) => <Question key={q.id} q={q} value={answers[q.id]} fact={d.fieldGuide?.facts?.[q.id]} onChange={(v) => set(q.id, v)} />)}
            {s.key === "facilities" && d.indoorSquareFeet ? <Typography variant="bodySmall">You need about {d.indoorSquareFeet.toLocaleString("en-US")} square feet indoors, counting a quarter more for space licensing doesn&apos;t count.</Typography> : null}
          </Stack>
        </Panel>
        {latest ? null : (
          <Panel title="Your first year, from these answers" action={<Button small onClick={draft}><Typography variant="bodySmall" bold light>Make my first annual plan</Typography></Button>}>
            <Typography variant="bodyRegular">
              {p.students} students · income {money(p.totalIncome)} · expenses {money(p.totalExpenses)} · net <b style={{ color: p.net < 0 ? "#C2410C" : "#007E77" }}>{money(p.net)}</b>
            </Typography>
            <Box sx={{ mt: 1 }}><Typography variant="bodySmall" lightened>The draft opens in the annual plan, where you can change anything and check staffing against your state&apos;s ratios.</Typography></Box>
          </Panel>
        )}
      </Stack>
    </PageContainer>
  );
}

/** Where the answers stand in Field Guide, and the step that settles them. */
function FieldGuideStatus({ fg, onDecide }) {
  if (!fg || !fg.connected) return null;
  if (fg.message) return <Alert severity="warning">{fg.message}</Alert>;
  if (!fg.linked) {
    return <Typography variant="bodySmall" lightened>These answers are saved in MyWildflower. Once your school is linked to its record in Field Guide, they are kept there too.</Typography>;
  }
  if (!fg.saved) return null;
  if (!fg.toDecide) return <Typography variant="bodySmall" lightened>Your answers are kept in Field Guide, Wildflower&apos;s record of schools. Everything here is decided.</Typography>;
  return (
    <Panel title={`${fg.toDecide} ${fg.toDecide === 1 ? "answer is" : "answers are"} still being worked out`}
      intro="Your answers are kept in Field Guide, Wildflower's record of schools. When you have settled them, usually at the end of your Planning Advice Process, mark them decided. Your board ratifies them later."
      action={<Button small onClick={onDecide}><Typography variant="bodySmall" bold light>Mark decided</Typography></Button>}>
      {null}
    </Panel>
  );
}

export async function getServerSideProps({ locale }) {
  return { props: { ...(await serverSideTranslations(locale, ["common"])) } };
}

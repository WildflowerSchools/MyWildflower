// The former startup URL remains the entry point for every school. Trials stay
// in this page's memory. Only a reviewed main plan can publish working facts.
import { useCallback, useEffect, useReducer, useState } from "react";
import { useRouter } from "next/router";
import { serverSideTranslations } from "next-i18next/serverSideTranslations";
import { Alert, Box, Button, Skeleton, Stack, Typography } from "@mui/material";
import useSchool from "@hooks/useSchool";
import useAuth from "@lib/utils/useAuth";
import { planApi } from "@lib/plan";
import { Panel, PlanFrame } from "@components/plan/PlanParts";
import { Action, Note } from "@components/plan/AssumptionsFields";
import FacilityDraft from "@components/plan/FacilityDraft";
import { VisionRooms, Enrollment } from "@components/plan/Classrooms";
import { Assumptions } from "@components/plan/Assumptions";
import { CashPath } from "@components/plan/CashPath";
import { BudgetStartingPoint } from "@components/plan/BudgetStartingPoint";
import { FiveYears, PlanGuide } from "@components/plan/PlanOutlook";
import { Journey, MainReview } from "@components/plan/PlanReview";

const links = { facilities: "space", compensation: "pay", schedule: "journey", revenue: "tuition", startup: "journey", enrollment: "enrollment", costs: "costs" };
const empty = { past: [], current: null, future: [] };
function trial(history, action) {
  const { past, current, future } = history;
  if (action.reset) return empty;
  if (action.undo) return past.length ? { past: past.slice(0, -1), current: past[past.length - 1], future: [current, ...future] } : history;
  if (action.redo) return future.length ? { past: [...past, current], current: future[0], future: future.slice(1) } : history;
  const vision = current?.vision || action.base;
  const overrides = Array.from(new Set([...vision.overrides, ...Object.keys(action.patch || {})]));
  const next = { vision: { ...vision, ...action.patch, overrides }, answers: { ...current?.answers, ...action.answers } };
  return { past: [...past.slice(-39), current], current: next, future: [] };
}

function useLeaveWarning(router, dirty) {
  useEffect(() => {
    if (!dirty) return;
    const beforeUnload = event => { event.preventDefault(); event.returnValue = ""; };
    const navigate = url => {
      if (url.split(/[?#]/)[0] === window.location.pathname) return;
      if (!window.confirm("Leave Planning and discard this trial? Set it as your main plan to keep it.")) {
        router.events.emit("routeChangeError", new Error("Cancelled"), url, { shallow: false });
        const error = new Error("Planning trial still open");
        error.cancelled = true;
        throw error;
      }
    };
    window.addEventListener("beforeunload", beforeUnload);
    router.events.on("routeChangeStart", navigate);
    return () => {
      window.removeEventListener("beforeunload", beforeUnload);
      router.events.off("routeChangeStart", navigate);
    };
  }, [router.events, dirty]);
}

export default function Planning() {
  const router = useRouter();
  const { schoolId, view, step } = router.query;
  useAuth("/login");
  const { data: school } = useSchool(schoolId);
  const tab = view === "year" ? "year" : "profile";
  return <PlanFrame schoolId={schoolId} tab={tab}>
    {schoolId && <Workspace key={schoolId} schoolId={schoolId} school={school?.data?.attributes} step={step} yearView={tab === "year"} />}
  </PlanFrame>;
}

function Workspace({ schoolId, school, step, yearView }) {
  const router = useRouter();
  const [base, setBase] = useState(null);
  const [adopted, setAdopted] = useState([]);
  const [history, edit] = useReducer(trial, empty);
  const [calculated, setCalculated] = useState(null);
  const [saving, setSaving] = useState(false);
  const [review, setReview] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [section, setSection] = useState(null);
  const current = history.current;
  const result = current && calculated ? calculated.result : base;
  const waiting = !!current && calculated?.draft !== current;
  useLeaveWarning(router, !!current || saving);

  function accept(data) {
    setBase(data);
    edit({ reset: true });
    setCalculated(null);
    setError("");
    setReview(false);
  }
  const load = useCallback(async () => {
    setError("");
    try { accept(await planApi.vision(schoolId)); }
    catch (e) { setError(e.message); }
  }, [schoolId]);
  useEffect(() => {
    load();
    planApi.adopted(schoolId).then(data => setAdopted(data.years || []), () => setAdopted([]));
  }, [schoolId, load]);

  const reveal = useCallback(id => {
    setSection(id);
    if (id) requestAnimationFrame(() => document.getElementById("plan-" + id)?.scrollIntoView({ block: "nearest" }));
  }, []);
  const loaded = !!base;
  useEffect(() => {
    if (loaded && step && links[step] && !yearView) reveal(links[step]);
  }, [step, loaded, yearView, reveal]);

  useEffect(() => {
    if (!current) return;
    let active = true;
    const timer = setTimeout(async () => {
      try {
        const response = await planApi.preview(schoolId, { ...current, expectedUpdatedAt: base.updatedAt, sourceToken: base.sourceToken });
        if (active) setCalculated({ draft: current, result: response });
      } catch (e) { if (active) setError(e.message); }
    }, 250);
    return () => { active = false; clearTimeout(timer); };
  }, [schoolId, current, base]);

  if (!base) return error ? <Alert severity="error" action={<Button onClick={load}>Retry</Button>}>{error}</Alert> : <Skeleton height={270} />;
  const modify = change => {
    if (saving || !base.canPublish) return;
    setNotice(""); setError("");
    edit({ ...change, base: base.vision });
  };
  const fg = base.fieldGuide;
  const vision = current?.vision || base.vision;
  const dirty = !!current;
  const disabled = !base.canPublish || saving;
  const live = base.stage === "open" || school?.currentPhase === "startup";
  const props = {
    schoolId, vision, live, disabled, plan: result.plan, cash: result.cash, paths: result.paths,
    answers: { ...result.answers, ...current?.answers }, facilityDraft: base.facilityDraft,
    openSection: section, onSection: reveal,
    onChange: patch => modify({ patch }),
    onAnswers: answers => {
      const patch = {};
      if (answers.localTuition !== undefined) {
        patch.comparables = (answers.localTuition || []).map(row => Number(String(row[2] ?? "").replace(/[$,]/g, "")))
          .filter(n => n > 0 && n <= 100000000).slice(0, 8);
      }
      if (answers.firstDayOfSchool && !vision.overrides.includes("cash")) {
        patch.cash = { ...vision.cash, serviceStartMonth: Number(answers.firstDayOfSchool.slice(5, 7)) };
      }
      modify({ answers, patch });
    },
  };
  async function publish() {
    if (disabled || waiting) return;
    setSaving(true); setError("");
    try {
      const saved = await planApi.setMain(schoolId, {
        vision, answers: current?.answers || {}, expectedUpdatedAt: base.updatedAt, confirm: true,
        sourceToken: base.sourceToken, reviewToken: result.reviewToken, schoolName: school?.name,
      });
      accept(saved);
      setNotice(saved.fieldGuide?.pending?.length ? "Main plan saved in MyWildflower. Some answers are waiting for Field Guide." : "Main plan saved.");
    } catch (e) { setError(e.message); }
    finally { setSaving(false); }
  }
  async function decide() {
    if (!window.confirm(`Mark all ${fg.toDecide} working school answers decided in Field Guide?`)) return;
    setSaving(true); setError("");
    try {
      const data = await planApi.decideExercises(schoolId, { confirm: true, sourceToken: base.sourceToken });
      await load();
      setNotice(`${data.settled} answers marked decided.`);
    } catch (e) { setError(e.message); }
    finally { setSaving(false); }
  }
  const labels = new Map(base.sections.flatMap(s => s.questions.map(q => [q.id, q.label])));
  const annual = `/school/${schoolId}/plan?year=${vision.firstYear}`;
  return <Stack spacing={2} sx={{ minWidth: 0 }}>
    <Box sx={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 1, flexWrap: "wrap" }}>
      <Typography role="status" variant="body2" color="text.secondary">
        {waiting ? error ? "Last available estimate" : "Updating estimates…" : dirty ? "Trial · changes stay on this page" :
          !base.canPublish ? "View only" : base.hasMain ? "Main plan" : "Starting estimates · review before saving"}
      </Typography>
      {base.canPublish && <Box sx={{ display: "flex", alignItems: "center", gap: .5, flexWrap: "wrap" }}>
        {(dirty || history.future.length > 0) && <>
          <Action disabled={saving || !history.past.length} onClick={() => modify({ undo: true })}>Undo</Action>
          <Action disabled={saving || !history.future.length} onClick={() => modify({ redo: true })}>Redo</Action>
          <Action disabled={!dirty || saving} onClick={() => modify({ reset: true })}>Reset trial</Action>
        </>}
        {(dirty || !base.hasMain || fg?.pending?.length > 0) &&
          <Button variant="contained" disabled={waiting || saving} onClick={() => { setError(""); setReview(true); }}
            sx={{ textTransform: "none", bgcolor: "#007E77", borderRadius: 5, px: 2.5, boxShadow: "none" }}>Review main plan</Button>}
      </Box>}
    </Box>
    {error && !review && <Alert severity="error" action={<Button onClick={() => {
      if (!dirty || window.confirm("Discard the trial and reload the latest main plan?")) load();
    }}>Reload</Button>}>{error}</Alert>}
    {notice && <Alert severity="success" onClose={() => setNotice("")}>{notice}</Alert>}
    {!!fg?.conflicts?.length && <Alert severity="warning">Changed in Field Guide · {fg.conflicts.map(k => labels.get(k) || k).join(" · ")}. Review before sharing again.</Alert>}
    {fg?.message && <Note warning>{fg.message}</Note>}
    {base.facilityDraft && <FacilityDraft key={base.facilityDraft.appliedAt} draft={base.facilityDraft} schoolId={schoolId}
      canRestore={base.canRestoreSpace && !disabled} plan={result.plan} answers={props.answers}
      indoorSquareFeet={result.indoorSquareFeet} unsaved={dirty || saving} />}
    {yearView ? <>
      <Panel title={`Year 1 · ${result.plan.years[0].label}`}>
        <Note>Review when money arrives and when bills come due. The detailed budget starts from the saved main plan.</Note>
        <Button href={annual} disabled={dirty || saving} sx={{ textTransform: "none" }}>Open budgets and scenarios for this year →</Button>
        {dirty && <Note>Save or reset this trial before opening annual budgets.</Note>}
      </Panel>
      <Panel title="Monthly cash"><CashPath {...props} standalone /></Panel>
    </> : <>
      <Box sx={{ display: "grid", alignItems: "start", gap: 2, gridTemplateColumns: { xs: "minmax(0,1fr)", lg: "minmax(0,1fr) minmax(245px,27%)" } }}>
        <Stack spacing={1.25} sx={{ minWidth: 0 }}>
          <VisionRooms {...props} />
          <Typography component="h2" variant="subtitle1" fontWeight={600} sx={{ pt: 1 }}>Year 5 estimates</Typography>
          <Enrollment {...props} />
          <Assumptions {...props} />
          <CashPath {...props} />
        </Stack>
        <Stack spacing={1.5}>
          <PlanGuide {...props} baseline={dirty ? base : null} />
          <BudgetStartingPoint {...props} adopted={adopted} disabled={disabled || waiting} />
        </Stack>
      </Box>
      <FiveYears {...props} adopted={adopted} />
      <Journey {...props} result={result} step={step} decide={disabled || dirty ? null : decide} />
    </>}
    {review && <MainReview original={base} result={result} saving={saving} error={error} close={() => setReview(false)} confirm={publish} />}
  </Stack>;
}

export async function getServerSideProps({ locale }) {
  return { props: { ...(await serverSideTranslations(locale, ["common"])) } };
}

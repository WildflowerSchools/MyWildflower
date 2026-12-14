// Tuition billing and collection (Matt, Dec 13-14 2026), in five parts:
//   Family tuition: what each family pays, against the adopted tuition plan (moved here from Enrollment).
//   Next year's class: returners plus the weighted admissions pipeline, the number tuition is planned on.
//   Tuition plan: how the year is billed (number of payments, due dates, deposit, late fee, sibling discount), saved
//     per school year, with the schedule it makes and what it adds up to from each family's tuition.
//   Collections: what Stripe collected month by month, failed payments, open invoices, payouts (sample numbers until the
//     school's Stripe is connected).
//   Set-up: the year's tuition scales (from the adopted tuition plan) and the connection to Stripe (a read-only key the
//     school makes, or "Sign in with Stripe" once Wildflower's Stripe extension is set up).
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/router";
import { serverSideTranslations } from "next-i18next/serverSideTranslations";
import { Alert, Box, Chip, FormControlLabel, MenuItem, Skeleton, Switch, Tab, Tabs, TextField, ToggleButton, ToggleButtonGroup } from "@mui/material";
import { Typography, Button, Link } from "@ui";
import FinanceFrame, { Panel, Bar, Row } from "@components/finance/FinanceFrame";
import { MORE, money } from "@lib/financeSample";
import { useFinance, shortDay, ago } from "@lib/finance";
import { enrollmentApi } from "@lib/enrollment";
import { planApi } from "@lib/plan";
import { DEFAULT_WEIGHTS, projectedClass, schoolYears, seatsFrom } from "@lib/enrollmentOutlook";
import TuitionTab from "@components/enrollment/TuitionTab";
import ProjectedTab from "@components/enrollment/ProjectedTab";
import { amountFor, payingChildren, rateFor, tuitionPlanFor } from "@lib/families";

const DEFAULT_BILLING = { installments: 10, firstDue: "", dueDay: 1, deposit: 0, lateFee: 0, lateAfterDays: 10, siblingPct: 0, autopay: true };

/** The due dates a billing plan makes, from its first due date (or August 1 of the year). */
function schedule(b, startYear) {
  const n = Number(b.installments) || 1;
  const first = b.firstDue ? new Date(`${b.firstDue}T12:00:00`) : new Date(startYear, n === 12 ? 6 : 7, Number(b.dueDay) || 1);
  const out = [];
  for (let i = 0; i < n; i++) {
    const step = n === 2 ? 5 : 1; // two payments: fall and winter
    const d = new Date(first.getFullYear(), first.getMonth() + i * step, i === 0 ? first.getDate() : Number(b.dueDay) || 1);
    out.push(d);
  }
  return out;
}

function PlanView({ schoolId }) {
  const yrs = schoolYears();
  const [which, setWhich] = useState("next");
  const year = which === "now" ? yrs.now : yrs.next;
  const startYear = Number(year.slice(0, 4));
  const [board, setBoard] = useState(null);
  const [adopted, setAdopted] = useState(null);
  const [tuition, setTuition] = useState(null);
  const [b, setB] = useState(null);
  const [error, setError] = useState(null);
  const [saved, setSaved] = useState("");

  const load = useCallback(async () => {
    try {
      const [bd, ad, t] = await Promise.all([enrollmentApi.board(schoolId), planApi.adopted(schoolId).catch(() => ({ years: [] })), enrollmentApi.tuition(schoolId, year)]);
      setBoard(bd); setAdopted(ad); setTuition(Object.fromEntries(t.tuition.map((x) => [x.childId, x])));
      setB({ ...DEFAULT_BILLING, ...(bd.settings?.billing?.[year] || {}) });
    } catch (e) { setError(e.message); }
  }, [schoolId, year]);
  useEffect(() => { setB(null); load(); }, [load]);

  const plan = tuitionPlanFor(adopted, startYear);
  const total = useMemo(() => {
    if (!board || !tuition) return null;
    return payingChildren(board.children, which).reduce((n, c) => {
      const t = tuition[c.id];
      const amt = t ? (t.level === "custom" ? t.annual : amountFor(plan, rateFor(plan, c, t.rate), t.level)) : amountFor(plan, rateFor(plan, c), "full");
      return n + (amt ?? 0) * (which === "next" ? c.expected ?? 1 : 1);
    }, 0);
  }, [board, tuition, plan, which]);

  const save = async () => {
    setSaved("Saving…");
    try { await enrollmentApi.saveBilling(schoolId, { ...b, schoolYear: year, firstDue: b.firstDue || null }); setSaved("Saved"); }
    catch (e) { setSaved(""); setError(e.message); }
  };
  const set = (k) => (e) => { setSaved(""); setB({ ...b, [k]: e.target.type === "checkbox" ? e.target.checked : e.target.value }); };

  if (!b) return error ? <Alert severity="error">{error}</Alert> : <Skeleton height={240} />;
  const dates = schedule(b, startYear);
  const per = total != null ? (total - 0) / dates.length : null;
  return (
    <>
      {error ? <Alert severity="error" onClose={() => setError(null)}>{error}</Alert> : null}
      <ToggleButtonGroup size="small" exclusive value={which} onChange={(_, v) => v && setWhich(v)}>
        <ToggleButton value="now">This year ({yrs.now})</ToggleButton>
        <ToggleButton value="next">Next year ({yrs.next})</ToggleButton>
      </ToggleButtonGroup>
      <Box sx={{ display: "grid", gridTemplateColumns: { xs: "1fr", md: "3fr 2fr" }, gap: 2 }}>
        <Panel title={`How ${year} tuition is billed`} action={<Typography variant="bodySmall" lightened>{saved}</Typography>}>
          <Box sx={{ display: "grid", gridTemplateColumns: { xs: "1fr", sm: "1fr 1fr" }, gap: 2, pt: 1 }}>
            <TextField select size="small" label="Payments" value={b.installments} onChange={set("installments")}>
              <MenuItem value={1}>1, in full</MenuItem>
              <MenuItem value={2}>2, fall and winter</MenuItem>
              <MenuItem value={10}>10, monthly August to May</MenuItem>
              <MenuItem value={12}>12, monthly July to June</MenuItem>
            </TextField>
            <TextField size="small" type="date" label="First payment due" InputLabelProps={{ shrink: true }} value={b.firstDue || ""} onChange={set("firstDue")} />
            <TextField size="small" type="number" label="Day of the month due" inputProps={{ min: 1, max: 28 }} value={b.dueDay} onChange={set("dueDay")} />
            <TextField size="small" type="number" label="Deposit to hold a place ($)" inputProps={{ min: 0, step: 50 }} value={b.deposit} onChange={set("deposit")} />
            <TextField size="small" type="number" label="Late fee ($)" inputProps={{ min: 0, step: 5 }} value={b.lateFee} onChange={set("lateFee")} />
            <TextField size="small" type="number" label="Late after (days)" inputProps={{ min: 0, max: 60 }} value={b.lateAfterDays} onChange={set("lateAfterDays")} />
            <TextField size="small" type="number" label="Sibling discount (%)" inputProps={{ min: 0, max: 100 }} value={b.siblingPct} onChange={set("siblingPct")} />
            <FormControlLabel control={<Switch checked={b.autopay !== false} onChange={set("autopay")} />} label={<Typography variant="bodySmall">Ask families to set up autopay</Typography>} />
          </Box>
          <Box sx={{ mt: 2 }}><Button small variant="contained" onClick={save}>Save the {year} tuition plan</Button></Box>
        </Panel>
        <Panel title="What it adds up to">
          <Typography variant="h2">{total == null ? "…" : money(total)}</Typography>
          <Typography variant="bodySmall" lightened>
            Tuition from families for {year}, from <Link href={`/school/${schoolId}/finance/tuition?view=families`}>Family tuition</Link>
            {which === "next" ? " (returners weighted by how likely they are)" : ""}.
          </Typography>
          <Box sx={{ mt: 1.5 }}>
            {dates.map((d, i) => (
              <Row key={i} left={d.toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" })} sub={i === 0 && Number(b.deposit) ? `Less the ${money(b.deposit)} deposit` : undefined} right={per == null ? "" : money(per)} />
            ))}
          </Box>
        </Panel>
      </Box>
    </>
  );
}

/** The school's enrollment board and adopted plans, for the family tuition and next year's class views. */
function useBoard(schoolId) {
  const [board, setBoard] = useState(null);
  const [adopted, setAdopted] = useState(null);
  const [error, setError] = useState(null);
  useEffect(() => {
    enrollmentApi.board(schoolId).then(setBoard, (e) => setError(e.message));
    planApi.adopted(schoolId).then(setAdopted, () => setAdopted({ years: [] }));
  }, [schoolId]);
  return { board, adopted, error };
}

function FamiliesView({ schoolId }) {
  const { board, adopted, error } = useBoard(schoolId);
  if (error) return <Alert severity="error">{error}</Alert>;
  if (!board || !adopted) return <Skeleton height={240} />;
  return <TuitionTab schoolId={schoolId} kids={board.children} adopted={adopted} />;
}

function ProjectedView({ schoolId }) {
  const { board, adopted, error } = useBoard(schoolId);
  const [weights, setWeights] = useState(null);
  const [saving, setSaving] = useState("");
  const [saveError, setSaveError] = useState(null);
  const timer = useRef(null);
  useEffect(() => { if (board) setWeights({ ...DEFAULT_WEIGHTS, ...(board.settings?.stageWeights || {}) }); }, [board]);
  useEffect(() => () => clearTimeout(timer.current), []);
  if (error) return <Alert severity="error">{error}</Alert>;
  if (!board || !weights) return <Skeleton height={240} />;
  const setWeight = (key, value) => {
    const v = value === "" ? 0 : Math.max(0, Math.min(100, Number(value)));
    const next = { ...weights, [key]: Number.isFinite(v) ? v : 0 };
    setWeights(next); setSaving("Not saved yet…");
    clearTimeout(timer.current);
    timer.current = setTimeout(async () => {
      try { await enrollmentApi.saveWeights(schoolId, next); setSaving("Saved"); } catch (e) { setSaving(""); setSaveError(e.message); }
    }, 700);
  };
  return (
    <>
      {saveError ? <Alert severity="error" onClose={() => setSaveError(null)}>{saveError}</Alert> : null}
      <ProjectedTab schoolId={schoolId} projection={projectedClass(board.children, weights)} seats={seatsFrom(adopted, schoolYears().nextFallYear)} onWeight={setWeight} saving={saving} />
    </>
  );
}

function StripeCollections({ st }) {
  const max = Math.max(1, ...st.months.map((m) => m.collected + m.failed));
  const behind = st.openInvoices.filter((i) => i.daysLate > 0);
  return (
    <>
      <Typography variant="bodySmall" lightened>
        From Stripe{st.account.name ? ` (${st.account.name})` : ""}{st.account.mode === "test" ? ", test mode" : ""}, read {ago(st.readAt)}.
      </Typography>
      <Box sx={{ display: "grid", gridTemplateColumns: { xs: "1fr", md: "repeat(3, minmax(0,1fr))" }, gap: 2 }}>
        <Panel title={`${st.month.label}, collected`}>
          <Typography variant="h2">{money(st.month.collected)}</Typography>
          <Typography variant="bodySmall" lightened>{st.month.payments} payments{st.month.failed ? ` · ${money(st.month.failed)} failed` : ""}</Typography>
        </Panel>
        <Panel title="Behind">
          <Typography variant="h2">{money(behind.reduce((n, i) => n + i.amount, 0))}</Typography>
          <Typography variant="bodySmall" lightened>{behind.length} open invoices past due</Typography>
        </Panel>
        <Panel title="On autopay">
          <Typography variant="h2">{st.autopay.subscriptions}</Typography>
          <Typography variant="bodySmall" lightened>active subscriptions in Stripe</Typography>
        </Panel>
      </Box>
      <Panel title="Collected, month by month">
        {st.months.map((m) => (
          <Box key={m.key} sx={{ display: "grid", gridTemplateColumns: "48px 1fr 190px", gap: 2, alignItems: "center", py: 0.75 }}>
            <Typography variant="bodySmall">{m.label}</Typography>
            <Box sx={{ position: "relative", height: 12, bgcolor: "#EEF2F1", borderRadius: 6, width: `${((m.collected + m.failed) / max) * 100}%`, minWidth: 4 }}>
              <Box sx={{ position: "absolute", inset: 0, width: `${(m.collected / Math.max(1, m.collected + m.failed)) * 100}%`, bgcolor: "#F2A93B", borderRadius: 6 }} />
            </Box>
            <Typography variant="bodySmall" lightened>{money(m.collected)}{m.failed ? ` · ${money(m.failed)} failed` : ""}</Typography>
          </Box>
        ))}
      </Panel>
      <Box sx={{ display: "grid", gridTemplateColumns: { xs: "1fr", md: "1fr 1fr" }, gap: 2 }}>
        <Panel title="Failed payments, last 45 days">
          {st.failed.length ? st.failed.map((f, i) => <Row key={i} left={f.who} sub={`${shortDay(f.date)}${f.reason ? ` · ${f.reason}` : ""}`} right={money(f.amount)} />)
            : <Typography variant="bodySmall" lightened>None.</Typography>}
          {behind.length ? (
            <Box sx={{ mt: 1.5 }}>
              <Typography variant="bodySmall" bold>Open invoices past due</Typography>
              {behind.map((i) => <Row key={i.id} left={i.who} sub={`${i.daysLate} days late`} right={money(i.amount)} />)}
            </Box>
          ) : null}
        </Panel>
        <Panel title="Payouts to the bank">
          <Typography variant="bodySmall" lightened>Available {money(st.balance.available)} · on its way {money(st.balance.pending)}</Typography>
          {st.payouts.map((p) => <Row key={p.id} left={p.status === "paid" ? "Paid out" : p.status === "in_transit" ? "On its way" : p.status} sub={`Arrives ${shortDay(p.arrives)}`} right={money(p.amount)} />)}
        </Panel>
      </Box>
      <Typography variant="bodySmall" lightened>
        Read only: charge families, change plans and send receipts in Stripe (or Transparent Classroom, if it bills for you).
      </Typography>
    </>
  );
}

function Collections({ fin }) {
  if (fin.loading) return <Skeleton height={300} />;
  if (fin.stripe) return <StripeCollections st={fin.stripe} />;
  const C = MORE.collections;
  const late = C.late.reduce((n, l) => n + l.amount, 0);
  const max = Math.max(...C.byMonth.map((m) => m.billed));
  return (
    <>
      <Alert severity="info">Preview with sample numbers. Once Stripe is connected in Set-up, payments and who is behind come from it.</Alert>
      <Box sx={{ display: "grid", gridTemplateColumns: { xs: "1fr", md: "repeat(3, minmax(0,1fr))" }, gap: 2 }}>
        <Panel title={`${C.month} collected`}>
          <Typography variant="h2">{money(C.collected)}</Typography>
          <Typography variant="bodySmall" lightened>of {money(C.billed)} billed to {C.families} families</Typography>
          <Bar value={C.collected} max={C.billed} />
        </Panel>
        <Panel title="Behind"><Typography variant="h2">{money(late)}</Typography><Typography variant="bodySmall" lightened>{C.late.length} families</Typography></Panel>
        <Panel title="On autopay"><Typography variant="h2">{C.autopay} of {C.families}</Typography><Typography variant="bodySmall" lightened>Stripe retries failed cards on its own</Typography></Panel>
      </Box>
      <Panel title="Billed and collected, month by month">
        {C.byMonth.map((m) => (
          <Box key={m.m} sx={{ display: "grid", gridTemplateColumns: "48px 1fr 150px", gap: 2, alignItems: "center", py: 0.75 }}>
            <Typography variant="bodySmall">{m.m}</Typography>
            <Box sx={{ position: "relative", height: 12, bgcolor: "#EEF2F1", borderRadius: 6, width: `${(m.billed / max) * 100}%` }}>
              <Box sx={{ position: "absolute", inset: 0, width: `${(m.collected / m.billed) * 100}%`, bgcolor: "#F2A93B", borderRadius: 6 }} />
            </Box>
            <Typography variant="bodySmall" lightened>{money(m.collected)} of {money(m.billed)}</Typography>
          </Box>
        ))}
      </Panel>
      <Box sx={{ display: "grid", gridTemplateColumns: { xs: "1fr", md: "1fr 1fr" }, gap: 2 }}>
        <Panel title="Families behind">
          {C.late.map((l) => (
            <Row key={l.family} left={l.family} sub={`${l.days} days late · ${l.plan}${l.reminded ? ` · reminded ${l.reminded}` : ""}`} right={money(l.amount)} />
          ))}
          <Box sx={{ mt: 1.5 }}><Button small variant="light" disabled>Send friendly reminders</Button></Box>
        </Panel>
        <Panel title="Coming up">
          {C.upcoming.map((u) => <Row key={u.what} left={u.what} sub={`${u.on} · ${u.families} families`} right={money(u.amount)} />)}
        </Panel>
      </Box>
    </>
  );
}

const STRIPE_ERRORS = {
  cancelled: "Stripe wasn't connected: the sign-in was cancelled.",
  signed_in_as_someone_else: "Stripe wasn't connected: you came back signed in to MyWildflower as someone else. Try again.",
  not_at_school: "Stripe wasn't connected: only people at this school can connect it.",
  not_set_up: "Signing in with Stripe isn't set up yet. Use a read-only key instead.",
  refused: "Stripe didn't accept the connection. Try again, or use a read-only key.",
};

/** The school's Stripe: connected (and to what), or the two ways to connect it. */
function StripePanel({ fin }) {
  const { query } = useRouter();
  const [key, setKey] = useState("");
  const [err, setErr] = useState(null);
  const st = fin.summary?.connections?.stripe;
  const conn = st?.connection;
  const save = async () => {
    setErr(null);
    try { await fin.connectStripeKey(key); setKey(""); } catch (e) { setErr(e.message); }
  };
  const notice = query.connected === "stripe" ? <Alert severity="success">Stripe is connected.</Alert>
    : query.connect_error ? <Alert severity="warning">{STRIPE_ERRORS[query.connect_error] || STRIPE_ERRORS.refused}</Alert> : null;
  if (fin.loading) return <Skeleton height={160} />;
  if (conn) {
    return (
      <Panel title="Stripe" action={<Chip size="small" color={conn.status === "connected" ? "success" : "warning"} label={conn.status === "connected" ? "Connected" : "Needs a new key"} />}>
        {notice}
        <Typography variant="bodySmall">
          {conn.name || conn.provider}{conn.environment === "test" ? " (test mode)" : ""}, connected {ago(conn.connectedAt)}
          {conn.lastReadAt ? `, read ${ago(conn.lastReadAt)}` : ""}. MyWildflower only reads from it.
        </Typography>
        {conn.status !== "connected" ? <Typography variant="bodySmall" style={{ marginTop: 8 }}>Stripe no longer accepts the connection. Disconnect, then connect again with a new key.</Typography> : null}
        <Box sx={{ mt: 1.5, display: "flex", gap: 1.5 }}>
          <Button small variant="light" disabled={fin.busy} onClick={fin.refresh}>Read again</Button>
          <Button small variant="text" disabled={fin.busy} onClick={() => { if (window.confirm("Disconnect Stripe? If you used a key, also delete it in Stripe (Developers > API keys).")) fin.disconnect("stripe"); }}>Disconnect</Button>
        </Box>
      </Panel>
    );
  }
  return (
    <Panel title="Stripe" action={<Chip size="small" label="Not connected" />}>
      {notice}
      <Typography variant="bodySmall">
        Stripe takes tuition by bank transfer or card, runs autopay and sends receipts. Connecting the school's Stripe
        account lets MyWildflower show what has been paid, who is behind and what is on its way to the bank. It only reads.
      </Typography>
      {!st?.ready ? (
        <Typography variant="bodyMini" lightened style={{ marginTop: 8 }}>Connecting Stripe is coming soon.</Typography>
      ) : (
        <>
          {st.signIn ? (
            <Box sx={{ mt: 1.5 }}><Button small variant="contained" onClick={() => fin.connect("stripe")}>Sign in with Stripe</Button></Box>
          ) : null}
          <Typography variant="bodySmall" bold style={{ marginTop: 16 }}>{st.signIn ? "Or use a read-only key" : "Connect with a read-only key"}</Typography>
          <Box component="ol" sx={{ pl: 2.5, my: 1, "& li": { fontSize: 14, mb: 0.5 } }}>
            <li>In your Stripe dashboard, go to Developers, then API keys, and choose <b>Create restricted key</b>.</li>
            <li>Name it "MyWildflower". Set <b>Read</b> for Balance, Charges, Customers, Invoices, Payouts and Subscriptions. Leave everything else at None.</li>
            <li>Create the key, copy it (it starts with rk_live_) and paste it here.</li>
          </Box>
          <Box sx={{ display: "flex", gap: 1.5, alignItems: "flex-start", flexWrap: "wrap" }}>
            <TextField size="small" value={key} onChange={(e) => setKey(e.target.value)} placeholder="rk_live_..." sx={{ minWidth: 320, bgcolor: "white" }}
              inputProps={{ autoComplete: "off", spellCheck: false }} error={!!err} helperText={err || " "} />
            <Button small variant="contained" disabled={!key.trim() || fin.busy} onClick={save}>{fin.busy ? "Checking…" : "Connect"}</Button>
          </Box>
          <Typography variant="bodyMini" lightened>
            The key is checked with Stripe, then stored encrypted; nobody can see it again, here or in Claude. Never paste the
            secret key (sk_live_): it can move money. No Stripe account yet? Ask Support@.
          </Typography>
        </>
      )}
    </Panel>
  );
}

function SetupView({ schoolId, fin }) {
  const yrs = schoolYears();
  const [adopted, setAdopted] = useState(null);
  useEffect(() => { planApi.adopted(schoolId).then(setAdopted, () => setAdopted({ years: [] })); }, [schoolId]);
  const plans = (adopted?.years || []).filter((y) => y.tuition?.rates?.length);
  return (
    <>
      <Panel title="Tuition scales" action={<Link href={`/school/${schoolId}/plan`}><Typography variant="bodySmall">Change them in the annual plan</Typography></Link>}>
        {!adopted ? <Skeleton height={120} /> : !plans.length ? (
          <Typography variant="bodySmall">
            No tuition plan has been adopted yet. Set the year's rates and flexible tuition levels in the <Link href={`/school/${schoolId}/plan`}>annual plan</Link>;
            once the board adopts them they show here and in each family's tuition.
          </Typography>
        ) : plans.slice(0, 2).map((y) => (
          <Box key={y.fiscalYear} sx={{ mb: 2 }}>
            <Typography variant="bodyRegular" bold>{y.fiscalLabel}{y.tuition.approvedOn ? ` · adopted ${y.tuition.approvedOn}` : ""}</Typography>
            {y.tuition.rates.map((r) => {
              const tiers = [["Full", 0], ["Moderately reduced", y.tuition.moderateDiscount], ["Significantly reduced", y.tuition.reducedDiscount]];
              return (
                <Row key={`${r.program}${r.option}`} left={`${r.program} · ${r.option}`}
                  sub={tiers.map(([l, d]) => `${l} ${money(amountFor(y.tuition, r, d ? (l.startsWith("M") ? "moderate" : "reduced") : "full"))}`).join(" · ")}
                  right={money(r.annual)} />
              );
            })}
            {(y.tuition.fees || []).map((f) => <Row key={f.name} left={f.name} sub="Fee" right={money(f.perStudent)} />)}
          </Box>
        ))}
        <Typography variant="bodyMini" lightened>Scales are set in the annual plan so the board adopts them with the budget. The {yrs.next} scale goes to families with re-enrollment.</Typography>
      </Panel>
      <StripePanel fin={fin} />
    </>
  );
}

export default function TuitionBilling() {
  const router = useRouter();
  const { schoolId } = router.query;
  const VIEWS = ["families", "projected", "plan", "collections", "setup"];
  const view = VIEWS.includes(router.query.view) ? router.query.view : "families";
  const fin = useFinance(schoolId);
  const setView = (v) => router.replace({ pathname: router.pathname, query: { ...router.query, view: v } }, undefined, { shallow: true });
  return (
    <FinanceFrame tab="/tuition" sample={false}>
      <Tabs value={view} onChange={(_, v) => setView(v)} variant="scrollable" scrollButtons="auto" sx={{ minHeight: 36, "& .MuiTab-root": { minHeight: 36, textTransform: "none" } }}>
        <Tab value="families" label="Family tuition" />
        <Tab value="projected" label="Next year's class" />
        <Tab value="plan" label="Billing plan" />
        <Tab value="collections" label="Collections" />
        <Tab value="setup" label="Set-up" />
      </Tabs>
      {!schoolId ? null : view === "families" ? <FamiliesView schoolId={schoolId} /> : view === "projected" ? <ProjectedView schoolId={schoolId} /> : view === "plan" ? <PlanView schoolId={schoolId} /> : view === "collections" ? <Collections fin={fin} /> : <SetupView schoolId={schoolId} fin={fin} />}
    </FinanceFrame>
  );
}

export async function getServerSideProps({ locale }) {
  return { props: { ...(await serverSideTranslations(locale, ["common"])) } };
}

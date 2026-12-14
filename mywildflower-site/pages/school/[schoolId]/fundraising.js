// Fundraising (its own menu item since Matt, Dec 14 2026; it was the annual plan's "Gifts received" tab).
// Gifts received in a year, against the fundraising part of that year's plan: in total, by campaign, and ask by ask.
// A short list on purpose (most schools get 10 to 20 gifts a year); keeping in touch with donors comes later.
import { useCallback, useEffect, useState } from "react";
import { useRouter } from "next/router";
import { serverSideTranslations } from "next-i18next/serverSideTranslations";
import { Alert, Box, Checkbox, FormControlLabel, MenuItem, Skeleton, Table, TableBody, TableCell, TableHead, TableRow, TextField } from "@mui/material";
import { PageContainer, Stack, Typography, Button, Link } from "@ui";
import { AreaHeader } from "@components/AreaPage";
import useAuth from "@lib/utils/useAuth";
import { planApi, STATUS, FUNDER_STATUS, fiscalLabel, money } from "@lib/plan";
import { Panel } from "@components/plan/PlanParts";
import WaitNotice from "@components/WaitNotice";

const today = () => new Date().toLocaleDateString("en-CA");
const thisYear = () => { const [y, m] = today().split("-").map(Number); return m >= 7 ? y : y - 1; };
const fmt = (d) => new Date(`${d}T12:00:00`).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });
const blank = () => ({ receivedOn: today(), fromName: "", source: "individual", campaign: "", amount: "", note: "", restricted: false, restriction: "" });

export default function Fundraising() {
  const router = useRouter();
  const { schoolId, version } = router.query;
  useAuth("/login");
  const [year, setYear] = useState(null);
  const [d, setD] = useState(null);
  const [error, setError] = useState(null);
  const [form, setForm] = useState(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => { if (router.isReady) setYear(Number(router.query.year) || thisYear()); }, [router.isReady, router.query.year]);
  const load = useCallback(() => {
    if (!schoolId || !year) return;
    planApi.fundraising(schoolId, year, version).then(setD).catch((e) => setError(e.message));
  }, [schoolId, year, version]);
  useEffect(() => { load(); }, [load]);

  const save = async () => {
    setBusy(true); setError(null);
    try {
      const body = { ...form, amount: Number(form.amount), fiscalYear: year };
      if (form.id) await planApi.updateGift(form.id, body); else await planApi.addGift(schoolId, body);
      setForm(null); load();
    } catch (e) { setError(e.message); } finally { setBusy(false); }
  };
  const remove = async () => {
    if (!window.confirm("Delete this gift?")) return;
    setBusy(true);
    try { await planApi.removeGift(form.id); setForm(null); load(); } catch (e) { setError(e.message); } finally { setBusy(false); }
  };
  const setF = (k) => (e) => setForm({ ...form, [k]: e.target.value });
  const campaigns = d?.campaigns?.map((c) => c.name) || [];
  const row = (label, planned, received, extra) => (
    <TableRow key={label}>
      <TableCell>{label}{extra ? <Typography variant="bodyMini" lightened>{extra}</Typography> : null}</TableCell>
      <TableCell align="right">{planned == null ? "" : money(planned)}</TableCell>
      <TableCell align="right">{money(received)}</TableCell>
      <TableCell align="right">{planned ? `${Math.round((received / planned) * 100)}%` : ""}</TableCell>
    </TableRow>
  );
  const head = (first) => (
    <TableHead><TableRow><TableCell>{first}</TableCell><TableCell align="right">Planned</TableCell><TableCell align="right">Received</TableCell><TableCell align="right">So far</TableCell></TableRow></TableHead>
  );

  return (
    <PageContainer title="Fundraising">
      <Stack spacing={3}>
        <AreaHeader title="Fundraising" intro="Gifts your school receives in a year, against the fundraising part of that year's annual plan: in total, by campaign, and ask by ask." />
        <Box sx={{ display: "flex", gap: 1.5, alignItems: "center", flexWrap: "wrap" }}>
          <TextField select size="small" label="Year" value={year || ""} sx={{ width: 160 }} onChange={(e) => router.replace({ query: { schoolId, year: e.target.value } })}>
            {[thisYear() - 1, thisYear(), thisYear() + 1].map((y) => <MenuItem key={y} value={y}>{fiscalLabel(y)}</MenuItem>)}
          </TextField>
          {d?.plan ? <Typography variant="bodySmall" lightened>Against <Link href={`/school/${schoolId}/plan/${d.plan.versionId}?part=fundraising`}>{d.plan.versionName}</Link> ({STATUS[d.plan.status]?.label})</Typography> : null}
        </Box>
        <WaitNotice schoolId={schoolId} area="fundraising" />
        {error ? <Alert severity="error">{error}</Alert> : null}
        {!d ? <Skeleton height={200} /> : (
          <>
            <Panel title="Plan against actual" intro="Planned amounts are each ask times how likely it was; an awarded grant counts in full.">
              {!d.plan ? <Typography variant="bodySmall" lightened>No plan for {fiscalLabel(d.fiscalYear)} yet. Add who you'll ask in a plan's Fundraising part.</Typography> : null}
              <Table size="small">
                {head("")}
                <TableBody>
                  {row("From people", d.plan?.individuals ?? null, d.received.individuals)}
                  {row("From institutions", d.plan?.institutions ?? null, d.received.institutions)}
                  {row("Total", d.plan?.total ?? null, d.received.total, d.received.restricted ? `${money(d.received.restricted)} of it restricted` : null)}
                </TableBody>
              </Table>
            </Panel>
            {d.campaigns?.length ? (
              <Panel title="By campaign">
                <Table size="small">{head("Campaign")}<TableBody>{d.campaigns.map((c) => row(c.name, c.expected, c.received, c.goal ? `Goal ${money(c.goal)}` : null))}</TableBody></Table>
              </Panel>
            ) : null}
            {d.people?.length || d.institutions?.length ? (
              <Panel title="Ask by ask" intro="A gift counts toward an ask when it's from the same name.">
                <Table size="small">
                  {head("Who")}
                  <TableBody>
                    {(d.people || []).map((a) => row(a.name, a.planned, a.received, `Asked ${money(a.asked)}`))}
                    {(d.institutions || []).map((a) => row(a.name, a.planned, a.received, `Asked ${money(a.asked)} · ${FUNDER_STATUS[a.status] || ""}`))}
                  </TableBody>
                </Table>
                {d.unplanned?.length ? <Typography variant="bodySmall" lightened sx={{ mt: 1 }}>Also {d.unplanned.length} gift{d.unplanned.length === 1 ? "" : "s"} from people the plan didn't name ({money(d.unplanned.reduce((n, g) => n + g.amount, 0))}). Worth adding them to next year's plan.</Typography> : null}
              </Panel>
            ) : null}
            <Panel title="Gifts received" action={form ? null : <Button small variant="light" onClick={() => setForm(blank())}><Typography variant="bodySmall" bold>+ Add a gift</Typography></Button>}>
              {form ? (
                <Box sx={{ border: "1px solid #E5E5E5", borderRadius: 2, p: 2, mb: 2 }}>
                  <Box sx={{ display: "flex", gap: 1.5, flexWrap: "wrap" }}>
                    <TextField size="small" type="date" label="Received" value={form.receivedOn} onChange={setF("receivedOn")} InputLabelProps={{ shrink: true }} sx={{ width: 170 }} />
                    <TextField size="small" label="From" value={form.fromName} onChange={setF("fromName")} sx={{ width: 240 }} />
                    <TextField select size="small" label="From a" value={form.source} onChange={setF("source")} sx={{ width: 150 }}><MenuItem value="individual">Person</MenuItem><MenuItem value="institution">Institution</MenuItem></TextField>
                    <TextField select size="small" label="Campaign" value={form.campaign} onChange={setF("campaign")} sx={{ width: 200 }}>
                      <MenuItem value="">None</MenuItem>{Array.from(new Set([...campaigns, form.campaign].filter(Boolean))).map((c) => <MenuItem key={c} value={c}>{c}</MenuItem>)}
                    </TextField>
                    <TextField size="small" type="number" label="Amount" value={form.amount} onChange={setF("amount")} sx={{ width: 140 }} inputProps={{ min: 0 }} />
                    <TextField size="small" label="Note" value={form.note} onChange={setF("note")} sx={{ width: 300 }} />
                    <FormControlLabel control={<Checkbox checked={!!form.restricted} onChange={(e) => setForm({ ...form, restricted: e.target.checked })} />} label="Restricted" />
                    {form.restricted ? <TextField size="small" label="Restricted to" value={form.restriction} onChange={setF("restriction")} sx={{ width: 320 }} inputProps={{ maxLength: 500 }} /> : null}
                  </Box>
                  <Box sx={{ display: "flex", gap: 1, mt: 1.5 }}>
                    <Button small disabled={busy} onClick={save}><Typography variant="bodySmall" bold light>{busy ? "Saving…" : "Save"}</Typography></Button>
                    <Button small variant="text" disabled={busy} onClick={() => setForm(null)}><Typography variant="bodySmall" bold>Cancel</Typography></Button>
                    {form.id ? <Button small variant="text" disabled={busy} onClick={remove}><Typography variant="bodySmall" bold>Delete</Typography></Button> : null}
                  </Box>
                </Box>
              ) : null}
              {!d.gifts.length ? <Typography variant="bodySmall" lightened>No gifts recorded for {fiscalLabel(d.fiscalYear)} yet.</Typography> : (
                <Table size="small">
                  <TableHead><TableRow><TableCell>Received</TableCell><TableCell>From</TableCell><TableCell>Campaign</TableCell><TableCell align="right">Amount</TableCell><TableCell /></TableRow></TableHead>
                  <TableBody>
                    {d.gifts.map((g) => (
                      <TableRow key={g.id}>
                        <TableCell>{fmt(g.receivedOn)}</TableCell>
                        <TableCell>{g.fromName}{g.note ? <Typography variant="bodyMini" lightened>{g.note}</Typography> : null}{g.restricted ? <Typography variant="bodyMini" lightened>Restricted{g.restriction ? `: ${g.restriction}` : ""}</Typography> : null}</TableCell>
                        <TableCell>{g.campaign}</TableCell>
                        <TableCell align="right">{money(g.amount)}</TableCell>
                        <TableCell align="right"><Button small variant="text" onClick={() => setForm({ ...g, amount: String(g.amount) })}><Typography variant="bodySmall" bold>Change</Typography></Button></TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              )}
            </Panel>
          </>
        )}
      </Stack>
    </PageContainer>
  );
}

export async function getServerSideProps({ locale }) {
  return { props: { ...(await serverSideTranslations(locale, ["common"])) } };
}

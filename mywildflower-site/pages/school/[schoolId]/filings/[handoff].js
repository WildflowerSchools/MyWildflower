// One filing hand-off: what it is and who files it; what the form will ask, with what MyWildflower already knows
// (from Field Guide, the School profile, earlier filings and School settings) and what is still missing; where to file
// (the government pages for the school's state); and what came back (status, dates, number, certificate), which is
// also kept in Field Guide.
import { useCallback, useEffect, useState } from "react";
import { useRouter } from "next/router";
import { serverSideTranslations } from "next-i18next/serverSideTranslations";
import { Alert, Box, Chip, Grid, MenuItem, Skeleton, TextField } from "@mui/material";
import { PageContainer, Card, Stack, Typography, Link, Button, Icon } from "@ui";
import useAuth from "@lib/utils/useAuth";
import { filingsApi, STATUS_COLOR, fmtDate } from "@lib/filings";
import { supportApi } from "@lib/support";

const RECORD = ["status", "route", "filedOn", "approvedOn", "expiresOn", "number", "link", "agency", "note"];

function Questions({ d, schoolId, onSaved, onError }) {
  const [edit, setEdit] = useState(null);
  const [saving, setSaving] = useState(false);
  const start = () => setEdit(Object.fromEntries(d.questions.filter((q) => !q.locked).map((q) => [q.id, q.from === "You" ? q.value : ""])));
  const save = async () => {
    setSaving(true);
    try { onSaved(await filingsApi.saveAnswers(schoolId, d.key, edit)); setEdit(null); } catch (e) { onError(e.message); } finally { setSaving(false); }
  };
  return (
    <Card>
      <Stack spacing={2}>
        <Stack direction="row" justifyContent="space-between" alignItems="center" spacing={2}>
          <Typography variant="h4" bold>What the form will ask</Typography>
          {edit ? null : <Button small variant="light" onClick={start}><Typography variant="bodySmall" bold>Fill in or change answers</Typography></Button>}
        </Stack>
        {d.missing.length && !edit ? (
          <Alert severity="info">Still to find: {d.missing.join("; ")}.</Alert>
        ) : !edit ? <Alert severity="success">You have every answer the form needs.</Alert> : null}
        {d.questions.map((q) => (
          <Stack key={q.id} spacing={0.5}>
            <Typography variant="bodySmall" bold>{q.label}{q.optional ? " (if asked)" : ""}</Typography>
            {edit && !q.locked ? (
              <TextField size="small" multiline={!!q.long} minRows={q.long ? 2 : 1} value={edit[q.id]} onChange={(e) => setEdit({ ...edit, [q.id]: e.target.value })}
                placeholder={q.from && q.from !== "You" && q.value ? `${q.value} (from ${q.from})` : ""} helperText={q.help} />
            ) : (
              <>
                {q.value ? (
                  <Typography variant="bodySmall" sx={{ whiteSpace: "pre-wrap" }}>{/^https:\/\//.test(q.value) ? <Link href={q.value} target="_blank" rel="noopener noreferrer">{q.value}</Link> : q.value}</Typography>
                ) : <Typography variant="bodySmall" lightened>Not known yet</Typography>}
                <Typography variant="bodyMini" lightened>
                  {q.from ? `From: ${q.from}. ` : ""}
                  {q.changeAt ? <>To change it, go to <Link href={q.changeAt.link}>{q.changeAt.label}</Link>. </> : null}
                  {q.help || ""}
                </Typography>
              </>
            )}
          </Stack>
        ))}
        {edit ? (
          <Stack direction="row" spacing={1}>
            <Button disabled={saving} onClick={save}><Typography variant="bodySmall" bold light>{saving ? "Saving…" : "Save answers"}</Typography></Button>
            <Button variant="text" onClick={() => setEdit(null)}><Typography variant="bodySmall">Cancel</Typography></Button>
          </Stack>
        ) : null}
        <Typography variant="bodyMini" lightened>Answers MyWildflower or Field Guide already holds aren't typed here: change them where they live, so every form gets the same answer. Never type a Social Security number here; the government site asks for it itself.</Typography>
      </Stack>
    </Card>
  );
}

function Record({ d, schoolId, onSaved, onError }) {
  const init = () => Object.fromEntries(RECORD.map((k) => [k, d.record?.[k] ?? (k === "status" ? "preparing" : "")]));
  const [f, setF] = useState(init);
  const [saving, setSaving] = useState(false);
  const [done, setDone] = useState(null);
  useEffect(() => { setF(init()); }, [d.record]); // eslint-disable-line react-hooks/exhaustive-deps
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value });
  const save = async () => {
    setSaving(true); setDone(null);
    try {
      const r = await filingsApi.record(schoolId, d.key, { ...f, state: d.state || null });
      onSaved(r);
      setDone(r.fieldGuide.saved ? "Saved, and recorded in Field Guide." : r.fieldGuide.message || "Saved.");
    } catch (e) { onError(e.message); } finally { setSaving(false); }
  };
  return (
    <Card>
      <Stack spacing={2}>
        <Typography variant="h4" bold>What came back</Typography>
        {d.recordFrom === "fieldGuide" ? <Typography variant="bodySmall" lightened>Wildflower recorded this in Field Guide. Change it here if it's out of date.</Typography> : null}
        {done ? <Alert severity={/Field Guide\.$/.test(done) || done === "Saved." ? "success" : "warning"} onClose={() => setDone(null)}>{done}</Alert> : null}
        <TextField select size="small" label="Where it stands" value={f.status} onChange={set("status")}
          helperText={d.blockedBy.length ? "You can prepare it now. Filed and approved open once the steps above are done." : null}>
          {d.statuses.map((s) => (
            <MenuItem key={s.key} value={s.key} disabled={d.blockedBy.length > 0 && (s.key === "filed" || s.key === "approved")}>{s.label}</MenuItem>
          ))}
        </TextField>
        {d.routes.length ? (
          <TextField select size="small" label="How you're filing" value={f.route} onChange={set("route")}>
            <MenuItem value="">Not chosen yet</MenuItem>
            {d.routes.map((r) => <MenuItem key={r.key} value={r.key}>{r.label}</MenuItem>)}
          </TextField>
        ) : null}
        <Stack direction="row" spacing={2}>
          <TextField size="small" type="date" label="Filed on" InputLabelProps={{ shrink: true }} value={f.filedOn} onChange={set("filedOn")} fullWidth />
          <TextField size="small" type="date" label="Approved or issued on" InputLabelProps={{ shrink: true }} value={f.approvedOn} onChange={set("approvedOn")} fullWidth />
        </Stack>
        <Stack direction="row" spacing={2}>
          <TextField size="small" label={d.numberLabel} value={f.number} onChange={set("number")} fullWidth />
          <TextField size="small" type="date" label="Expires or renews (if it does)" InputLabelProps={{ shrink: true }} value={f.expiresOn} onChange={set("expiresOn")} fullWidth />
        </Stack>
        <TextField size="small" label={`Link: ${d.linkLabel}`} value={f.link} onChange={set("link")}
          helperText={<>Save the document to <Link href={`/school/${schoolId}/documents`}>School documents</Link> and paste its address here.</>} />
        <TextField size="small" label="Agency (if not the usual one)" value={f.agency} onChange={set("agency")} />
        <TextField size="small" label="Note" multiline minRows={2} value={f.note} onChange={set("note")} />
        <Button disabled={saving} onClick={save}><Typography variant="bodySmall" bold light>{saving ? "Saving…" : "Save"}</Typography></Button>
      </Stack>
    </Card>
  );
}

export default function Filing() {
  const router = useRouter();
  const { schoolId, handoff } = router.query;
  useAuth("/login");
  const [d, setD] = useState(null);
  const [error, setError] = useState(null);
  const [asking, setAsking] = useState(false);
  const load = useCallback(() => { if (schoolId && handoff) filingsApi.one(schoolId, handoff).then(setD, (e) => setError(e.message)); }, [schoolId, handoff]);
  useEffect(() => { load(); }, [load]);

  const askWildflower = async () => {
    setAsking(true);
    try {
      const body = [`Please help us with: ${d.title}.`, "", "Our answers:", ...d.questions.map((q) => `- ${q.label}: ${q.value || "(not known yet)"}`)].join("\n");
      const r = await supportApi.ask({ schoolKey: schoolId, topic: d.support.topic, title: d.support.title, body, pagePath: d.link, shareWithNetwork: "no" });
      router.push(`/school/${schoolId}/support/${r.id}`);
    } catch (e) { setError(e.message); setAsking(false); }
  };

  const back = <Link href={`/school/${schoolId}/filings`}><Typography variant="bodySmall">← Filings</Typography></Link>;
  if (!d) return <PageContainer title="Filing"><Stack spacing={2}>{back}{error ? <Alert severity="error">{error}</Alert> : <Skeleton height={400} />}</Stack></PageContainer>;
  const links = [...d.links.state, ...d.links.federal];

  return (
    <PageContainer title={d.title}>
      <Stack spacing={3}>
        {back}
        <Stack spacing={1}>
          <Stack direction="row" spacing={1.5} alignItems="center" flexWrap="wrap">
            <Typography variant="h3" bold>{d.title}</Typography>
            {d.record ? <Chip size="small" label={d.statuses.find((s) => s.key === d.record.status)?.label} color={STATUS_COLOR[d.record.status]} /> : null}
          </Stack>
          <Typography variant="bodyRegular">{d.about}</Typography>
          <Typography variant="bodySmall" lightened>{d.who} {d.when}</Typography>
          {d.blockedBy.length ? (
            <Alert severity="warning" icon={<Icon type="lock" />}>
              <Typography variant="bodySmall" bold>Not ready to file yet</Typography>
              <Box component="ul" sx={{ m: 0, pl: 2.5 }}>
                {d.blockedBy.map((b) => <li key={b.text}><Typography variant="bodySmall"><Link href={b.link}>{b.text}</Link></Typography></li>)}
              </Box>
            </Alert>
          ) : null}
          {d.key === "incorporation" && d.name?.confirmed && d.name.name ? (
            <Typography variant="bodySmall">Your school's name: <b>{d.name.name}</b> ({d.name.from}{d.name.on ? `, ${fmtDate(d.name.on)}` : ""}).</Typography>
          ) : null}
        </Stack>
        {error ? <Alert severity="error" onClose={() => setError(null)}>{error}</Alert> : null}
        {d.fieldGuide.message ? <Alert severity="warning">{d.fieldGuide.message}</Alert> : null}
        <Grid container spacing={3}>
          <Grid item xs={12} md={7}>
            <Stack spacing={3}>
              <Questions d={d} schoolId={schoolId} onSaved={setD} onError={setError} />
              <Card>
                <Stack spacing={1.5}>
                  <Typography variant="h4" bold>How to file it</Typography>
                  {d.routes.length ? (
                    <Box component="ul" sx={{ m: 0, pl: 2.5 }}>
                      {d.routes.map((r) => <li key={r.key}><Typography variant="bodySmall"><b>{r.label}.</b> {r.about}</Typography></li>)}
                    </Box>
                  ) : null}
                  <Box component="ol" sx={{ m: 0, pl: 2.5 }}>
                    {d.steps.map((s, i) => <li key={i}><Typography variant="bodySmall">{s}</Typography></li>)}
                  </Box>
                </Stack>
              </Card>
            </Stack>
          </Grid>
          <Grid item xs={12} md={5}>
            <Stack spacing={3}>
              <Card>
                <Stack spacing={1.5}>
                  <Typography variant="h4" bold>Where to file{d.stateName ? ` in ${d.stateName}` : ""}</Typography>
                  {links.map((l) => (
                    <Stack key={l.url} spacing={0.25}>
                      <Link href={l.url} target="_blank" rel="noopener noreferrer">
                        <Stack direction="row" spacing={0.5} alignItems="center"><Typography variant="bodySmall" bold>{l.label}</Typography><Icon type="linkExternal" size="small" /></Stack>
                      </Link>
                      {l.note ? <Typography variant="bodyMini" lightened>{l.note}</Typography> : null}
                    </Stack>
                  ))}
                  {d.stateCard ? <Link href={d.stateCard}><Typography variant="bodySmall" bold>{d.stateName} {d.stateCardTopic === "nonprofit" ? "nonprofit formation" : "licensing"} card in the Library (rules, paperwork checklist, {d.stateCardTopic === "nonprofit" ? "templates" : "contacts"})</Typography></Link> : null}
                  {!d.links.state.length && !d.stateCard ? (
                    <Typography variant="bodySmall" lightened>
                      {d.state ? <>We haven't added {d.stateName}'s page for this yet. <Link href={d.search} target="_blank" rel="noopener noreferrer">Search {d.stateName}'s government sites</Link>, or ask Wildflower through <Link href={`/school/${schoolId}/support`}>Support@</Link>.</> : <>Choose your state on the <Link href={`/school/${schoolId}/filings`}>Filings page</Link> to see its government pages.</>}
                    </Typography>
                  ) : null}
                  {d.support ? (
                    <Button small variant="light" disabled={asking} onClick={askWildflower}><Typography variant="bodySmall" bold>{asking ? "Sending…" : "Send these answers to Wildflower (Support@)"}</Typography></Button>
                  ) : null}
                </Stack>
              </Card>
              <Record d={d} schoolId={schoolId} onSaved={setD} onError={setError} />
            </Stack>
          </Grid>
        </Grid>
      </Stack>
    </PageContainer>
  );
}

export async function getServerSideProps({ locale }) {
  return { props: { ...(await serverSideTranslations(locale, ["common"])) } };
}

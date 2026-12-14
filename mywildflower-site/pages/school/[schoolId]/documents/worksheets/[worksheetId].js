// One Startup Journey worksheet (the school name proposal, a timeline reflection): Wildflower's template as a screen.
// Answers save as you type and everyone at the school sees the same ones. A worksheet with a hand-off (the name
// proposal) can be sent to Wildflower through Support@, where the right person picks it up.
import { useCallback, useEffect, useRef, useState } from "react";
import { useRouter } from "next/router";
import { serverSideTranslations } from "next-i18next/serverSideTranslations";
import { Alert, Skeleton, TextField } from "@mui/material";
import { PageContainer, Card, Grid, Stack, Typography, Button, Link } from "@ui";
import useAuth from "@lib/utils/useAuth";
import { worksheetsApi } from "@lib/worksheets";
import { when } from "@lib/schoolDocs";
import Question from "@components/plan/ProfileQuestion";

export default function WorksheetPage() {
  const router = useRouter();
  const { schoolId, worksheetId } = router.query;
  useAuth("/login");
  const [w, setW] = useState(null);
  const [def, setDef] = useState(null);
  const [answers, setAnswers] = useState({});
  const [saving, setSaving] = useState("");
  const [error, setError] = useState(null);
  const [notice, setNotice] = useState(null);
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(null);
  const [canConfirm, setCanConfirm] = useState(false);
  const [confirmAs, setConfirmAs] = useState("");
  const timer = useRef(null);
  const pending = useRef(null);

  const load = useCallback(async () => {
    if (!worksheetId) return;
    try {
      const r = await worksheetsApi.get(worksheetId);
      setW(r.worksheet);
      setDef(r.definition);
      setAnswers(r.worksheet.answers || {});
      setCanConfirm(!!r.canConfirmName);
    } catch (e) {
      setError(e.message);
    }
  }, [worksheetId]);
  useEffect(() => {
    load();
  }, [load]);

  const flush = useCallback(async () => {
    clearTimeout(timer.current);
    const next = pending.current;
    if (!next) return;
    pending.current = null;
    setSaving("Saving…");
    try {
      const r = await worksheetsApi.save(worksheetId, { answers: next });
      setW(r.worksheet);
      setSaving("Saved");
    } catch (e) {
      setSaving("");
      setError(e.message);
    }
  }, [worksheetId]);
  useEffect(() => () => clearTimeout(timer.current), []);

  const change = (id, v) => {
    const next = { ...answers, [id]: v };
    setAnswers(next);
    pending.current = next;
    setSaving("Not saved yet");
    clearTimeout(timer.current);
    timer.current = setTimeout(flush, 800);
  };

  const act = async (key, fn, ok) => {
    setBusy(key);
    setError(null);
    setNotice(null);
    try {
      await flush();
      const r = await fn();
      if (r?.worksheet) setW(r.worksheet);
      if (ok) setNotice(typeof ok === "function" ? ok(r) : ok);
      return true;
    } catch (e) {
      setError(e.message);
      return false;
    } finally {
      setBusy(null);
    }
  };

  const back = `/school/${schoolId}/documents`;

  if (!def || !w) {
    return (
      <PageContainer title="Worksheet">
        {error ? <Alert severity="error">{error}</Alert> : <Skeleton height={300} />}
      </PageContainer>
    );
  }

  return (
    <PageContainer title={w.title}>
      <Grid container spacing={4}>
        <Grid item xs={12}>
          <Stack spacing={1}>
            <Link href={back}>
              <Typography variant="bodySmall" highlight>
                ← School documents
              </Typography>
            </Link>
            <Typography variant="h3" bold>
              {w.title}
            </Typography>
            <Typography variant="bodyRegular" lightened>
              {def.about} {saving ? `· ${saving}` : w.updatedAt ? `· Changed ${when(w.updatedAt)}` : ""}
            </Typography>
          </Stack>
        </Grid>
        {error ? (
          <Grid item xs={12}>
            <Alert severity="error" onClose={() => setError(null)}>
              {error}
            </Alert>
          </Grid>
        ) : null}
        {notice ? (
          <Grid item xs={12}>
            <Alert severity="success" onClose={() => setNotice(null)}>
              {notice}
            </Alert>
          </Grid>
        ) : null}

        {def.sections.map((s) => (
          <Grid item xs={12} key={s.key}>
            <Card>
              <Stack spacing={3}>
                <Stack spacing={1}>
                  <Typography variant="h4" bold>
                    {s.title}
                  </Typography>
                  {s.intro ? (
                    <Typography variant="bodyRegular" lightened>
                      {s.intro}
                    </Typography>
                  ) : null}
                </Stack>
                {s.fields.map((f) => (
                  <Question key={f.id} q={f} value={answers[f.id]} onChange={(v) => change(f.id, v)} />
                ))}
              </Stack>
            </Card>
          </Grid>
        ))}

        {w.kind === "name-proposal" ? (
          <Grid item xs={12} md={8}>
            {w.confirmation ? (
              <Alert severity="success">
                Wildflower confirmed your school's name: <b>{w.confirmation.name}</b>
                {w.confirmation.on ? `, ${w.confirmation.on}` : ""}. You can incorporate now (see <Link href={`/school/${schoolId}/filings/incorporation`}>Filings</Link>).
              </Alert>
            ) : (
              <Alert severity="info">
                Wildflower confirms your name after you send the proposal and its advice. Until then, Filings won't let you incorporate.
              </Alert>
            )}
            {canConfirm ? (
              <Card variant="lightened" sx={{ mt: 2 }}>
                <Stack spacing={1.5}>
                  <Typography variant="bodyRegular" bold>For Wildflower's support team: confirm this name</Typography>
                  <Typography variant="bodySmall" lightened>
                    Confirm once the brand steward and naming committee are satisfied. It's recorded in Field Guide and unlocks incorporation on the school's Filings page.
                  </Typography>
                  <TextField size="small" label="Name to confirm" placeholder={answers.finalName || ""} value={confirmAs} onChange={(e) => setConfirmAs(e.target.value)}
                    helperText="Leave empty to confirm the final name on the proposal." />
                  <Button small variant="light" disabled={!!busy} onClick={() => act("confirm", () => worksheetsApi.confirmName(worksheetId, { name: confirmAs || undefined }), (r) => r.fieldGuideMessage || "Confirmed, and recorded in Field Guide.")}>
                    <Typography variant="bodySmall" bold>{busy === "confirm" ? "Confirming…" : w.confirmation ? "Confirm again" : "Confirm this name"}</Typography>
                  </Button>
                </Stack>
              </Card>
            ) : null}
          </Grid>
        ) : null}

        {def.send ? (
          <Grid item xs={12} md={8}>
            <Card variant="lightened">
              <Stack spacing={2}>
                <Typography variant="bodyLarge" bold>
                  {def.send.label}
                </Typography>
                <Typography variant="bodySmall" lightened>
                  {def.send.help}
                  {w.sentRequestId ? " You've sent it before; sending again opens a new request." : ""}
                </Typography>
                <TextField size="small" multiline minRows={2} placeholder="A note to go with it (optional)" value={note} onChange={(e) => setNote(e.target.value)} />
                <Stack direction="row" spacing={2} alignItems="center">
                  <Button small variant="light" disabled={!!busy} onClick={() => act("send", () => worksheetsApi.send(worksheetId, { note }), (r) => { setNote(""); return `Sent to Wildflower as Support@ request #${r.request.number}. Replies come by email and on your school's Support@ page.`; })}>
                    <Typography variant="bodySmall" bold>
                      {busy === "send" ? "Sending…" : def.send.label}
                    </Typography>
                  </Button>
                  <Link href={`/school/${schoolId}/support`}>
                    <Typography variant="bodySmall" highlight>
                      Your Support@ requests
                    </Typography>
                  </Link>
                </Stack>
              </Stack>
            </Card>
          </Grid>
        ) : null}

        <Grid item xs={12}>
          <Stack direction="row" spacing={2}>
            <Button
              small
              variant={w.status === "done" ? "text" : "light"}
              disabled={!!busy}
              onClick={() =>
                act("status", () => worksheetsApi.save(worksheetId, { status: w.status === "done" ? "working" : "done" }), w.status === "done" ? "Back to working on it." : "Marked done.")
              }
            >
              <Typography variant="bodySmall" bold>
                {w.status === "done" ? "Still working on it" : "Mark done"}
              </Typography>
            </Button>
            <Button
              small
              variant="text"
              disabled={!!busy}
              onClick={async () => {
                if (!window.confirm("Remove this worksheet and its answers?")) return;
                if (await act("remove", () => worksheetsApi.remove(worksheetId))) router.push(back);
              }}
            >
              <Typography variant="bodySmall">Remove</Typography>
            </Button>
          </Stack>
        </Grid>
      </Grid>
    </PageContainer>
  );
}

export async function getServerSideProps({ locale }) {
  return { props: { ...(await serverSideTranslations(locale, ["common"])) } };
}

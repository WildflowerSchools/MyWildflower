// One in-app form: a Startup Journey survey or request form that used to be a Typeform or Google Form. Answers save as
// you type (a draft for you alone); Send gives them to Wildflower. A request form opens a Support@ request.
import { useCallback, useEffect, useRef, useState } from "react";
import { useRouter } from "next/router";
import { serverSideTranslations } from "next-i18next/serverSideTranslations";
import { Alert, Skeleton } from "@mui/material";
import { PageContainer, Card, Stack, Typography, Button, Link } from "@ui";
import useAuth from "@lib/utils/useAuth";
import useSchool from "@hooks/useSchool";
import { formsApi } from "@lib/forms";
import FormField from "@components/forms/FormField";

const when = (t) => (t ? new Date(t).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" }) : "");

/** A question MyWildflower already has the answer to: shown, not asked, with where to change it. */
function KnownField({ field, known }) {
  return (
    <Stack spacing={0.5}>
      <Typography variant="bodyRegular" bold>{field.label}</Typography>
      <Typography variant="bodyRegular">{known.shown}</Typography>
      <Typography variant="bodySmall" lightened>
        From {known.from}. To change it, go to <Link href={known.changeAt.link}>{known.changeAt.label}</Link>.
      </Typography>
    </Stack>
  );
}

export default function FormPage() {
  const router = useRouter();
  const { schoolId, formKey } = router.query;
  useAuth("/login");
  const { data: school } = useSchool(schoolId);
  const schoolName = school?.data?.attributes?.name;
  const [d, setD] = useState(null);
  const [answers, setAnswers] = useState({});
  const [error, setError] = useState(null);
  const [state, setState] = useState("idle"); // idle | saving | saved | sending
  const [done, setDone] = useState(null);
  const timer = useRef(null);

  const load = useCallback(() => {
    if (!schoolId || !formKey) return;
    formsApi.get(schoolId, formKey).then((r) => { setD(r); setAnswers(r.draft?.answers || {}); }, (e) => setError(e.message));
  }, [schoolId, formKey]);
  useEffect(() => { load(); }, [load]);

  const change = (k, v) => {
    const next = { ...answers, [k]: v };
    setAnswers(next); setState("saving");
    clearTimeout(timer.current);
    timer.current = setTimeout(() => {
      formsApi.saveDraft(schoolId, formKey, { answers: next, schoolName }).then(() => setState("saved"), (e) => { setError(e.message); setState("idle"); });
    }, 800);
  };
  const send = async () => {
    clearTimeout(timer.current);
    setState("sending"); setError(null);
    try { const r = await formsApi.submit(schoolId, formKey, { answers, schoolName }); setDone(r); setAnswers({}); load(); }
    catch (e) { setError(e.message); }
    finally { setState("idle"); }
  };

  if (!d) return <PageContainer title="Form"><Stack spacing={2}>{error ? <Alert severity="error">{error}</Alert> : <Skeleton height={400} />}</Stack></PageContainer>;
  const f = d.form;
  return (
    <PageContainer title={f.title}>
      <Stack spacing={3} sx={{ maxWidth: 820 }}>
        <Stack spacing={1}>
          <Typography variant="h3" bold>{f.title}</Typography>
          <Typography variant="bodyRegular" lightened>{f.intro}</Typography>
        </Stack>
        {done ? (
          <Alert severity="success">
            {f.done}{done.request ? <> <Link href={`/school/${schoolId}/support/${done.request.id}`}>Open request #{done.request.number}</Link>.</> : null}
            {f.key === "membership_request" ? <> <Link href={`/school/${schoolId}/documents#agreements`}>School documents</Link>.</> : null}
          </Alert>
        ) : null}
        {d.sent.length ? (
          <Typography variant="bodySmall" lightened>
            Sent before: {d.sent.map((r) => `${when(r.submittedAt)} by ${r.byName || r.byEmail}`).join("; ")}.
          </Typography>
        ) : null}
        {error ? <Alert severity="error" onClose={() => setError(null)}>{error}</Alert> : null}
        {d.blockedBy ? (
          <Alert severity="warning">
            {d.blockedBy.text} <Link href={d.blockedBy.link}>Open it</Link>.
          </Alert>
        ) : null}
        <Card>
          <Stack spacing={3}>
            {f.fields.map((x) => d.known?.[x.key]
              ? <KnownField key={x.key} field={x} known={d.known[x.key]} />
              : <FormField key={x.key} field={x} value={answers[x.key]} onChange={(v) => change(x.key, v)} />)}
            <Stack direction="row" spacing={2} alignItems="center">
              <Button disabled={state === "sending" || !!d.blockedBy} onClick={send}>
                <Typography variant="bodySmall" bold light>{state === "sending" ? "Sending…" : f.kind === "request" ? "Send to Wildflower" : "Send"}</Typography>
              </Button>
              <Typography variant="bodySmall" lightened>
                {state === "saving" ? "Saving…" : state === "saved" ? "Draft saved. Only you can see it until you send it." : "Your answers save as you type."}
              </Typography>
            </Stack>
          </Stack>
        </Card>
      </Stack>
    </PageContainer>
  );
}

export async function getServerSideProps({ locale }) {
  return { props: { ...(await serverSideTranslations(locale, ["common"])) } };
}

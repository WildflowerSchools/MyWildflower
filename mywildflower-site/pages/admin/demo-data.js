// Admin > Demo data (staging copy only): make, or take away, two made-up schools with you as their teacher leader,
// so the new parts of the app can be tried without touching a real school.
import { useState } from "react";
import { Alert, Button, Card, Stack } from "@mui/material";
import { serverSideTranslations } from "next-i18next/serverSideTranslations";
import { PageContainer, Typography, Link } from "@ui";
import useAuth from "@lib/utils/useAuth";
import { hostRequest } from "@lib/appFeedback";

export default function DemoData() {
  useAuth("/login?next=/admin/demo-data");
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState(null);
  const [error, setError] = useState(null);

  const go = async (remove) => {
    if (remove && !window.confirm("Take away the demo schools and everything in them?")) return;
    setBusy(true); setError(null); setResult(null);
    try {
      // The server works in the background (a run takes over a minute); ask how it is going every few seconds.
      let job = await hostRequest("/api/staging/demo-data", { method: "POST", body: JSON.stringify({ remove }) });
      while (job.state === "working") {
        await new Promise((r) => setTimeout(r, 3000));
        job = await hostRequest("/api/staging/demo-data");
      }
      if (job.state === "failed") throw new Error(job.message);
      setResult(job.result);
    } catch (e) {
      setError(e.status === 404 ? "Demo data is only in the staging copy of MyWildflower." : e.message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <PageContainer isAdmin title="Demo data">
      <Stack spacing={4} maxWidth={760}>
        <Typography variant="bodyLarge">
          Two made-up schools for trying the app, with you as their teacher leader. Cloudflower Montessori is an open school: checklist,
          school profile, an adopted annual plan and scenarios, gifts, enrollment, a board with meetings, and Support@ requests. Sprout House
          is in its Startup Journey: the journey with its first steps done, a half-finished school profile, and a facilities project.
          Everyone else in them is made up. Making them again replaces the earlier ones. No email is sent.
        </Typography>
        <Stack direction="row" spacing={2}>
          <Button variant="contained" disabled={busy} onClick={() => go(false)}>{busy ? "Working (about a minute)..." : "Make the demo schools"}</Button>
          <Button variant="outlined" disabled={busy} onClick={() => go(true)}>Take them away</Button>
        </Stack>
        {error && <Alert severity="error">{error}</Alert>}
        {result && (
          <Card>
            <Stack spacing={1} p={3}>
              {result.schools.map((s) => (
                <Link key={s.id} href={`/school/${s.id}`}><Typography variant="bodyLarge" bold highlight>{s.name}</Typography></Link>
              ))}
              {result.done.map((d) => <Typography key={d} variant="bodyRegular">Done: {d}</Typography>)}
              {result.problems.map((p) => <Alert key={p} severity="warning">{p}</Alert>)}
            </Stack>
          </Card>
        )}
      </Stack>
    </PageContainer>
  );
}

export async function getServerSideProps({ locale }) {
  return { props: { ...(await serverSideTranslations(locale, ["common"])) } };
}

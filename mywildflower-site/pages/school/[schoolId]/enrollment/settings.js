// Enrollment settings: the school's programs and sessions, whether it is taking applications, the public
// application page's link and welcome text, who is emailed when a family applies, and the equity questions.
import { useEffect, useState } from "react";
import { useRouter } from "next/router";
import { serverSideTranslations } from "next-i18next/serverSideTranslations";
import { Alert, FormControlLabel, Skeleton, Switch, TextField } from "@mui/material";
import { PageContainer, Card, Grid, Stack, Typography, Button, Link } from "@ui";
import useSchool from "@hooks/useSchool";
import useAuth from "@lib/utils/useAuth";
import { enrollmentApi } from "@lib/enrollment";

const lines = (s) => s.split("\n").map((x) => x.trim()).filter(Boolean);

export default function EnrollmentSettings() {
  const router = useRouter();
  const { schoolId } = router.query;
  useAuth("/login");
  const { data: school } = useSchool(schoolId);
  const schoolName = school?.data?.attributes?.name;
  const [s, setS] = useState(null);
  const [error, setError] = useState(null);
  const [saved, setSaved] = useState(false);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!schoolId) return;
    enrollmentApi.board(schoolId).then((b) => {
      const x = b.settings || {};
      setS({
        slug: x.slug, accepting: !!x.accepting, programs: (x.programs || []).join("\n"), sessions: (x.sessions || []).join("\n"),
        intro: x.intro || "", notifyEmail: x.notifyEmail || "", askEquity: x.askEquity !== false, charter: !!x.charter,
      });
    }, (e) => setError(e.message));
  }, [schoolId]);

  const save = async () => {
    setSaving(true); setError(null); setSaved(false);
    try {
      const r = await enrollmentApi.saveSettings(schoolId, { ...s, schoolName, programs: lines(s.programs), sessions: lines(s.sessions) });
      setS({ ...s, slug: r.slug }); setSaved(true);
    } catch (e) { setError(e.message); } finally { setSaving(false); }
  };
  const set = (k) => (e) => setS({ ...s, [k]: e.target.type === "checkbox" ? e.target.checked : e.target.value });
  const link = s?.slug && typeof window !== "undefined" ? `${window.location.origin}/apply/${s.slug}` : null;

  return (
    <PageContainer title="Enrollment settings">
      <Grid container spacing={4}>
        <Grid item xs={12}>
          <Link href={`/school/${schoolId}/enrollment`}><Typography variant="bodySmall" highlight>← Enrollment</Typography></Link>
        </Grid>
        <Grid item xs={12}><Typography variant="h3" bold>Enrollment settings</Typography></Grid>
        {error ? <Grid item xs={12}><Alert severity="error">{error}</Alert></Grid> : null}
        {saved ? <Grid item xs={12}><Alert severity="success" onClose={() => setSaved(false)}>Saved.</Alert></Grid> : null}
        {!s ? <Grid item xs={12}><Skeleton height={300} /></Grid> : (
          <Grid item xs={12} md={8}>
            <Card>
              <Stack spacing={3}>
                <FormControlLabel control={<Switch checked={s.accepting} onChange={set("accepting")} />} label="Taking applications on our online application page" />
                {link ? (
                  <Typography variant="bodyRegular">
                    Application page: <Link href={link}>{link}</Link>. Put this link on your website and in your inquiry replies.
                  </Typography>
                ) : <Typography variant="bodySmall" lightened>Save once to get your application page's link.</Typography>}
                <TextField label="Programs (one per line)" multiline minRows={3} value={s.programs} onChange={set("programs")} helperText="For example: Toddler, Primary, Elementary" />
                <TextField label="Sessions (one per line)" multiline minRows={2} value={s.sessions} onChange={set("sessions")} helperText="For example: 2027-28 school year, Summer 2027" />
                <TextField label="Welcome text on the application page" multiline minRows={3} value={s.intro} onChange={set("intro")} />
                <TextField label="Email us when a family applies" value={s.notifyEmail} onChange={set("notifyEmail")}
                  helperText="The email only says that someone applied, with a link. Family details stay in MyWildflower." />
                <FormControlLabel control={<Switch checked={s.charter} onChange={set("charter")} />} label="We are a charter school" />
                {!s.charter ? (
                  <FormControlLabel control={<Switch checked={s.askEquity} onChange={set("askEquity")} />}
                    label="Ask families the optional race and ethnicity question (helps us see who we serve)" />
                ) : (
                  <Typography variant="bodySmall" lightened>Charter applications don't ask about race or ethnicity; your charter's enrollment rules apply.</Typography>
                )}
                <Stack direction="row"><Button small disabled={saving} onClick={save}><Typography variant="bodySmall" bold light>{saving ? "Saving…" : "Save"}</Typography></Button></Stack>
              </Stack>
            </Card>
          </Grid>
        )}
      </Grid>
    </PageContainer>
  );
}

export async function getServerSideProps({ locale }) {
  return { props: { ...(await serverSideTranslations(locale, ["common"])) } };
}

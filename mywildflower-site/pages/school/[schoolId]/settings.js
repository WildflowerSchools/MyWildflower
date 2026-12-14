// School settings: how the school has set up its own MyWildflower, in tabs so every setting has a place (Matt, Dec 14
// 2026): Applications (which admissions system the school uses and, for MyWildflower, the application page itself),
// Enrollment forms (the forms families fill out and the school's document for each), Tuition and payments (where the
// tuition plan, scales and Stripe are set), Staff and payroll (the payroll system) and Calendar (the calendar feed). More settings join here as the app grows.
import { useEffect, useState } from "react";
import { useRouter } from "next/router";
import { serverSideTranslations } from "next-i18next/serverSideTranslations";
import { Alert, FormControlLabel, Radio, RadioGroup, Skeleton, Switch, Tab, Tabs, TextField } from "@mui/material";
import { PageContainer, Card, Grid, Stack, Typography, Button, Link, Icon } from "@ui";
import useSchool from "@hooks/useSchool";
import useAuth from "@lib/utils/useAuth";
import { enrollmentApi } from "@lib/enrollment";
import CalendarConnect from "@components/CalendarConnect";
import SetupTab from "@components/enrollment/SetupTab";
import PayrollSettings from "@components/staff/PayrollSettings";
import TcConnect from "@components/tc/TcConnect";

const TABS = [["applications", "Applications"], ["forms", "Enrollment forms"], ["tuition", "Tuition and payments"], ["staff", "Staff and payroll"], ["calendar", "Calendar"]];

const lines = (s) => s.split("\n").map((x) => x.trim()).filter(Boolean);

const SYSTEMS = [
  {
    value: "transparent_classroom",
    label: "Transparent Classroom",
    about: "Families apply and enroll in Transparent Classroom. Connect it below and your students, families and applications show in Families.",
  },
  {
    value: "mywildflower",
    label: "MyWildflower",
    about: "Families apply on your own MyWildflower application page and show up on your enrollment board.",
  },
  { value: "other", label: "Something else", about: "Another system, or paper and email." },
];

export default function SchoolSettings() {
  const router = useRouter();
  const { schoolId } = router.query;
  useAuth("/login");
  const { data: school } = useSchool(schoolId);
  const schoolName = school?.data?.attributes?.name;
  const tab = TABS.some(([k]) => k === router.query.tab) ? router.query.tab : "applications";
  const setTab = (t) => router.replace({ pathname: router.pathname, query: { schoolId, tab: t } }, undefined, { shallow: true });
  const [s, setS] = useState(null);
  const [raw, setRaw] = useState(null);
  const [error, setError] = useState(null);
  const [saved, setSaved] = useState(false);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!schoolId) return;
    enrollmentApi.board(schoolId).then((b) => {
      const x = b.settings || {};
      setRaw(x);
      setS({
        admissions: x.admissions || "", admissionsOther: x.admissionsOther || "", afterSubmitUrl: x.afterSubmitUrl || "",
        slug: x.slug, accepting: !!x.accepting, programs: (x.programs || []).join("\n"), sessions: (x.sessions || []).join("\n"),
        intro: x.intro || "", notifyEmail: x.notifyEmail || "", askEquity: x.askEquity !== false, charter: !!x.charter,
      });
    }, (e) => setError(e.message));
  }, [schoolId]);

  const save = async () => {
    setSaving(true); setError(null); setSaved(false);
    try {
      const r = await enrollmentApi.saveSettings(schoolId, {
        ...s, schoolName, admissions: s.admissions || null, programs: lines(s.programs), sessions: lines(s.sessions),
      });
      setS({ ...s, slug: r.slug, accepting: !!r.accepting }); setRaw((x) => ({ ...x, ...r })); setSaved(true);
    } catch (e) { setError(e.message); } finally { setSaving(false); }
  };
  const set = (k) => (e) => setS({ ...s, [k]: e.target.type === "checkbox" ? e.target.checked : e.target.value });
  const link = s?.slug && typeof window !== "undefined" ? `${window.location.origin}/apply/${s.slug}` : null;
  const mw = s?.admissions === "mywildflower";

  return (
    <PageContainer title="School settings">
      <Grid container spacing={4}>
        <Grid item xs={12}>
          <Stack spacing={1}>
            <Typography variant="h3" bold>School settings</Typography>
            <Typography variant="bodyLarge" lightened>How {schoolName || "your school"} has set up MyWildflower.</Typography>
          </Stack>
        </Grid>
        {error ? <Grid item xs={12}><Alert severity="error" onClose={() => setError(null)}>{error}</Alert></Grid> : null}
        {saved ? <Grid item xs={12}><Alert severity="success" onClose={() => setSaved(false)}>Saved.</Alert></Grid> : null}
        <Grid item xs={12}>
          <Tabs value={tab} onChange={(_, t) => setTab(t)} variant="scrollable" scrollButtons="auto" sx={{ borderBottom: "1px solid #E5E5E5" }}>
            {TABS.map(([k, l]) => <Tab key={k} value={k} label={l} />)}
          </Tabs>
        </Grid>

        {tab === "forms" ? (
          <Grid item xs={12}>
            {!raw ? <Skeleton height={300} /> : <SetupTab inSettings schoolId={schoolId} settings={raw} onSaved={(formDocs) => setRaw((r) => ({ ...r, formDocs }))} />}
          </Grid>
        ) : null}

        {tab === "tuition" ? (
          <Grid item xs={12} md={8}>
            <Card>
              <Stack spacing={2}>
                <Stack direction="row" spacing={2} alignItems="center">
                  <Icon type="wallet" variant="primary" />
                  <Typography variant="h4" bold>Tuition and payments</Typography>
                </Stack>
                <Typography variant="bodyRegular"><Link href={`/school/${schoolId}/finance/tuition?view=plan`}>The year's billing plan</Link>: number of payments, due dates, deposit, late fee and sibling discount.</Typography>
                <Typography variant="bodyRegular"><Link href={`/school/${schoolId}/finance/tuition?view=setup`}>Tuition scales and the Stripe connection</Link>. The scales come from the tuition plan the board adopts in the <Link href={`/school/${schoolId}/plan`}>annual plan</Link>.</Typography>
              </Stack>
            </Card>
          </Grid>
        ) : null}

        {tab === "staff" ? (
          <Grid item xs={12} md={8}><PayrollSettings schoolId={schoolId} /></Grid>
        ) : null}

        {tab === "applications" ? (
        <Grid item xs={12} md={8}>
          {!s ? <Skeleton height={300} /> : (
            <Card>
              <Stack spacing={3}>
                <Stack direction="row" spacing={2} alignItems="center">
                  <Icon type="user" variant="primary" />
                  <Typography variant="h4" bold>Applications and enrollment</Typography>
                </Stack>
                <Typography variant="bodyRegular" bold>Where do families apply to your school?</Typography>
                <RadioGroup value={s.admissions} onChange={set("admissions")}>
                  {SYSTEMS.map((o) => (
                    <FormControlLabel
                      key={o.value}
                      value={o.value}
                      control={<Radio />}
                      sx={{ alignItems: "flex-start", mb: 1, "& .MuiRadio-root": { pt: 0.5 } }}
                      label={
                        <Stack spacing={0.25}>
                          <Typography variant="bodyRegular" bold>{o.label}</Typography>
                          <Typography variant="bodySmall" lightened>{o.about}</Typography>
                        </Stack>
                      }
                    />
                  ))}
                </RadioGroup>
                {s.admissions === "other" ? (
                  <TextField label="Which system?" value={s.admissionsOther} onChange={set("admissionsOther")} />
                ) : null}

                {raw?.admissions === "transparent_classroom" ? <TcConnect schoolId={schoolId} /> : null}
                {s.admissions === "transparent_classroom" && raw?.admissions !== "transparent_classroom" ? (
                  <Typography variant="bodySmall" lightened>Save, then connect your Transparent Classroom here.</Typography>
                ) : null}

                {mw ? (
                  <Stack spacing={3} sx={{ borderTop: "1px solid #EEE", pt: 3 }}>
                    <Typography variant="bodyRegular" bold>Your application page</Typography>
                    <FormControlLabel control={<Switch checked={s.accepting} onChange={set("accepting")} />} label="Taking applications now" />
                    {link ? (
                      <Typography variant="bodyRegular">
                        Families apply at <Link href={link}>{link}</Link>. Put this link on your website and in your replies to inquiries.
                      </Typography>
                    ) : <Typography variant="bodySmall" lightened>Save once to get your application page's link.</Typography>}
                    <TextField
                      label="After a family applies, send them to"
                      placeholder="https://www.yourschool.org/thank-you"
                      value={s.afterSubmitUrl}
                      onChange={set("afterSubmitUrl")}
                      helperText="A page on your own website, such as a thank-you page or how to book a visit. Leave empty to show a thank-you message on the application page."
                    />
                    <TextField label="Programs (one per line)" multiline minRows={3} value={s.programs} onChange={set("programs")}
                      helperText="Use the same names as your annual plan, so enrolled children count toward it." />
                    <TextField label="School years and sessions (one per line)" multiline minRows={2} value={s.sessions} onChange={set("sessions")}
                      helperText="For example: 2027-28, Summer 2027" />
                    <TextField label="Welcome text at the top of the application" multiline minRows={3} value={s.intro} onChange={set("intro")} />
                    <TextField label="Email us when a family applies" value={s.notifyEmail} onChange={set("notifyEmail")}
                      helperText="The email only says that someone applied, with a link. Family details stay in MyWildflower." />
                    <FormControlLabel control={<Switch checked={s.charter} onChange={set("charter")} />} label="We are a charter school" />
                    {!s.charter ? (
                      <FormControlLabel control={<Switch checked={s.askEquity} onChange={set("askEquity")} />}
                        label="Ask families the optional race and ethnicity question (helps us see who we serve)" />
                    ) : (
                      <Typography variant="bodySmall" lightened>Charter applications don't ask about race or ethnicity; your charter's enrollment rules apply.</Typography>
                    )}
                  </Stack>
                ) : null}

                <Stack direction="row">
                  <Button small disabled={saving} onClick={save}><Typography variant="bodySmall" bold light>{saving ? "Saving…" : "Save"}</Typography></Button>
                </Stack>
              </Stack>
            </Card>
          )}
        </Grid>
        ) : null}

        {tab === "calendar" ? (
        <Grid item xs={12} md={8}>
          <Card>
            <Stack spacing={2}>
              <Stack direction="row" spacing={2} alignItems="center">
                <Icon type="calendar" variant="primary" />
                <Typography variant="h4" bold>Calendar</Typography>
              </Stack>
              <Typography variant="bodyRegular" lightened>
                Put checklist due dates and board meetings in your own calendar.
              </Typography>
              <CalendarConnect />
            </Stack>
          </Card>
        </Grid>
        ) : null}
      </Grid>
    </PageContainer>
  );
}

export async function getServerSideProps({ locale }) {
  return { props: { ...(await serverSideTranslations(locale, ["common"])) } };
}

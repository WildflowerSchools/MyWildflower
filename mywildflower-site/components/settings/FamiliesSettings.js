// Families settings: where families apply (Transparent Classroom, MyWildflower's own application page, or something
// else) and the enrollment forms the school uses. Shown in Families > Settings and School settings > Families.
import { useEffect, useState } from "react";
import { Alert, FormControlLabel, Radio, RadioGroup, Skeleton, Switch, TextField } from "@mui/material";
import { Card, Stack, Typography, Button, Link, Icon } from "@ui";
import useSchool from "@hooks/useSchool";
import { enrollmentApi } from "@lib/enrollment";
import SetupTab from "@components/enrollment/SetupTab";
import TcConnect from "@components/tc/TcConnect";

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

function Applications({ schoolId, raw, onSaved }) {
  const { data: school } = useSchool(schoolId);
  const schoolName = school?.data?.attributes?.name;
  const [s, setS] = useState(null);
  const [error, setError] = useState(null);
  const [saved, setSaved] = useState(false);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (s) return; // filled once; after a save the form already shows what was saved
    const x = raw || {};
    setS({
      admissions: x.admissions || "", admissionsOther: x.admissionsOther || "", afterSubmitUrl: x.afterSubmitUrl || "",
      slug: x.slug, accepting: !!x.accepting, programs: (x.programs || []).join("\n"), sessions: (x.sessions || []).join("\n"),
      intro: x.intro || "", notifyEmail: x.notifyEmail || "", askEquity: x.askEquity !== false, charter: !!x.charter,
    });
  }, [raw, s]);

  if (!s) return <Skeleton height={300} />;
  const save = async () => {
    setSaving(true); setError(null); setSaved(false);
    try {
      const r = await enrollmentApi.saveSettings(schoolId, {
        ...s, schoolName, admissions: s.admissions || null, programs: lines(s.programs), sessions: lines(s.sessions),
      });
      setS({ ...s, slug: r.slug, accepting: !!r.accepting });
      onSaved(r);
      setSaved(true);
    } catch (e) { setError(e.message); } finally { setSaving(false); }
  };
  const set = (k) => (e) => setS({ ...s, [k]: e.target.type === "checkbox" ? e.target.checked : e.target.value });
  const link = s.slug && typeof window !== "undefined" ? `${window.location.origin}/apply/${s.slug}` : null;
  const mw = s.admissions === "mywildflower";

  return (
    <Card>
      <Stack spacing={3}>
        <Stack direction="row" spacing={2} alignItems="center">
          <Icon type="user" variant="primary" />
          <Typography variant="h4" bold>Applications</Typography>
        </Stack>
        {error ? <Alert severity="error" onClose={() => setError(null)}>{error}</Alert> : null}
        {saved ? <Alert severity="success" onClose={() => setSaved(false)}>Saved.</Alert> : null}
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
  );
}

export default function FamiliesSettings({ schoolId }) {
  const [raw, setRaw] = useState(null);
  const [error, setError] = useState(null);
  useEffect(() => {
    if (!schoolId) return;
    enrollmentApi.board(schoolId).then((b) => setRaw(b.settings || {}), (e) => setError(e.message));
  }, [schoolId]);
  if (error) return <Alert severity="error">{error}</Alert>;
  if (!raw) return <Skeleton height={300} />;
  return (
    <Stack spacing={4}>
      <Applications schoolId={schoolId} raw={raw} onSaved={(r) => setRaw((x) => ({ ...x, ...r }))} />
      <Stack spacing={2}>
        <Stack direction="row" spacing={2} alignItems="center">
          <Icon type="fileBlank" variant="primary" />
          <Typography variant="h4" bold>Enrollment forms</Typography>
        </Stack>
        <SetupTab inSettings schoolId={schoolId} settings={raw} onSaved={(formDocs) => setRaw((r) => ({ ...r, formDocs }))} />
      </Stack>
    </Stack>
  );
}

// A school's documents: its own Google Docs, Sheets and Slides. Start one from a Wildflower template
// (MyWildflower makes the school's copy in Google Drive and shares it with everyone at the school), or
// add one the school already has. Each opens inside MyWildflower for editing together.
import { useCallback, useEffect, useState } from "react";
import { useRouter } from "next/router";
import { serverSideTranslations } from "next-i18next/serverSideTranslations";
import { Alert, Chip, Skeleton, TextField } from "@mui/material";
import { PageContainer, Card, Grid, Stack, Typography, Button, Link } from "@ui";
import useSchool from "@hooks/useSchool";
import useAuth from "@lib/utils/useAuth";
import { docsApi, DOC_STAGES, kindLabel, when } from "@lib/schoolDocs";
import SchoolAgreements from "@components/school/SchoolAgreements";
import { formsApi } from "@lib/forms";
import SchoolWorksheets from "@components/school/SchoolWorksheets";

export default function SchoolDocuments() {
  const router = useRouter();
  const { schoolId } = router.query;
  useAuth("/login");
  const { data: school } = useSchool(schoolId);
  const schoolName = school?.data?.attributes?.name;
  const [docs, setDocs] = useState(null);
  const [templates, setTemplates] = useState(null);
  const [error, setError] = useState(null);
  const [notice, setNotice] = useState(null);
  const [making, setMaking] = useState(null);
  const [link, setLink] = useState("");
  // ?from=<membership request response>: open "Send an agreement" with its signers filled in.
  const [prefill, setPrefill] = useState(null);
  useEffect(() => {
    const from = router.query.from;
    if (!from || typeof from !== "string") return;
    formsApi.response(from).then(({ response }) => {
      if (response?.formKey !== "membership_request" || response.schoolKey !== schoolId) return;
      setPrefill({ match: /membership/i, signers: response.answers?.signers || [], from: "the membership agreement request" });
    }).catch(() => {});
  }, [router.query.from, schoolId]);

  const load = useCallback(async () => {
    if (!schoolId) return;
    try {
      const [d, t] = await Promise.all([docsApi.list(schoolId), docsApi.templates()]);
      setDocs(d);
      setTemplates(t.templates);
    } catch (e) {
      setError(e.message);
    }
  }, [schoolId]);
  useEffect(() => {
    load();
  }, [load]);

  const add = async (body, key) => {
    setMaking(key);
    setError(null);
    setNotice(null);
    try {
      const r = await docsApi.add({ schoolKey: schoolId, schoolName, ...body });
      setNotice(
        (r.shared
          ? `Made "${r.document.title}" and shared it with ${r.shared} ${r.shared === 1 ? "person" : "people"} at the school.`
          : `Added "${r.document.title}".`) +
          (r.prefilled?.filled ? " Your school's facts from your School profile are already filled in." : "") +
          (r.prefilled?.message ? ` ${r.prefilled.message}` : "")
      );
      setLink("");
      router.push(`/school/${schoolId}/documents/${r.document.id}`);
    } catch (e) {
      setError(e.message);
    } finally {
      setMaking(null);
    }
  };

  const existing = new Set((docs?.documents || []).map((d) => d.templateKey).filter(Boolean));

  return (
    <PageContainer title="School documents">
      <Grid container spacing={6}>
        <Grid item xs={12}>
          <Stack spacing={1}>
            <Typography variant="h3" bold>
              School documents
            </Typography>
            <Typography variant="bodyLarge" lightened>
              {schoolName ? `${schoolName}'s` : "Your school's"} own Google Docs, Sheets and Slides. Everyone at the school
              can open and edit them here, together.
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
        {docs && !docs.driveConnected ? (
          <Grid item xs={12}>
            <Alert severity="info">Google Drive isn't connected to MyWildflower yet, so new documents can't be made.</Alert>
          </Grid>
        ) : null}

        <Grid item xs={12}>
          <Card>
            <Stack spacing={3}>
              <Typography variant="h4" bold>
                Your documents
              </Typography>
              {!docs ? (
                <Skeleton height={80} />
              ) : docs.documents.length ? (
                docs.documents.map((d) => (
                  <Stack
                    key={d.id}
                    direction={{ xs: "column", sm: "row" }}
                    spacing={2}
                    justifyContent="space-between"
                    alignItems={{ sm: "center" }}
                    sx={{ borderTop: "1px solid #EAEAEA", pt: 2 }}
                  >
                    <Stack spacing={0.5}>
                      <Stack direction="row" spacing={1} alignItems="center">
                        <Chip size="small" variant="outlined" label={kindLabel(d.kind)} />
                        <Link href={`/school/${schoolId}/documents/${d.id}`}>
                          <Typography variant="bodyRegular" bold highlight>
                            {d.title}
                          </Typography>
                        </Link>
                      </Stack>
                      <Typography variant="bodySmall" lightened>
                        {d.reachable === false
                          ? "MyWildflower can't open this file in Google Drive any more."
                          : d.editedAt
                          ? `Edited ${when(d.editedAt)}${d.editedBy ? ` by ${d.editedBy}` : ""}`
                          : `Added ${when(d.createdAt)}`}
                      </Typography>
                    </Stack>
                    <Stack direction="row" spacing={1}>
                      <Link href={`/school/${schoolId}/documents/${d.id}`}>
                        <Button small variant="light">
                          <Typography variant="bodySmall" bold>
                            Open
                          </Typography>
                        </Button>
                      </Link>
                    </Stack>
                  </Stack>
                ))
              ) : (
                <Typography variant="bodyRegular" lightened>
                  No documents yet. Start one from a Wildflower template below.
                </Typography>
              )}
            </Stack>
          </Card>
        </Grid>

        <Grid item xs={12}>
          <SchoolWorksheets schoolId={schoolId} schoolName={schoolName} />
        </Grid>

        <Grid item xs={12}>
          <div id="agreements" />
          <SchoolAgreements schoolId={schoolId} schoolName={schoolName} prefill={prefill} />
        </Grid>

        <Grid item xs={12}>
          <Stack spacing={1}>
            <Typography variant="h4" bold>
              Start from a Wildflower template
            </Typography>
            <Typography variant="bodyRegular" lightened>
              MyWildflower makes your school's own copy and shares it with everyone at the school. Nobody has to "make a
              copy" or move files around.
            </Typography>
          </Stack>
        </Grid>
        {!templates ? (
          <Grid item xs={12}>
            <Skeleton height={120} />
          </Grid>
        ) : templates.length ? (
          templates.map((t) => (
            <Grid item xs={12} sm={6} md={4} key={t.key}>
              <Card sx={{ height: "100%" }}>
                <Stack spacing={2} sx={{ height: "100%" }} justifyContent="space-between">
                  <Stack spacing={1}>
                    <Stack direction="row" spacing={1} flexWrap="wrap" useFlexGap>
                      <Chip size="small" variant="outlined" label={kindLabel(t.kind)} />
                      {t.stages.map((s) => (
                        <Chip key={s} size="small" label={DOC_STAGES.find((x) => x.value === s)?.label ?? s} />
                      ))}
                    </Stack>
                    <Typography variant="bodyLarge" bold>
                      {t.title}
                    </Typography>
                    {t.about ? (
                      <Typography variant="bodySmall" lightened>
                        {t.about}
                      </Typography>
                    ) : null}
                  </Stack>
                  <Button
                    small
                    variant={existing.has(t.key) ? "text" : "light"}
                    disabled={!!making || (docs && !docs.driveConnected)}
                    onClick={() => add({ templateKey: t.key }, t.key)}
                  >
                    <Typography variant="bodySmall" bold>
                      {making === t.key ? "Making your copy…" : existing.has(t.key) ? "Make another copy" : "Make our copy"}
                    </Typography>
                  </Button>
                </Stack>
              </Card>
            </Grid>
          ))
        ) : (
          <Grid item xs={12}>
            <Typography variant="bodyRegular" lightened>
              No templates have been added yet.
            </Typography>
          </Grid>
        )}

        <Grid item xs={12} md={8}>
          <Card variant="lightened">
            <Stack spacing={2}>
              <Typography variant="bodyLarge" bold>
                Add a Google file you already have
              </Typography>
              <Stack direction={{ xs: "column", sm: "row" }} spacing={2}>
                <TextField
                  size="small"
                  fullWidth
                  placeholder="Paste a Google Docs, Sheets or Slides link"
                  value={link}
                  onChange={(e) => setLink(e.target.value)}
                />
                <Button small variant="light" disabled={!link.trim() || !!making} onClick={() => add({ link }, "link")}>
                  <Typography variant="bodySmall" bold>
                    {making === "link" ? "Adding…" : "Add"}
                  </Typography>
                </Button>
              </Stack>
              <Typography variant="bodySmall" lightened>
                MyWildflower lists it here; who can open it is still set in Google Drive.
              </Typography>
            </Stack>
          </Card>
        </Grid>
      </Grid>
    </PageContainer>
  );
}

export async function getServerSideProps({ locale }) {
  return { props: { ...(await serverSideTranslations(locale, ["common"])) } };
}

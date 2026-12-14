// Support@ for one school: ask Wildflower for help, and see every request the school has open and
// where it stands. Everyone at the school sees the school's requests.
import { useCallback, useEffect, useState } from "react";
import { useRouter } from "next/router";
import { serverSideTranslations } from "next-i18next/serverSideTranslations";
import { Alert, Chip, MenuItem, Skeleton, TextField, ToggleButton, ToggleButtonGroup } from "@mui/material";
import { PageContainer, Card, Grid, Stack, Typography, Button, Link, Icon } from "@ui";
import useSchool from "@hooks/useSchool";
import useAuth from "@lib/utils/useAuth";
import { supportApi, statusColor, statusLabel, when, useSupportMe } from "@lib/support";

export default function SchoolSupport() {
  const router = useRouter();
  const { schoolId } = router.query;
  useAuth("/login");
  const { data: school } = useSchool(schoolId);
  const schoolName = school?.data?.attributes?.name;
  const me = useSupportMe();
  const [show, setShow] = useState("open");
  const [list, setList] = useState(null);
  const [error, setError] = useState(null);
  const [form, setForm] = useState({ topic: "", title: "", body: "", shareWithNetwork: "" });
  const [busy, setBusy] = useState(false);
  const [sent, setSent] = useState(null);

  const load = useCallback(async () => {
    if (!schoolId) return;
    try {
      setList(await supportApi.list({ school: schoolId, status: show === "all" ? "all" : undefined, limit: 50 }));
    } catch (e) {
      setError(e.message);
    }
  }, [schoolId, show]);
  useEffect(() => {
    load();
  }, [load]);

  const ask = async (e) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const r = await supportApi.ask({ schoolKey: schoolId, schoolName, ...form, pagePath: router.asPath });
      setForm({ topic: "", title: "", body: "", shareWithNetwork: "" });
      setSent(r);
      load();
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };

  const canAsk = me && (me.schoolKeys?.includes(schoolId) || me.isTeam);

  return (
    <PageContainer title="Support@">
      <Grid container spacing={6}>
        <Grid item xs={12}>
          <Stack spacing={1}>
            <Typography variant="h3" bold>
              Support@
            </Typography>
            <Typography variant="bodyLarge" lightened>
              Ask Wildflower for help with anything{schoolName ? ` at ${schoolName}` : ""}, and see where
              each request stands. Everyone at the school can see and add to these requests.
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

        <Grid item xs={12} md={5}>
          <Card>
            <form onSubmit={ask}>
              <Stack spacing={4}>
                <Stack direction="row" spacing={3} alignItems="center">
                  <Icon type="homeHeart" variant="primary" />
                  <Typography variant="h4" bold>
                    Ask for help
                  </Typography>
                </Stack>
                {sent ? (
                  <Alert severity="success" onClose={() => setSent(null)}>
                    Sent as request #{sent.number}. Wildflower will reply here, and you'll get an email.
                  </Alert>
                ) : null}
                {me && !canAsk ? (
                  <Alert severity="info">You can ask for help for your own school.</Alert>
                ) : null}
                <TextField
                  select
                  label="What is it about?"
                  value={form.topic}
                  onChange={(e) => setForm({ ...form, topic: e.target.value })}
                  required
                  fullWidth
                >
                  {(me?.topics || []).map((t) => (
                    <MenuItem key={t.key} value={t.key}>
                      {t.label}
                    </MenuItem>
                  ))}
                </TextField>
                <TextField
                  label="In a sentence"
                  value={form.title}
                  onChange={(e) => setForm({ ...form, title: e.target.value })}
                  inputProps={{ maxLength: 300 }}
                  required
                  fullWidth
                />
                <TextField
                  label="What do you need?"
                  value={form.body}
                  onChange={(e) => setForm({ ...form, body: e.target.value })}
                  multiline
                  minRows={5}
                  required
                  fullWidth
                  helperText="Say what you've tried and any dates that matter."
                />
                <Stack spacing={1}>
                  <Typography variant="bodyRegular">
                    Is this something you think other schools might be interested in too? Can we share your question and answer with the network?
                  </Typography>
                  <TextField
                    select
                    label="Share with the network"
                    value={form.shareWithNetwork}
                    onChange={(e) => setForm({ ...form, shareWithNetwork: e.target.value })}
                    required
                    sx={{ maxWidth: 260 }}
                  >
                    <MenuItem value="yes">Yes</MenuItem>
                    <MenuItem value="no">No</MenuItem>
                    <MenuItem value="not_sure">Not sure</MenuItem>
                  </TextField>
                </Stack>
                <Button type="submit" disabled={busy || !canAsk || !form.topic || !form.title.trim() || !form.body.trim() || !form.shareWithNetwork}>
                  <Typography variant="bodyRegular" bold light>
                    {busy ? "Sending…" : "Send to Wildflower"}
                  </Typography>
                </Button>
              </Stack>
            </form>
          </Card>
        </Grid>

        <Grid item xs={12} md={7}>
          <Stack spacing={3}>
          <Card>
            <Stack spacing={1.5}>
              <Typography variant="h4" bold>Requests with their own form</Typography>
              <Typography variant="bodySmall" lightened>Each one opens a Support@ request with your answers.</Typography>
              <Link href={`/school/${schoolId}/forms/membership_request`}><Typography variant="bodyRegular">Network Membership Agreement request</Typography></Link>
              <Link href={`/school/${schoolId}/forms/tc_setup`}><Typography variant="bodyRegular">Transparent Classroom set-up</Typography></Link>
              <Link href={`/school/${schoolId}/forms/website_request`}><Typography variant="bodyRegular">School website and domain</Typography></Link>
            </Stack>
          </Card>
          <Card>
            <Stack spacing={4}>
              <Stack direction="row" justifyContent="space-between" alignItems="center" spacing={2}>
                <Typography variant="h4" bold>
                  Your school's requests
                </Typography>
                <ToggleButtonGroup size="small" exclusive value={show} onChange={(_, v) => v && setShow(v)}>
                  <ToggleButton value="open">Open</ToggleButton>
                  <ToggleButton value="all">All</ToggleButton>
                </ToggleButtonGroup>
              </Stack>
              {!list ? (
                Array.from({ length: 3 }, (_, i) => <Skeleton key={i} height={48} />)
              ) : !list.items.length ? (
                <Typography variant="bodyRegular" lightened>
                  {show === "open" ? "Nothing open right now." : "No requests yet."}
                </Typography>
              ) : (
                <Stack spacing={1}>
                  {list.items.map((r) => (
                    <Link key={r.id} href={`/school/${schoolId}/support/${r.id}`}>
                      <Stack
                        direction="row"
                        justifyContent="space-between"
                        alignItems="center"
                        spacing={2}
                        sx={{ py: 2, borderBottom: "1px solid #F0F0F0" }}
                      >
                        <Stack spacing={0.5} sx={{ minWidth: 0 }}>
                          <Typography variant="bodyRegular" bold sx={{ overflow: "hidden", textOverflow: "ellipsis" }}>
                            #{r.number} {r.title}
                          </Typography>
                          <Typography variant="bodySmall" lightened>
                            {r.topicLabel} · {r.requester.name || r.requester.email} · {when(r.lastActivityAt)}
                            {r.replies ? ` · ${r.replies} ${r.replies === 1 ? "reply" : "replies"}` : ""}
                          </Typography>
                        </Stack>
                        <Chip size="small" label={statusLabel(r.status)} color={statusColor(r.status)} />
                      </Stack>
                    </Link>
                  ))}
                </Stack>
              )}
            </Stack>
          </Card>
          </Stack>
        </Grid>
      </Grid>
    </PageContainer>
  );
}

export const getServerSideProps = async ({ locale }) => ({
  props: { ...(await serverSideTranslations(locale, ["common"])) },
});

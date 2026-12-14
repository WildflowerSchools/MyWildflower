// One Support@ request, seen by the school: the conversation, a reply box, and "mark done".
import { useCallback, useEffect, useState } from "react";
import { useRouter } from "next/router";
import { serverSideTranslations } from "next-i18next/serverSideTranslations";
import { Alert, Chip, Skeleton, TextField } from "@mui/material";
import { PageContainer, Card, Grid, Stack, Typography, Button, Link } from "@ui";
import useAuth from "@lib/utils/useAuth";
import { supportApi, statusColor, statusLabel, when } from "@lib/support";
import Conversation from "@components/support/Conversation";

export default function SupportRequest() {
  const router = useRouter();
  const { schoolId, requestId } = router.query;
  useAuth("/login");
  const [r, setR] = useState(null);
  const [error, setError] = useState(null);
  const [reply, setReply] = useState("");
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    if (!requestId) return;
    try {
      setR(await supportApi.get(requestId));
    } catch (e) {
      setError(e.message);
    }
  }, [requestId]);
  useEffect(() => {
    load();
  }, [load]);

  const act = async (fn) => {
    setBusy(true);
    setError(null);
    try {
      setR(await fn());
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <PageContainer title="Support@">
      <Grid container spacing={6}>
        <Grid item xs={12}>
          <Link href={`/school/${schoolId}/support`}>
            <Typography variant="bodyRegular" highlight>
              ← All of your school's requests
            </Typography>
          </Link>
        </Grid>
        {error ? (
          <Grid item xs={12}>
            <Alert severity="error" onClose={() => setError(null)}>
              {error}
            </Alert>
          </Grid>
        ) : null}
        {!r ? (
          <Grid item xs={12}>
            <Skeleton height={240} />
          </Grid>
        ) : (
          <Grid item xs={12} md={9}>
            <Card>
              <Stack spacing={4}>
                <Stack direction="row" justifyContent="space-between" alignItems="flex-start" spacing={2}>
                  <Stack spacing={1}>
                    <Typography variant="h4" bold>
                      #{r.number} {r.title}
                    </Typography>
                    <Typography variant="bodySmall" lightened>
                      {r.topicLabel} · opened {when(r.createdAt)}
                      {r.assignedEmail ? ` · with ${r.assignedEmail}` : ""}
                      {r.shareWithNetwork ? ` · share with the network: ${r.shareWithNetwork === "yes" ? "yes" : r.shareWithNetwork === "no" ? "no" : "not sure"}` : ""}
                    </Typography>
                  </Stack>
                  <Chip label={statusLabel(r.status)} color={statusColor(r.status)} />
                </Stack>
                <Conversation request={r} />
                <TextField
                  label="Reply"
                  value={reply}
                  onChange={(e) => setReply(e.target.value)}
                  multiline
                  minRows={3}
                  fullWidth
                />
                <Stack direction="row" spacing={2} justifyContent="space-between">
                  <Button
                    disabled={busy || !reply.trim()}
                    onClick={() => act(async () => { const x = await supportApi.reply(r.id, reply); setReply(""); return x; })}
                  >
                    <Typography variant="bodyRegular" bold light>
                      Send reply
                    </Typography>
                  </Button>
                  {r.status === "done" ? (
                    <Button variant="lightened" disabled={busy} onClick={() => act(() => supportApi.update(r.id, { status: "new" }))}>
                      <Typography variant="bodyRegular" bold>
                        Reopen
                      </Typography>
                    </Button>
                  ) : (
                    <Button variant="lightened" disabled={busy} onClick={() => act(() => supportApi.update(r.id, { status: "done" }))}>
                      <Typography variant="bodyRegular" bold>
                        Mark done
                      </Typography>
                    </Button>
                  )}
                </Stack>
              </Stack>
            </Card>
          </Grid>
        )}
      </Grid>
    </PageContainer>
  );
}

export const getServerSideProps = async ({ locale }) => ({
  props: { ...(await serverSideTranslations(locale, ["common"])) },
});

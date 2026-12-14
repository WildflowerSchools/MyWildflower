// A school's agreements to sign (SignWell): where each stands, who has signed, and the signed copy once
// everyone has. The support team can send any agreement; a school sends the ones marked for schools.
import { useCallback, useEffect, useState } from "react";
import { Alert, Chip, MenuItem, Skeleton, TextField } from "@mui/material";
import { Card, Stack, Typography, Button } from "@ui";
import { signApi, STATUS, signerStatus } from "@lib/signatures";
import { when } from "@lib/schoolDocs";

export default function SchoolAgreements({ schoolId, schoolName, prefill }) {
  const [data, setData] = useState(null);
  const [error, setError] = useState(null);
  const [notice, setNotice] = useState(null);
  const [form, setForm] = useState(null);
  const [busy, setBusy] = useState(null);

  const load = useCallback(async () => {
    if (!schoolId) return;
    try {
      setData(await signApi.list(schoolId));
    } catch (e) {
      setError(e.message);
    }
  }, [schoolId]);
  useEffect(() => {
    load();
  }, [load]);

  // Opened from a form (the membership agreement request): pick the matching agreement and fill in its
  // signers, in the order the form listed them. Nothing is sent until someone presses Send.
  const [prefilled, setPrefilled] = useState(false);
  useEffect(() => {
    if (!prefill || prefilled || !data?.templates?.length || !data.signWellConnected) return;
    const t = data.templates.find((x) => prefill.match.test(x.key) || prefill.match.test(x.title));
    setPrefilled(true);
    if (!t) {
      setNotice(null);
      setError("The membership agreement isn't available to send from here. Check Signing templates.");
      return;
    }
    const signers = {};
    t.placeholders.forEach((p, i) => {
      const s = prefill.signers[i];
      if (s) signers[p] = { name: s.name || "", email: s.email || "" };
    });
    setForm({ templateKey: t.key, signers, message: "" });
    setNotice(`Filled in from ${prefill.from}. Check the signers, then send.`);
    if (typeof document !== "undefined") document.getElementById("agreements")?.scrollIntoView({ behavior: "smooth" });
  }, [prefill, prefilled, data]);

  const act = async (key, fn, ok) => {
    setBusy(key);
    setError(null);
    setNotice(null);
    try {
      await fn();
      if (ok) setNotice(ok);
      await load();
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(null);
    }
  };

  const template = form && data?.templates.find((t) => t.key === form.templateKey);
  const ready = template && template.placeholders.every((p) => form.signers[p]?.name?.trim() && /\S+@\S+\.\S+/.test(form.signers[p]?.email || ""));
  const openPdf = async (id) => {
    try {
      const r = await signApi.pdf(id);
      window.open(r.url, "_blank", "noopener");
    } catch (e) {
      setError(e.message);
    }
  };

  return (
    <Card>
      <Stack spacing={3}>
        <Stack direction={{ xs: "column", sm: "row" }} justifyContent="space-between" spacing={2}>
          <Stack spacing={0.5}>
            <Typography variant="h4" bold>
              Agreements to sign
            </Typography>
            <Typography variant="bodySmall" lightened>
              Sent for e-signature through SignWell. Each signer gets an email with a link; the signed copy is added to your
              documents when everyone has signed.
            </Typography>
          </Stack>
          {data?.templates?.length && data.signWellConnected && !form ? (
            <Button small variant="light" onClick={() => setForm({ templateKey: data.templates[0].key, signers: {}, message: "" })}>
              <Typography variant="bodySmall" bold>
                Send an agreement
              </Typography>
            </Button>
          ) : null}
        </Stack>
        {error ? <Alert severity="error" onClose={() => setError(null)}>{error}</Alert> : null}
        {notice ? <Alert severity="success" onClose={() => setNotice(null)}>{notice}</Alert> : null}
        {data && !data.signWellConnected ? <Alert severity="info">SignWell isn't connected to MyWildflower yet.</Alert> : null}
        {data?.testMode && data.signWellConnected ? (
          <Alert severity="warning">
            Test mode: agreements sent from here are marked as tests in SignWell and aren't legally binding yet.
          </Alert>
        ) : null}

        {form ? (
          <Card variant="lightened">
            <Stack spacing={2}>
              <TextField size="small" select label="Agreement" value={form.templateKey}
                onChange={(e) => setForm({ ...form, templateKey: e.target.value })}>
                {data.templates.map((t) => (
                  <MenuItem key={t.key} value={t.key}>{t.title}</MenuItem>
                ))}
              </TextField>
              {template?.about ? <Typography variant="bodySmall" lightened>{template.about}</Typography> : null}
              {template?.placeholders.map((p) => (
                <Stack key={p} direction={{ xs: "column", sm: "row" }} spacing={2} alignItems={{ sm: "center" }}>
                  <Typography variant="bodySmall" bold sx={{ minWidth: 120 }}>{p}</Typography>
                  <TextField size="small" label="Name" value={form.signers[p]?.name || ""}
                    onChange={(e) => setForm({ ...form, signers: { ...form.signers, [p]: { ...form.signers[p], name: e.target.value } } })} />
                  <TextField size="small" label="Email" value={form.signers[p]?.email || ""} sx={{ flexGrow: 1 }}
                    onChange={(e) => setForm({ ...form, signers: { ...form.signers, [p]: { ...form.signers[p], email: e.target.value } } })} />
                </Stack>
              ))}
              <TextField size="small" label="Note in the email (optional)" multiline minRows={2} value={form.message}
                onChange={(e) => setForm({ ...form, message: e.target.value })} />
              <Stack direction="row" spacing={2}>
                <Button small disabled={!ready || busy === "send"}
                  onClick={() => act("send", () => signApi.send({ schoolKey: schoolId, schoolName, ...form }), "Sent. Each signer gets an email from SignWell.").then(() => setForm(null))}>
                  <Typography variant="bodySmall" bold light>{busy === "send" ? "Sending…" : "Send for signature"}</Typography>
                </Button>
                <Button small variant="text" onClick={() => setForm(null)}>
                  <Typography variant="bodySmall">Cancel</Typography>
                </Button>
              </Stack>
            </Stack>
          </Card>
        ) : null}

        {!data ? (
          <Skeleton height={60} />
        ) : data.requests.length ? (
          data.requests.map((r) => {
            const st = STATUS[r.status] ?? STATUS.sent;
            const open = ["sent", "viewed", "signed"].includes(r.status);
            return (
              <Stack key={r.id} spacing={1} sx={{ borderTop: "1px solid #EAEAEA", pt: 2 }}>
                <Stack direction={{ xs: "column", sm: "row" }} justifyContent="space-between" spacing={1}>
                  <Stack direction="row" spacing={1} alignItems="center" flexWrap="wrap" useFlexGap>
                    <Typography variant="bodyRegular" bold>{r.title}</Typography>
                    <Chip size="small" color={st.color} label={st.label} />
                    {r.testMode ? <Chip size="small" variant="outlined" label="Test" /> : null}
                  </Stack>
                  <Stack direction="row" spacing={1}>
                    {r.status === "completed" && r.signedFileUrl ? (
                      <a href={r.signedFileUrl} target="_blank" rel="noreferrer">
                        <Button small variant="light"><Typography variant="bodySmall" bold>Signed copy</Typography></Button>
                      </a>
                    ) : r.status === "completed" ? (
                      <Button small variant="light" onClick={() => openPdf(r.id)}><Typography variant="bodySmall" bold>Signed copy</Typography></Button>
                    ) : null}
                    {open ? (
                      <>
                        <Button small variant="text" disabled={!!busy} onClick={() => act(r.id, () => signApi.refresh(r.id))}>
                          <Typography variant="bodySmall">{busy === r.id ? "Checking…" : "Check now"}</Typography>
                        </Button>
                        <Button small variant="text" disabled={!!busy} onClick={() => act(r.id + "r", () => signApi.remind(r.id), "SignWell emailed a reminder to whoever hasn't signed.")}>
                          <Typography variant="bodySmall">Remind</Typography>
                        </Button>
                        <Button small variant="text" disabled={!!busy}
                          onClick={() => window.confirm("Cancel this agreement in SignWell? Signers can no longer sign it.") && act(r.id + "c", () => signApi.cancel(r.id), "Canceled.")}>
                          <Typography variant="bodySmall">Cancel</Typography>
                        </Button>
                      </>
                    ) : null}
                  </Stack>
                </Stack>
                <Typography variant="bodySmall" lightened>
                  Sent {when(r.createdAt)}
                  {r.completedAt ? ` · signed by everyone ${when(r.completedAt)}` : ""}
                </Typography>
                <Stack direction="row" spacing={1} flexWrap="wrap" useFlexGap>
                  {r.recipients.map((x) => (
                    <Chip key={x.placeholder + x.email} size="small" variant="outlined"
                      label={`${x.placeholder}: ${x.name} (${signerStatus(x)})`} />
                  ))}
                </Stack>
              </Stack>
            );
          })
        ) : (
          <Typography variant="bodyRegular" lightened>
            Nothing has been sent for signature yet.
          </Typography>
        )}
      </Stack>
    </Card>
  );
}

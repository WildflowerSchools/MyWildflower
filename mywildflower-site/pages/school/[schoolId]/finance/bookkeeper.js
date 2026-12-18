// Ask a bookkeeper: a question for Wildflower's central bookkeeper, so a school needs no bookkeeper of its own.
// This part is real: it is a Support@ request on the "Ask a bookkeeper" topic, which goes to whoever owns that
// topic (set at Admin > Support@ queue) and is followed on the school's Support@ page.
import { useCallback, useEffect, useState } from "react";
import { useRouter } from "next/router";
import { serverSideTranslations } from "next-i18next/serverSideTranslations";
import { Alert, Box, Chip, TextField } from "@mui/material";
import { Typography, Button, Link } from "@ui";
import useSchool from "@hooks/useSchool";
import FinanceFrame, { Panel } from "@components/finance/FinanceFrame";
import { supportApi, statusColor, statusLabel, when, useSupportMe } from "@lib/support";

const EXAMPLES = [
  "Is a $300 Zelle from a grandparent a donation or tuition?",
  "How do I record the state child care assistance payments?",
  "We bought a used shed for $1,800. Is that an expense or an asset?",
  "Can you look over our budget before the board meeting?",
];

export default function AskBookkeeper() {
  const router = useRouter();
  const { schoolId, about, period, topic } = router.query;
  const { data: school } = useSchool(schoolId);
  const me = useSupportMe();
  const [list, setList] = useState(null);
  const [title, setTitle] = useState("");
  const [body, setBody] = useState("");
  const [busy, setBusy] = useState(false);
  const [sent, setSent] = useState(null);
  const [error, setError] = useState(null);

  useEffect(() => {
    if (about) setTitle(`Question about ${about}`);
    else if (/^\d{4}-(0[1-9]|1[0-2])$/.test(period)) {
      const topics = new Map([
        ["student", "earned tuition, per-pupil funding and care fees"],
        ["cash", "bank balances and restricted cash"], ["facilities", "rent, utilities and expensed repairs"],
        ["giving", "fundraising income"], ["loans", "outstanding loans and the next payment"],
        ["receivables", "uncollected invoices"], ["payables", "unpaid bills and credit cards"],
      ]);
      const item = topics.get(topic) || "the month-end figures";
      setTitle(`Board update for ${period} · ${item}`);
      setBody(`Could you check ${item} for the period ending ${period} and confirm how far the books have been reconciled?`);
    }
  }, [about, period, topic]);
  const load = useCallback(() => {
    if (!schoolId) return;
    supportApi.list({ school: schoolId, topic: "bookkeeping", status: "all", limit: 20 }).then(setList).catch((e) => setError(e.message));
  }, [schoolId]);
  useEffect(load, [load]);

  const canAsk = me && (me.schoolKeys?.includes(schoolId) || me.isTeam);
  const ask = async (e) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const r = await supportApi.ask({ schoolKey: schoolId, schoolName: school?.data?.attributes?.name, topic: "bookkeeping", title, body, pagePath: router.asPath });
      setSent(r);
      setTitle("");
      setBody("");
      load();
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };
  const rows = list?.requests || list?.items || [];

  return (
    <FinanceFrame tab="/bookkeeper" sample={false}>
      <Box sx={{ display: "grid", gridTemplateColumns: { xs: "1fr", md: "minmax(0,3fr) minmax(0,2fr)" }, gap: 2, alignItems: "start" }}>
        <Panel title="Ask Wildflower's bookkeeper">
          <Typography variant="bodySmall" lightened>
            For anything Claude can't settle: how to record something, a year-end question, a check before the board sees
            the numbers. The bookkeeper answers here and you'll get an email.
          </Typography>
          {sent ? (
            <Alert severity="success" sx={{ mt: 2 }}>
              Sent. <Link href={`/school/${schoolId}/support/${sent.id}`}>Follow it here</Link>.
            </Alert>
          ) : null}
          {error ? (
            <Alert severity="error" sx={{ mt: 2 }}>
              {error}
            </Alert>
          ) : null}
          {me && !canAsk ? (
            <Alert severity="info" sx={{ mt: 2 }}>
              Only people at this school can ask from here.
            </Alert>
          ) : (
            <Box component="form" onSubmit={ask} sx={{ display: "grid", gap: 1.5, mt: 2 }}>
              <TextField label="Your question, in a line" value={title} onChange={(e) => setTitle(e.target.value)} required inputProps={{ maxLength: 200 }} />
              <TextField label="Details" value={body} onChange={(e) => setBody(e.target.value)} required multiline minRows={4} />
              <Box>
                <Button type="submit" variant="contained" disabled={busy || !title.trim() || !body.trim()}>
                  {busy ? "Sending…" : "Send to the bookkeeper"}
                </Button>
              </Box>
            </Box>
          )}
          <Box sx={{ mt: 2 }}>
            <Typography variant="bodySmall" bold>
              People ask things like
            </Typography>
            <Box sx={{ display: "flex", flexWrap: "wrap", gap: 1, mt: 1 }}>
              {EXAMPLES.map((x) => (
                <Chip key={x} label={x} onClick={() => setTitle(x)} variant="outlined" />
              ))}
            </Box>
          </Box>
        </Panel>
        <Panel title="Your school's questions">
          {!list && !error ? <Typography variant="bodySmall">Loading…</Typography> : null}
          {list && !rows.length ? <Typography variant="bodySmall">None yet.</Typography> : null}
          {rows.map((r) => (
            <Box key={r.id} sx={{ py: 1, borderTop: "1px solid #F0F0F0" }}>
              <Link href={`/school/${schoolId}/support/${r.id}`}>
                <Typography variant="bodyRegular">{r.title}</Typography>
              </Link>
              <Box sx={{ display: "flex", gap: 1, alignItems: "center" }}>
                <Chip size="small" color={statusColor(r.status)} label={statusLabel(r.status)} />
                <Typography variant="bodySmall" lightened>
                  {when(r.lastActivityAt)}
                </Typography>
              </Box>
            </Box>
          ))}
        </Panel>
      </Box>
    </FinanceFrame>
  );
}

export async function getServerSideProps({ locale }) {
  return { props: { ...(await serverSideTranslations(locale, ["common"])) } };
}

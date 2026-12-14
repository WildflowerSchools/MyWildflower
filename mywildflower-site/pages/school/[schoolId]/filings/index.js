// Filings (Dec 14 2026): the government filings a school makes, in the order they usually come: forming the
// nonprofit (incorporation, EIN, tax exemption), registering with the state, licensing and public funding. Each
// opens a hand-off that gathers what the form asks, links to the government page and records what came back.
import { useCallback, useEffect, useState } from "react";
import { useRouter } from "next/router";
import { serverSideTranslations } from "next-i18next/serverSideTranslations";
import { Alert, Chip, MenuItem, Skeleton, TextField } from "@mui/material";
import { PageContainer, Card, Stack, Typography, Link } from "@ui";
import { AreaHeader } from "@components/AreaPage";
import useAuth from "@lib/utils/useAuth";
import { filingsApi, STATUS_COLOR, fmtDate } from "@lib/filings";

function Item({ item }) {
  const when = item.status === "approved" ? (item.approvedOn || item.filedOn) : item.status === "filed" ? item.filedOn : null;
  return (
    <Link href={item.link}>
      <Card hoverable>
        <Stack spacing={0.75}>
          <Stack direction="row" spacing={1.5} alignItems="center" justifyContent="space-between" flexWrap="wrap">
            <Typography variant="bodyRegular" bold>{item.title}</Typography>
            <Stack direction="row" spacing={1} alignItems="center">
              {item.blockedBy?.length ? <Chip size="small" label="Waiting" variant="outlined" /> : null}
              <Chip size="small" label={item.statusLabel} color={item.status ? STATUS_COLOR[item.status] : "default"} variant={item.status ? "filled" : "outlined"} />
            </Stack>
          </Stack>
          <Typography variant="bodySmall" lightened>{item.about}</Typography>
          <Typography variant="bodySmall">
            {item.number ? <>Number: <b>{item.number}</b>. </> : null}
            {when ? <>{item.status === "approved" ? "Done" : "Filed"} {fmtDate(when)}. </> : null}
            {item.expiresOn ? <>Expires {fmtDate(item.expiresOn)}. </> : null}
            {item.blockedBy?.length ? <>Waiting on {item.blockedBy.map((b) => b.short).join("; ")}.</> : null}
            {!item.status && !item.blockedBy?.length ? <>When: {item.when}</> : null}
          </Typography>
        </Stack>
      </Card>
    </Link>
  );
}

export default function Filings() {
  const router = useRouter();
  const { schoolId } = router.query;
  useAuth("/login");
  const [d, setD] = useState(null);
  const [error, setError] = useState(null);
  const load = useCallback(() => { if (schoolId) filingsApi.list(schoolId).then(setD, (e) => setError(e.message)); }, [schoolId]);
  useEffect(() => { load(); }, [load]);
  const pickState = async (state) => { try { setD(await filingsApi.setState(schoolId, state)); } catch (e) { setError(e.message); } };

  return (
    <PageContainer title="Filings">
      <Stack spacing={3}>
        <AreaHeader
          title="Filings"
          intro="The government filings your school makes. Each one gathers what the form will ask (much of it you've already told us), links to the right government page, and keeps what came back: the date, the number and the certificate."
        />
        {error ? <Alert severity="error" onClose={() => setError(null)}>{error}</Alert> : null}
        {!d ? <Skeleton height={400} /> : (
          <>
            {d.fieldGuide.message ? <Alert severity="warning">{d.fieldGuide.message}</Alert> : null}
            {d.stateFromFieldGuide ? (
              <Typography variant="bodySmall">Your school is in <b>{d.stateName}</b>. Links below are for {d.stateName}.</Typography>
            ) : (
              <Stack direction="row" spacing={2} alignItems="center" flexWrap="wrap">
                <Typography variant="bodySmall">{d.state ? "Your school's state:" : "Which state is your school in? We'll show that state's government pages."}</Typography>
                <TextField select size="small" value={d.state || ""} onChange={(e) => pickState(e.target.value)} sx={{ minWidth: 220 }} label="State">
                  {d.states.map((s) => <MenuItem key={s.code} value={s.code}>{s.name}</MenuItem>)}
                </TextField>
              </Stack>
            )}
            {d.groups.map((g) => (
              <Stack key={g.key} spacing={1.5}>
                <Typography variant="h4" bold>{g.label}</Typography>
                {g.items.map((i) => <Item key={i.key} item={i} />)}
              </Stack>
            ))}
          </>
        )}
      </Stack>
    </PageContainer>
  );
}

export async function getServerSideProps({ locale }) {
  return { props: { ...(await serverSideTranslations(locale, ["common"])) } };
}

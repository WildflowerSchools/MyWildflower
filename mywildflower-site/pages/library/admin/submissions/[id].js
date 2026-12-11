// Staff view of one submitted draft: who, which kind and prompt versions, model and cost, the full review
// and the draft as submitted.
import { useEffect, useState } from "react";
import { useRouter } from "next/router";
import { Stack, Alert, Skeleton, Box } from "@mui/material";
import { serverSideTranslations } from "next-i18next/serverSideTranslations";
import { Card, Typography } from "@ui";
import StaffPage from "@components/library/StaffPage";
import { useLibraryAccess } from "@components/library/LibraryPage";
import { ReviewView } from "@components/library/StaffKit";
import { fullDate } from "@lib/library";
import { staffApi } from "@lib/libraryStaff";

const Detail = () => {
  const { ready } = useLibraryAccess();
  const { id } = useRouter().query;
  const [s, setS] = useState(null);
  const [error, setError] = useState(null);
  useEffect(() => {
    if (ready && id) staffApi.get(`/submissions/${id}`).then(setS).catch((e) => setError(e.message));
  }, [ready, id]);
  const r = s?.review;
  return (
    <StaffPage section="submissions" crumbs={[{ label: "Draft log", href: "/library/admin/submissions" }, ...(s ? [{ label: s.title || "Untitled" }] : [])]}>
      {error ? <Alert severity="error">{error}</Alert> : null}
      {!s && !error ? <Skeleton variant="rounded" height={320} /> : null}
      {s ? (
        <>
          <Stack spacing={0.5}>
            <Typography variant="bodySmall" lightened>
              {s.typeName} v{s.typeVersion} · base prompt v{s.basePromptVersion ?? "?"}
            </Typography>
            <Typography variant="h3" bold>
              {s.title || "Untitled"}
            </Typography>
            <Typography variant="bodySmall" lightened>
              {s.userName} &lt;{s.userEmail}&gt; · {fullDate(s.createdAt)} · {s.model} / {s.reasoningEffort} ·{" "}
              {s.usage?.total_tokens?.toLocaleString() ?? "?"} tokens · ${Number(s.costUsd || 0).toFixed(3)}
            </Typography>
          </Stack>
          <Box sx={{ display: "grid", gap: 3, gridTemplateColumns: { xs: "1fr", lg: "minmax(0, 1fr) minmax(0, 1fr)" }, alignItems: "start" }}>
            <Card>
              {r ? (
                <ReviewView r={r} />
              ) : s.error ? (
                <Alert severity="error">Failed: {s.error}</Alert>
              ) : (
                <Alert severity="info">{s.status}</Alert>
              )}
            </Card>
            <Card sx={{ position: { lg: "sticky" }, top: { lg: 16 }, maxHeight: { lg: "80vh" }, overflow: "auto" }}>
              <Typography variant="bodySmall" lightened sx={{ display: "block", mb: 1 }}>
                Draft as submitted
              </Typography>
              <Typography variant="bodySmall" component="pre" sx={{ whiteSpace: "pre-wrap", m: 0, fontFamily: "inherit" }}>
                {s.draftText}
              </Typography>
            </Card>
          </Box>
        </>
      ) : null}
    </StaffPage>
  );
};

export async function getServerSideProps({ locale }) {
  return { props: { ...(await serverSideTranslations(locale, ["common"])) } };
}

export default Detail;

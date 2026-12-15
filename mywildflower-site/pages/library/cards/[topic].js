// A card kept per state, before a state is chosen: /library/cards/licensing. Opens the state the reader last looked
// at, or asks for one.
import { useEffect, useState } from "react";
import { useRouter } from "next/router";
import { Stack, Skeleton, Alert } from "@mui/material";
import { serverSideTranslations } from "next-i18next/serverSideTranslations";
import { Typography, Card } from "@ui";
import LibraryPage, { useLibraryAccess } from "@components/library/LibraryPage";
import { StatePicker } from "@components/library/StateCard";
import { stateCardsApi, rememberedState } from "@lib/stateCards";

export default function CardTopicPage() {
  const router = useRouter();
  const { ready } = useLibraryAccess();
  const topic = typeof router.query.topic === "string" ? router.query.topic : null;
  const [meta, setMeta] = useState(null);
  const [error, setError] = useState(null);

  useEffect(() => {
    if (!router.isReady || !topic) return;
    const s = rememberedState();
    if (s) router.replace(`/library/state/${s}/${topic}`);
  }, [router.isReady, topic]);
  useEffect(() => {
    if (ready)
      stateCardsApi
        .meta()
        .then(setMeta)
        .catch((e) => setError(e.message));
  }, [ready]);

  const t = meta?.topics?.find((x) => x.key === topic);
  return (
    <LibraryPage heading={t?.title || "State card"}>
      {error ? <Alert severity="error">{error}</Alert> : null}
      {!meta && !error ? <Skeleton variant="rounded" height={120} /> : null}
      {meta && !t ? <Alert severity="info">There is no card on that.</Alert> : null}
      {t ? (
        <Card>
          <Stack spacing={1.5}>
            <Typography variant="bodyRegular">
              This card is kept for each state. Which state is your school in?
            </Typography>
            <StatePicker value="" states={meta.states} onChange={(s) => router.push(`/library/state/${s}/${topic}`)} />
          </Stack>
        </Card>
      ) : null}
    </LibraryPage>
  );
}

export async function getServerSideProps({ locale }) {
  return { props: { ...(await serverSideTranslations(locale, ["common"])) } };
}

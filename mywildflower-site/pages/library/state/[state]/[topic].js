// A Library state card, for any state: /library/state/MN/licensing. Built from Field Guide's State policy data.
import { useRouter } from "next/router";
import { Stack, Skeleton, Alert } from "@mui/material";
import { serverSideTranslations } from "next-i18next/serverSideTranslations";
import { Typography, Link } from "@ui";
import LibraryPage from "@components/library/LibraryPage";
import StateCard, { StatePicker, useStateCard } from "@components/library/StateCard";

export default function StateCardPage() {
  const router = useRouter();
  const topic = router.query.topic;
  const state = String(router.query.state || "").toUpperCase();
  const { meta, card, error } = useStateCard(topic, state);
  const title = meta?.topics?.find((t) => t.key === topic)?.title || "State card";
  const old = card?.oldGuides?.find((g) => g.itemId);
  return (
    <LibraryPage heading={`${title}${card ? ` in ${card.stateName}` : ""}`} crumbs={[card?.words?.crumb || { label: "Licensing by state", href: "/library/subjob/license.state" }]}>
      <Stack spacing={2}>
        <Stack direction="row" spacing={2} alignItems="center" flexWrap="wrap">
          {meta?.states?.length ? (
            <StatePicker value={state} states={meta.states} onChange={(s) => router.push(`/library/state/${s}/${topic}`)} />
          ) : null}
          {old ? (
            <Link href={`/library/compare/${topic}/${state}`}>
              <Typography variant="bodySmall">Compare with the old guide</Typography>
            </Link>
          ) : null}
        </Stack>
        {error ? <Alert severity="error">{error}</Alert> : null}
        {!card && !error ? <Skeleton variant="rounded" height={400} /> : null}
        {card ? <StateCard card={card} /> : null}
      </Stack>
    </LibraryPage>
  );
}

export async function getServerSideProps({ locale }) {
  return { props: { ...(await serverSideTranslations(locale, ["common"])) } };
}

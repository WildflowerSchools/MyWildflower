// One sample board resolution: /library/resolution/elect_director. The text comes from the board tool's catalog.
import { useEffect, useState } from "react";
import { useRouter } from "next/router";
import { Skeleton, Alert } from "@mui/material";
import { serverSideTranslations } from "next-i18next/serverSideTranslations";
import LibraryPage, { useLibraryAccess } from "@components/library/LibraryPage";
import ResolutionCard from "@components/library/ResolutionCard";
import { resolutionsApi } from "@lib/resolutions";

export default function ResolutionPage() {
  const { ready } = useLibraryAccess();
  const router = useRouter();
  const key = router.query.key;
  const [card, setCard] = useState(null);
  const [error, setError] = useState(null);
  useEffect(() => {
    if (!ready || !key) return;
    setCard(null);
    setError(null);
    resolutionsApi.card(key).then(setCard).catch((e) => setError(e.message));
  }, [ready, key]);
  return (
    <LibraryPage
      heading={card ? card.title : "Sample resolution"}
      crumbs={[
        { label: "Board resolutions library", href: "/library/subjob/board.resolutions" },
        { label: "Sample resolutions", href: "/library/resolutions" },
      ]}
    >
      {error ? <Alert severity="error">{error}</Alert> : null}
      {!card && !error ? <Skeleton variant="rounded" height={400} /> : null}
      {card ? <ResolutionCard card={card} /> : null}
    </LibraryPage>
  );
}

export async function getServerSideProps({ locale }) {
  return { props: { ...(await serverSideTranslations(locale, ["common"])) } };
}

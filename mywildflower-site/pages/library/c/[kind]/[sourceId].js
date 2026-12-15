// Old Connected links inside imported resources (/c/post/123): find the Library resource and go there.
import { useEffect, useState } from "react";
import { useRouter } from "next/router";
import { Alert } from "@mui/material";
import { serverSideTranslations } from "next-i18next/serverSideTranslations";
import LibraryPage, { useLibraryAccess } from "@components/library/LibraryPage";
import { libraryApi } from "@lib/library";
import { resolutionsApi } from "@lib/resolutions";

const ConnectedLink = () => {
  const { ready } = useLibraryAccess();
  const router = useRouter();
  const { kind, sourceId } = router.query;
  const [error, setError] = useState(null);
  useEffect(() => {
    if (!ready || !kind || !sourceId) return;
    // Sample resolutions moved to the board tool's catalog: an old link to one opens its card.
    const card = kind === "post" ? resolutionsApi.forPost(sourceId).then((r) => r.templates?.[0] ?? null).catch(() => null) : Promise.resolve(null);
    card.then((t) => {
      if (t) return router.replace(t.cardPath);
      return libraryApi
        .bySource(kind, sourceId)
        .then((r) => router.replace(`/library/item/${r.id}`))
        .catch(() => setError("That resource is not in the Library."));
    });
  }, [ready, kind, sourceId]);
  return <LibraryPage title="Library">{error ? <Alert severity="info">{error}</Alert> : null}</LibraryPage>;
};

export async function getServerSideProps({ locale }) {
  return { props: { ...(await serverSideTranslations(locale, ["common"])) } };
}

export default ConnectedLink;

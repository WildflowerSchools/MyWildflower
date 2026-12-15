// One sub-job: its description and every resource placed in it, best first, with the reader's filters.
import { useEffect, useState } from "react";
import { useRouter } from "next/router";
import { Skeleton, Alert } from "@mui/material";
import { serverSideTranslations } from "next-i18next/serverSideTranslations";
import LibraryPage, { useLibraryAccess } from "@components/library/LibraryPage";
import LibraryFilters from "@components/library/LibraryFilters";
import { ItemGrid } from "@components/library/ItemCard";
import KnowledgeCards from "@components/library/KnowledgeCards";
import { useLibraryFilters, filterKey } from "@lib/libraryFilters";
import { libraryApi } from "@lib/library";

const Subjob = () => {
  const { ready } = useLibraryAccess();
  const filters = useLibraryFilters(ready);
  const { key } = useRouter().query;
  const fk = filterKey(filters);
  const [data, setData] = useState(null);
  const [error, setError] = useState(null);

  useEffect(() => {
    if (!ready || !key || !filters.loaded) return;
    setError(null);
    libraryApi
      .subjob(key, filters)
      .then(setData)
      .catch((e) => setError(e.status === 404 ? "This part of the Library was not found." : e.message));
  }, [ready, key, filters.loaded, fk]);

  const sj = data?.subjob?.key === key ? data.subjob : null;
  return (
    <LibraryPage
      tab="map"
      heading={sj?.name}
      intro={sj?.description || null}
      crumbs={[
        { label: "Map", href: "/library/map" },
        ...(sj && data.job ? [{ label: data.job.name, href: `/library/map?job=${data.job.key}` }] : []),
      ]}
    >
      {error ? <Alert severity="error">{error}</Alert> : null}
      {!sj && !error ? <Skeleton variant="rounded" height={240} /> : null}
      {sj ? (
        <>
          <LibraryFilters ready={ready} />
          <KnowledgeCards cards={data.cards} />
          <ItemGrid items={data.items} context={{ from: "map", subjob: sj.key }} empty="No resources placed here yet." seriesAs="group" />
        </>
      ) : null}
    </LibraryPage>
  );
};

export async function getServerSideProps({ locale }) {
  return { props: { ...(await serverSideTranslations(locale, ["common"])) } };
}

export default Subjob;

// Library search: the words typed are matched against every resource (by meaning too, when the
// search index is available).
import { useEffect, useState } from "react";
import { useRouter } from "next/router";
import { Stack, Skeleton, Alert } from "@mui/material";
import { serverSideTranslations } from "next-i18next/serverSideTranslations";
import { Typography } from "@ui";
import LibraryPage, { useLibraryAccess } from "@components/library/LibraryPage";
import ItemCard from "@components/library/ItemCard";
import { libraryApi, NOT_RUNNING } from "@lib/library";

const Search = () => {
  const { ready } = useLibraryAccess();
  const router = useRouter();
  const q = typeof router.query.q === "string" ? router.query.q : "";
  const [data, setData] = useState(null);
  const [error, setError] = useState(null);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (!ready || q.trim().length < 2) return;
    setLoading(true);
    setError(null);
    libraryApi
      .search(q)
      .then(setData)
      .catch((e) => setError(e.status === 404 ? NOT_RUNNING : e.message))
      .finally(() => setLoading(false));
  }, [ready, q]);

  return (
    <LibraryPage title={q ? `Search: ${q}` : "Search"} crumbs={[{ label: "Search" }]} searchInitial={q}>
      {error ? <Alert severity="error">{error}</Alert> : null}
      {loading ? <Skeleton variant="rounded" height={200} /> : null}
      {!loading && data ? (
        <Stack spacing={2}>
          <Typography variant="bodySmall" lightened>
            {data.results.length ? `${data.results.length} results for “${data.query}”` : `Nothing found for “${data.query}”.`}
          </Typography>
          {data.results.map((it) => (
            <ItemCard key={it.id} item={it} />
          ))}
        </Stack>
      ) : null}
    </LibraryPage>
  );
};

export async function getServerSideProps({ locale }) {
  return { props: { ...(await serverSideTranslations(locale, ["common"])) } };
}

export default Search;

// Library search: the words typed are matched against every resource, attachment text included (by
// meaning too, when the search index is available), with the reader's filters applied.
import { useEffect, useState } from "react";
import { useRouter } from "next/router";
import { Stack, Skeleton, Alert } from "@mui/material";
import { serverSideTranslations } from "next-i18next/serverSideTranslations";
import { Typography, Link } from "@ui";
import LibraryPage, { useLibraryAccess } from "@components/library/LibraryPage";
import LibraryFilters from "@components/library/LibraryFilters";
import { ItemGrid } from "@components/library/ItemCard";
import KnowledgeCards from "@components/library/KnowledgeCards";
import { useLibraryFilters, filterKey } from "@lib/libraryFilters";
import { libraryApi, NOT_RUNNING } from "@lib/library";

const Search = () => {
  const { ready } = useLibraryAccess();
  const filters = useLibraryFilters(ready);
  const router = useRouter();
  const q = typeof router.query.q === "string" ? router.query.q : "";
  const fk = filterKey(filters);
  const [data, setData] = useState(null);
  const [error, setError] = useState(null);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (!ready || !filters.loaded || q.trim().length < 2) return;
    setLoading(true);
    setError(null);
    libraryApi
      .search(q, filters)
      .then(setData)
      .catch((e) => setError(e.status === 404 ? NOT_RUNNING : e.message))
      .finally(() => setLoading(false));
  }, [ready, filters.loaded, q, fk]);

  const askHref = `/library/ask?q=${encodeURIComponent(q)}`;
  const also = data?.rewritten && data.rewritten.toLowerCase() !== q.toLowerCase() ? data.rewritten : null;

  return (
    <LibraryPage heading="Search Wisdom" searchInitial={q}>
      <LibraryFilters ready={ready} />
      {q.trim().length < 2 ? (
        <Typography variant="bodyRegular" lightened>
          Type a question or a few words, for example “how do we set tuition levels” or “sample board resolution to
          open a bank account”.
        </Typography>
      ) : null}
      {error ? <Alert severity="error">{error}</Alert> : null}
      {loading && !data ? <Skeleton variant="rounded" height={200} /> : null}
      {data ? (
        <Stack spacing={2} sx={{ opacity: loading ? 0.6 : 1 }}>
          <Typography variant="bodySmall" lightened>
            {data.results.length ? `${data.results.length} results for “${data.query}”` : `Nothing matched “${data.query}”.`}
            {also ? (
              <>
                {" "}
                Also searched for: <em>{also}</em>.
              </>
            ) : null}
            {data.mode === "keyword" ? " (Keyword search: the meaning search is not available just now.)" : null}
          </Typography>
          <KnowledgeCards cards={data.cards} />
          {data.results.length ? (
            <ItemGrid items={data.results} context={{ from: "search", q }} />
          ) : (
            <Typography variant="bodyRegular">
              The Library may not cover this. <Link href={askHref}>Ask it as a question</Link> to get a direct answer, or
              try different words.
            </Typography>
          )}
          {data.results.length || data.cards?.length ? (
            <Typography variant="bodySmall" lightened>
              Not what you needed? <Link href={askHref}>Ask it as a question</Link>.
            </Typography>
          ) : null}
        </Stack>
      ) : null}
    </LibraryPage>
  );
};

export async function getServerSideProps({ locale }) {
  return { props: { ...(await serverSideTranslations(locale, ["common"])) } };
}

export default Search;

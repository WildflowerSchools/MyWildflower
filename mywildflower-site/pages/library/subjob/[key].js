// One sub-job: its description and every resource placed in it, best first.
import { useEffect, useState } from "react";
import { useRouter } from "next/router";
import { Stack, Skeleton, Alert } from "@mui/material";
import { serverSideTranslations } from "next-i18next/serverSideTranslations";
import { Typography } from "@ui";
import LibraryPage, { useLibraryAccess } from "@components/library/LibraryPage";
import ItemCard from "@components/library/ItemCard";
import { libraryApi } from "@lib/library";

const Subjob = () => {
  const { ready } = useLibraryAccess();
  const { key } = useRouter().query;
  const [data, setData] = useState(null);
  const [error, setError] = useState(null);

  useEffect(() => {
    if (!ready || !key) return;
    setData(null);
    setError(null);
    libraryApi.subjob(key).then(setData).catch((e) => setError(e.status === 404 ? "This part of the Library was not found." : e.message));
  }, [ready, key]);

  const sj = data?.subjob;
  return (
    <LibraryPage title={sj?.name} crumbs={[...(data?.job ? [{ label: data.job.name }] : []), ...(sj ? [{ label: sj.name }] : [])]}>
      {error ? <Alert severity="error">{error}</Alert> : null}
      {!data && !error ? <Skeleton variant="rounded" height={240} /> : null}
      {sj ? (
        <>
          <Stack spacing={1}>
            <Typography variant="h3" bold>
              {sj.name}
            </Typography>
            {sj.description ? (
              <Typography variant="bodyRegular" lightened>
                {sj.description}
              </Typography>
            ) : null}
          </Stack>
          <Stack spacing={2}>
            {data.items.length ? (
              data.items.map((it) => <ItemCard key={it.id} item={it} />)
            ) : (
              <Typography variant="bodyRegular" lightened>
                Nothing here yet.
              </Typography>
            )}
          </Stack>
        </>
      ) : null}
    </LibraryPage>
  );
};

export async function getServerSideProps({ locale }) {
  return { props: { ...(await serverSideTranslations(locale, ["common"])) } };
}

export default Subjob;

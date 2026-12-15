// Every sample board resolution, by group. They live in the board tool's catalog; each opens as a Wisdom card.
import { useEffect, useState } from "react";
import { Stack, Box, Skeleton, Alert, Chip } from "@mui/material";
import { serverSideTranslations } from "next-i18next/serverSideTranslations";
import { Card, Typography, Link } from "@ui";
import LibraryPage, { useLibraryAccess } from "@components/library/LibraryPage";
import { resolutionsApi } from "@lib/resolutions";

export default function ResolutionsPage() {
  const { ready } = useLibraryAccess();
  const [data, setData] = useState(null);
  const [error, setError] = useState(null);
  useEffect(() => {
    if (ready) resolutionsApi.list().then(setData).catch((e) => setError(e.message));
  }, [ready]);
  return (
    <LibraryPage
      heading="Sample board resolutions"
      intro="Starting points for the resolutions a Wildflower board passes most. Open one to read it, copy it, or draft it in the board tool."
      crumbs={[{ label: "Board resolutions library", href: "/library/subjob/board.resolutions" }]}
    >
      {error ? <Alert severity="error">{error}</Alert> : null}
      {!data && !error ? <Skeleton variant="rounded" height={400} /> : null}
      {data ? (
        <Stack spacing={2}>
          {data.groups.map((g) => (
            <Card key={g.key}>
              <Typography variant="bodyLarge" bold>
                {g.title}
              </Typography>
              <Stack spacing={1.25} sx={{ mt: 1.5 }}>
                {data.templates
                  .filter((t) => t.group === g.key)
                  .map((t) => (
                    <Box key={t.key}>
                      <Link href={t.cardPath}>
                        <Typography variant="bodyRegular" bold>
                          {t.title}
                        </Typography>
                      </Link>
                      {t.dated ? <Chip size="small" label="Dated" sx={{ ml: 1 }} /> : null}
                      <Typography variant="bodySmall" lightened>
                        {t.when}
                      </Typography>
                    </Box>
                  ))}
              </Stack>
            </Card>
          ))}
          <Card>
            <Typography variant="bodyLarge" bold>
              Writing and keeping resolutions
            </Typography>
            <Box component="ul" sx={{ m: 0, mt: 1, pl: 2.5 }}>
              {data.tips.map((t) => (
                <li key={t}>
                  <Typography variant="bodyRegular">{t}</Typography>
                </li>
              ))}
            </Box>
            {data.guide ? (
              <Typography variant="bodySmall" sx={{ mt: 1 }}>
                More: <Link href={data.guide.path}>{data.guide.title}</Link>
              </Typography>
            ) : null}
          </Card>
        </Stack>
      ) : null}
    </LibraryPage>
  );
}

export async function getServerSideProps({ locale }) {
  return { props: { ...(await serverSideTranslations(locale, ["common"])) } };
}

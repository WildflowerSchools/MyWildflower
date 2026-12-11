// One Library resource: its text (or the Google file it links to), files, where it sits in the
// Library, the series it belongs to, and "Was this helpful?".
import { useEffect, useState } from "react";
import { useRouter } from "next/router";
import { Stack, Skeleton, Alert, Chip, Button, Box, Divider } from "@mui/material";
import { serverSideTranslations } from "next-i18next/serverSideTranslations";
import { Card, Typography, Link } from "@ui";
import LibraryPage, { useLibraryAccess } from "@components/library/LibraryPage";
import { libraryApi, shortDate } from "@lib/library";

const bytes = (n) => (n >= 1e6 ? `${(n / 1e6).toFixed(1)} MB` : n >= 1e3 ? `${Math.round(n / 1e3)} KB` : n ? `${n} B` : "");

const Body = ({ html }) => (
  <Box
    sx={{
      lineHeight: 1.6,
      overflowWrap: "anywhere",
      "& img, & video, & iframe": { maxWidth: "100%", height: "auto", borderRadius: 1 },
      "& iframe": { width: "100%", minHeight: 480, border: 0 },
      "& figure": { m: 0, my: 2 },
      "& table": { borderCollapse: "collapse", width: "100%", my: 2 },
      "& td, & th": { border: "1px solid #ddd", p: 1, verticalAlign: "top" },
      "& a": { color: "primary.main" },
      "& h1, & h2, & h3": { mt: 3, mb: 1 },
    }}
    // Sanitized by the Library server when the resource was stored.
    dangerouslySetInnerHTML={{ __html: html }}
  />
);

const Item = () => {
  const { ready } = useLibraryAccess();
  const { id } = useRouter().query;
  const [data, setData] = useState(null);
  const [error, setError] = useState(null);
  const [vote, setVote] = useState(null);
  const [saved, setSaved] = useState(null);

  useEffect(() => {
    if (!ready || !id) return;
    setData(null);
    setError(null);
    libraryApi
      .item(id)
      .then((d) => {
        setData(d);
        setVote(d.votes?.mine ?? null);
      })
      .catch((e) => setError(e.status === 404 ? "This resource was not found." : e.message));
    setSaved(null);
    libraryApi.isBookmarked(id).then((d) => setSaved(d.bookmarked)).catch(() => setSaved(null));
  }, [ready, id]);

  const toggleSaved = async () => {
    const next = !saved;
    setSaved(next);
    try {
      await libraryApi.setBookmark(id, next);
    } catch {
      setSaved(!next);
    }
  };

  const it = data?.item;
  const primary = data?.placements?.[0];
  const rate = async (helpful) => {
    setVote(helpful ? "helpful_yes" : "helpful_no");
    try {
      await libraryApi.rate(it.id, helpful);
    } catch {
      setVote(null);
    }
  };

  return (
    <LibraryPage
      title={it?.title}
      crumbs={[
        ...(primary ? [{ label: primary.jobName }, { label: primary.name, href: `/library/subjob/${primary.key}` }] : []),
        ...(it ? [{ label: it.title }] : []),
      ]}
    >
      {error ? <Alert severity="error">{error}</Alert> : null}
      {!data && !error ? <Skeleton variant="rounded" height={320} /> : null}
      {it ? (
        <Stack spacing={3}>
          <Stack spacing={1}>
            <Stack direction="row" spacing={2} alignItems="flex-start" justifyContent="space-between">
              <Typography variant="h3" bold>
                {it.title}
              </Typography>
              {saved === null ? null : (
                <Button size="small" variant={saved ? "contained" : "outlined"} onClick={toggleSaved} sx={{ flexShrink: 0 }}>
                  {saved ? "Bookmarked" : "Bookmark"}
                </Button>
              )}
            </Stack>
            <Typography variant="bodySmall" lightened>
              {[it.isSeries ? "Series" : it.contentType, it.authorName || it.author, it.steward ? `stewarded by ${it.steward}` : null, shortDate(it.dated || it.updatedAt)]
                .filter(Boolean)
                .join(" · ")}
            </Typography>
            {it.description ? <Typography variant="bodyRegular">{it.description}</Typography> : null}
            <Stack direction="row" spacing={1} flexWrap="wrap">
              {it.curation === "essential" ? <Chip size="small" color="primary" label="Essential" /> : null}
              {it.curation === "recommended" ? <Chip size="small" label="Recommended" /> : null}
              {it.language === "es" ? <Chip size="small" label="Español" /> : null}
            </Stack>
          </Stack>

          {it.primaryVideo ? (
            <video controls style={{ width: "100%", borderRadius: 8 }} src={it.primaryVideo.src} />
          ) : null}

          {it.linkOnly || !it.bodyHtml ? (
            <Card variant="lightened">
              <Stack spacing={1} alignItems="flex-start">
                <Typography variant="bodyRegular">This resource lives outside the Library.</Typography>
                <Button variant="contained" href={it.url} target="_blank" rel="noopener noreferrer">
                  Open it
                </Button>
              </Stack>
            </Card>
          ) : (
            <Card>
              <Body html={it.bodyHtml} />
            </Card>
          )}

          {it.attachments?.length ? (
            <Stack spacing={1}>
              <Typography variant="bodyLarge" bold>
                Files
              </Typography>
              {it.attachments.map((a) => (
                <Stack key={a.key} direction="row" spacing={2} alignItems="center">
                  <a href={a.openUrl || a.src} target="_blank" rel="noopener noreferrer">
                    <Typography variant="bodyRegular">{a.name}</Typography>
                  </a>
                  <Typography variant="bodySmall" lightened>
                    {bytes(a.bytes)}
                  </Typography>
                </Stack>
              ))}
            </Stack>
          ) : null}

          {it.contents?.length ? (
            <Stack spacing={1}>
              <Typography variant="bodyLarge" bold>
                In this series
              </Typography>
              {it.contents.map((c, i) => (
                <Link key={c.id} href={`/library/item/${c.id}`}>
                  <Typography variant="bodyRegular">
                    {i + 1}. {c.title}
                  </Typography>
                </Link>
              ))}
            </Stack>
          ) : null}

          {(it.seriesNav || []).map((s) => (
            <Stack key={s.seriesId} spacing={1}>
              <Typography variant="bodySmall" lightened>
                Part of{" "}
                <Link href={`/library/item/${s.seriesId}`}>{s.seriesTitle}</Link>
              </Typography>
            </Stack>
          ))}

          {data.placements?.length > 1 ? (
            <Typography variant="bodySmall" lightened>
              Also under:{" "}
              {data.placements.slice(1).map((p, i) => (
                <span key={p.key}>
                  {i ? ", " : ""}
                  <Link href={`/library/subjob/${p.key}`}>{p.name}</Link>
                </span>
              ))}
            </Typography>
          ) : null}

          <Divider />
          <Stack direction="row" spacing={2} alignItems="center" flexWrap="wrap">
            <Typography variant="bodyRegular">Was this helpful?</Typography>
            <Button size="small" variant={vote === "helpful_yes" ? "contained" : "outlined"} onClick={() => rate(true)}>
              Yes
            </Button>
            <Button size="small" variant={vote === "helpful_no" ? "contained" : "outlined"} onClick={() => rate(false)}>
              No
            </Button>
            {it.url && !it.linkOnly ? (
              <Button size="small" href={it.url} target="_blank" rel="noopener noreferrer">
                Open the original
              </Button>
            ) : null}
          </Stack>
        </Stack>
      ) : null}
    </LibraryPage>
  );
};

export async function getServerSideProps({ locale }) {
  return { props: { ...(await serverSideTranslations(locale, ["common"])) } };
}

export default Item;

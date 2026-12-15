// The old static Library guide and the new card built from Field Guide's data, side by side, for review.
import { useEffect, useState } from "react";
import { useRouter } from "next/router";
import { Stack, Box, Skeleton, Alert } from "@mui/material";
import { serverSideTranslations } from "next-i18next/serverSideTranslations";
import { Card, Typography, Link } from "@ui";
import LibraryPage from "@components/library/LibraryPage";
import StateCard, { StatePicker, useStateCard } from "@components/library/StateCard";
import { libraryApi } from "@lib/library";

const oldSx = {
  lineHeight: 1.6,
  overflowWrap: "anywhere",
  "& img": { maxWidth: "100%", height: "auto" },
  "& table": { borderCollapse: "collapse", width: "100%", my: 2, fontSize: 14 },
  "& td, & th": { border: "1px solid #ddd", p: 1, verticalAlign: "top" },
  "& a": { color: "primary.main" },
};

export default function Compare() {
  const router = useRouter();
  const topic = router.query.topic;
  const state = String(router.query.state || "").toUpperCase();
  const { meta, card, error } = useStateCard(topic, state);
  const [old, setOld] = useState(null);
  const guides = card?.oldGuides?.filter((g) => g.itemId) || [];
  const [pick, setPick] = useState(0);
  const guide = guides[pick];
  useEffect(() => setPick(0), [state]);
  useEffect(() => {
    setOld(null);
    if (guide?.itemId) libraryApi.item(guide.itemId).then((d) => setOld(d.item)).catch(() => setOld({ missing: true }));
  }, [guide?.itemId]);
  return (
    <LibraryPage heading="Old guide and new card, side by side">
      <Stack spacing={2}>
        <Stack direction="row" spacing={2} alignItems="center" flexWrap="wrap">
          {meta?.states?.length ? (
            <StatePicker value={state} states={meta.states} onChange={(s) => router.push(`/library/compare/${topic}/${s}`)} />
          ) : null}
          <Link href={`/library/state/${state}/${topic}`}>
            <Typography variant="bodySmall">Open the new card on its own</Typography>
          </Link>
        </Stack>
        {error ? <Alert severity="error">{error}</Alert> : null}
        <Box sx={{ display: "grid", gridTemplateColumns: { xs: "1fr", lg: "1fr 1fr" }, gap: 3, alignItems: "start" }}>
          <Stack spacing={1}>
            <Typography variant="bodySmall" bold lightened>
              OLD: STATIC GUIDE
            </Typography>
            {guides.length > 1 ? (
              <Stack direction="row" gap={1} flexWrap="wrap">
                {guides.map((g, i) => (
                  <Box
                    key={g.url}
                    component="button"
                    type="button"
                    onClick={() => setPick(i)}
                    sx={{ border: "1px solid #ccc", borderRadius: 4, px: 1.25, py: 0.25, bgcolor: i === pick ? "#E6F6F5" : "white", cursor: "pointer", fontSize: 13 }}
                  >
                    {g.title}
                  </Box>
                ))}
              </Stack>
            ) : null}
            <Card>
              {!card || (guide && !old) ? <Skeleton variant="rounded" height={400} /> : null}
              {card && !guide ? <Typography variant="bodyRegular">No old guide is linked for {card.stateName}.</Typography> : null}
              {old?.missing ? <Typography variant="bodyRegular">The old guide could not be opened.</Typography> : null}
              {old && !old.missing ? (
                <Stack spacing={1}>
                  <Typography variant="h4">{old.title}</Typography>
                  <Typography variant="bodySmall" lightened>
                    {[old.authorName, old.updatedAt ? `updated ${String(old.updatedAt).slice(0, 10)}` : null].filter(Boolean).join(" · ")}
                  </Typography>
                  <Box sx={{ ...oldSx, maxHeight: "75vh", overflow: "auto", pr: 1 }} dangerouslySetInnerHTML={{ __html: old.bodyHtml || "" }} />
                </Stack>
              ) : null}
            </Card>
          </Stack>
          <Stack spacing={1}>
            <Typography variant="bodySmall" bold lightened>
              NEW: BUILT FROM FIELD GUIDE DATA
            </Typography>
            {!card && !error ? <Skeleton variant="rounded" height={400} /> : null}
            {card ? <StateCard card={card} /> : null}
          </Stack>
        </Box>
      </Stack>
    </LibraryPage>
  );
}

export async function getServerSideProps({ locale }) {
  return { props: { ...(await serverSideTranslations(locale, ["common"])) } };
}

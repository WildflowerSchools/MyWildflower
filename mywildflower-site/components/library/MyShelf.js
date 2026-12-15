// The reader's own shelf: resources they wrote, submitted or look after, and their bookmarks. Shown at the
// foot of the Documents tab (it was on the old "Start here" page).
import { useEffect, useState } from "react";
import { Stack, Box, Skeleton, Button } from "@mui/material";
import { Card, Typography, Link } from "@ui";
import { libraryApi, shortDate, kindLabel } from "@lib/library";

const statusText = { pending: "waiting for review", declined: "declined" };
const roleWords = {
  wrote: "you wrote it",
  added: "you added it",
  submitted: "you submitted it",
  steward: "you are its steward",
};
const roleText = (roles = []) => roles.map((r) => roleWords[r] || r).join(", ");
const SHOWN = 6;

/** A card listing some of the reader's own resources, with "Show all" past the first few. */
function MyList({ title, empty, load, ready, note, linked, href, hrefLabel }) {
  const [rows, setRows] = useState(null);
  const [failed, setFailed] = useState(false);
  const [all, setAll] = useState(false);
  useEffect(() => {
    if (!ready) return;
    load()
      .then(setRows)
      .catch(() => setFailed(true));
  }, [ready]);
  const shown = rows ? (all ? rows : rows.slice(0, SHOWN)) : [];
  return (
    <Card sx={{ height: "100%" }}>
      <Stack spacing={2}>
        <Stack direction="row" justifyContent="space-between" alignItems="baseline" spacing={1}>
          <Typography variant="bodyLarge" bold>
            {title}
            {rows?.length ? ` (${rows.length})` : ""}
          </Typography>
          {href && rows?.length ? (
            <Link href={href}>
              <Typography variant="bodySmall">{hrefLabel} →</Typography>
            </Link>
          ) : null}
        </Stack>
        {failed ? (
          <Typography variant="bodySmall" lightened>
            This could not be loaded just now.
          </Typography>
        ) : !rows ? (
          <Skeleton variant="rounded" height={80} />
        ) : !rows.length ? (
          <Typography variant="bodySmall" lightened>
            {empty}
          </Typography>
        ) : (
          <Stack spacing={1.5}>
            {shown.map((r) => (
              <Stack key={r.id} spacing={0.25}>
                {linked(r) ? (
                  <Link href={`/library/item/${r.id}`}>
                    <Typography variant="bodyRegular">{r.title}</Typography>
                  </Link>
                ) : (
                  <Typography variant="bodyRegular">{r.title}</Typography>
                )}
                {note(r) ? (
                  <Typography variant="bodySmall" lightened>
                    {note(r)}
                  </Typography>
                ) : null}
              </Stack>
            ))}
            {rows.length > SHOWN ? (
              <Button size="small" onClick={() => setAll(!all)} sx={{ alignSelf: "flex-start" }}>
                {all ? "Show fewer" : `Show all ${rows.length}`}
              </Button>
            ) : null}
          </Stack>
        )}
      </Stack>
    </Card>
  );
}

export default function MyShelf({ ready }) {
  return (
    <>
      <Box sx={{ display: "grid", gap: 3, gridTemplateColumns: { xs: "1fr", md: "1fr 1fr" } }}>
        <MyList
          title="My resources"
          href="/library/mine"
          hrefLabel="Manage"
          empty="Resources you wrote, submitted or look after as steward will show here."
          load={() => libraryApi.myResources().then((d) => d.resources)}
          ready={ready}
          note={(r) =>
            [roleText(r.roles), r.status !== "published" ? statusText[r.status] || r.status : null]
              .filter(Boolean)
              .join(" · ")
          }
          linked={(r) => r.status === "published"}
        />
        <MyList
          title="Bookmarks"
          empty="Bookmark a resource from its page and it will show here."
          load={() => libraryApi.bookmarks().then((d) => d.bookmarks)}
          ready={ready}
          note={(r) => [kindLabel(r), shortDate(r.dated || r.updatedAt)].filter(Boolean).join(" · ")}
          linked={() => true}
        />
      </Box>
      <Typography variant="bodySmall" lightened>
        New to Wisdom? <Link href="/library/help">Using Wisdom</Link> explains each part, and what &quot;live&quot; and
        &quot;snapshot&quot; mean on a document.
      </Typography>
    </>
  );
}

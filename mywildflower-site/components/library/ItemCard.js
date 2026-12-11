// One resource in a list, as a card like Network's: the title, one lightened line (type, date,
// attachments), a short summary, then small chips (staff pick, language, region). A series lists its
// parts. The whole card opens the resource, except a series, whose parts are links of their own.
import { Stack, Box } from "@mui/material";
import { Card, Typography, Link, Chip } from "@ui";
import { shortDate, kindLabel, libraryApi } from "@lib/library";

const clamp = (lines) => ({
  display: "-webkit-box",
  WebkitLineClamp: lines,
  WebkitBoxOrient: "vertical",
  overflow: "hidden",
});

export default function ItemCard({ item, context, showWhy = true }) {
  const meta = [
    kindLabel(item),
    item.author,
    item.dated || (item.updatedAt ? `Updated ${shortDate(item.updatedAt)}` : null),
    item.attachmentCount ? `${item.attachmentCount} attachment${item.attachmentCount > 1 ? "s" : ""}` : null,
    item.linkOnly ? "Link out" : null,
  ].filter(Boolean);
  const click = (id, extra) => libraryApi.click(id, { ...(context || {}), ...(extra || {}) });
  const text = (showWhy && item.why) || item.summary || item.description || null;
  const chips = [
    item.curation === "essential" ? { label: "Essential", variant: "primary" } : null,
    item.curation === "recommended" ? { label: "Staff pick" } : null,
    item.language === "es" ? { label: "Español" } : null,
    ...(item.regions || []).map((r) => ({ label: r.toUpperCase() })),
  ].filter(Boolean);
  const series = item.children?.length > 0;
  const title = (
    <Typography variant="bodyLarge" bold sx={clamp(2)}>
      {item.title}
    </Typography>
  );

  const card = (
    <Card size="small" hoverable={!series} sx={{ height: "100%" }}>
      <Stack spacing={1.25}>
        <Stack spacing={0.25}>
          {series ? (
            <Link href={`/library/item/${item.id}`} onClick={() => click(item.id)}>
              {title}
            </Link>
          ) : (
            title
          )}
          {meta.length ? (
            <Typography variant="bodySmall" lightened>
              {meta.join(" · ")}
            </Typography>
          ) : null}
        </Stack>
        {series ? (
          <Stack component="ol" sx={{ m: 0, pl: 2.5 }} spacing={0.25}>
            {item.children.map((c) => (
              <li key={c.id}>
                <Link href={`/library/item/${c.id}`} onClick={() => click(c.id, { viaSeries: item.id })}>
                  <Typography variant="bodySmall">{c.title}</Typography>
                </Link>
              </li>
            ))}
          </Stack>
        ) : null}
        {text ? (
          <Typography variant="bodyRegular" lightened sx={clamp(3)}>
            {text}
          </Typography>
        ) : null}
        {chips.length ? (
          <Stack direction="row" spacing={0.75} flexWrap="wrap" useFlexGap>
            {chips.map((c) => (
              <Chip key={c.label} label={c.label} size="small" variant={c.variant} />
            ))}
          </Stack>
        ) : null}
      </Stack>
    </Card>
  );

  if (series) return card;
  return (
    <Link href={`/library/item/${item.id}`} onClick={() => click(item.id)} style={{ display: "block", height: "100%", color: "inherit" }}>
      {card}
    </Link>
  );
}

/** Cards in a responsive grid, or a short note when there are none. */
export function ItemGrid({ items, context, empty = "Nothing here yet.", columns = 3, showWhy = true }) {
  if (!items?.length)
    return (
      <Typography variant="bodyRegular" lightened>
        {empty}
      </Typography>
    );
  return (
    <Box
      sx={{
        display: "grid",
        gap: 3,
        gridTemplateColumns: { xs: "1fr", sm: "repeat(2, minmax(0, 1fr))", lg: `repeat(${columns}, minmax(0, 1fr))` },
      }}
    >
      {items.map((it) => (
        <ItemCard key={it.id} item={it} context={context} showWhy={showWhy} />
      ))}
    </Box>
  );
}

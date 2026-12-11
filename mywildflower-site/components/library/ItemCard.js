// One resource in a list: title (to its page), why it is here, its parts if it is a series, a line of
// summary, and its type, region, date and attachments.
import { Stack, Chip } from "@mui/material";
import { Card, Typography, Link } from "@ui";
import { shortDate, kindLabel, libraryApi } from "@lib/library";

export default function ItemCard({ item, context, showWhy = true }) {
  const meta = [
    kindLabel(item),
    item.author,
    item.updatedAt ? `Updated ${shortDate(item.updatedAt)}` : null,
    item.attachmentCount ? `${item.attachmentCount} attachment${item.attachmentCount > 1 ? "s" : ""}` : null,
    item.linkOnly ? "Link out" : null,
  ].filter(Boolean);
  const click = (id, extra) => libraryApi.click(id, { ...(context || {}), ...(extra || {}) });
  const text = item.summary || (item.description ? item.description.slice(0, 220) + (item.description.length > 220 ? "…" : "") : null);
  return (
    <Card variant="lightened" size="small" sx={{ height: "100%" }}>
      <Stack spacing={1}>
        <Stack direction="row" spacing={1} alignItems="flex-start" justifyContent="space-between">
          <Link href={`/library/item/${item.id}`} onClick={() => click(item.id)}>
            <Typography variant="bodyLarge" bold>
              {item.title}
            </Typography>
          </Link>
          <Stack direction="row" spacing={0.5} flexWrap="wrap" useFlexGap justifyContent="flex-end">
            {item.curation === "essential" ? <Chip size="small" color="primary" label="Essential" /> : null}
            {item.curation === "recommended" ? <Chip size="small" label="Staff pick" /> : null}
            {item.dated ? <Chip size="small" variant="outlined" label={item.dated} /> : null}
            {item.language === "es" ? <Chip size="small" label="Español" /> : null}
            {(item.regions || []).map((r) => (
              <Chip key={r} size="small" variant="outlined" label={r.toUpperCase()} />
            ))}
          </Stack>
        </Stack>
        {showWhy && item.why ? (
          <Typography variant="bodySmall" lightened sx={{ fontStyle: "italic" }}>
            {item.why}
          </Typography>
        ) : null}
        {item.children?.length ? (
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
        {text ? <Typography variant="bodyRegular">{text}</Typography> : null}
        {meta.length ? (
          <Typography variant="bodySmall" lightened>
            {meta.join(" · ")}
          </Typography>
        ) : null}
      </Stack>
    </Card>
  );
}

/** Cards in a responsive grid, or a short note when there are none. */
export function ItemGrid({ items, context, empty = "Nothing here yet.", columns = 2 }) {
  if (!items?.length)
    return (
      <Typography variant="bodyRegular" lightened>
        {empty}
      </Typography>
    );
  return (
    <Stack
      sx={{ display: "grid", gap: 2, gridTemplateColumns: { xs: "1fr", md: `repeat(${columns}, minmax(0, 1fr))` } }}
    >
      {items.map((it) => (
        <ItemCard key={it.id} item={it} context={context} />
      ))}
    </Stack>
  );
}

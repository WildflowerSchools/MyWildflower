// One resource in a list: title (to its page), type, author, date and a line of description.
import { Stack, Chip } from "@mui/material";
import { Card, Typography, Link } from "@ui";
import { shortDate } from "@lib/library";

export default function ItemCard({ item }) {
  const meta = [
    item.isSeries ? "Series" : item.contentType,
    item.author,
    shortDate(item.dated || item.updatedAt),
  ].filter(Boolean);
  return (
    <Card variant="lightened" size="small">
      <Stack spacing={1}>
        <Stack direction="row" spacing={1} alignItems="center" flexWrap="wrap">
          <Link href={`/library/item/${item.id}`}>
            <Typography variant="bodyLarge" bold>
              {item.title}
            </Typography>
          </Link>
          {item.curation === "essential" ? <Chip size="small" color="primary" label="Essential" /> : null}
          {item.curation === "recommended" ? <Chip size="small" label="Recommended" /> : null}
          {item.language === "es" ? <Chip size="small" label="Español" /> : null}
        </Stack>
        {meta.length ? (
          <Typography variant="bodySmall" lightened>
            {meta.join(" · ")}
          </Typography>
        ) : null}
        {item.why || item.summary || item.description ? (
          <Typography variant="bodyRegular">{item.why || item.summary || item.description}</Typography>
        ) : null}
        {item.children?.length ? (
          <Typography variant="bodySmall" lightened>
            {item.children.length} {item.children.length === 1 ? "part" : "parts"}:{" "}
            {item.children.slice(0, 4).map((c) => c.title).join(", ")}
            {item.children.length > 4 ? ", …" : ""}
          </Typography>
        ) : null}
      </Stack>
    </Card>
  );
}

// One resource in a list, as a card like Network's: the title, one lightened line (type, author, date),
// a short summary, then small chips (staff pick, language, region). The whole card opens the resource.
//
// Series never repeat their parts beside them:
// - in lists (Start here, Most used, search) a series is one stacked card with its part count and its
//   first two parts, and a part shown on its own says which series it belongs to ("Part 2 of 6");
// - on the map and a sub-job page (seriesAs="group") a series is a titled list of its parts, like a folder.
import { Stack, Box, ButtonBase } from "@mui/material";
import NextLink from "next/link";
import { Card, Typography, Link, Chip } from "@ui";
import { shortDate, kindLabel, libraryApi } from "@lib/library";

const clamp = (lines) => ({
  display: "-webkit-box",
  WebkitLineClamp: lines,
  WebkitBoxOrient: "vertical",
  overflow: "hidden",
});

/** Two offset edges behind a card, so a series reads as a stack of resources. */
const stackSx = {
  position: "relative",
  height: "100%",
  pt: "6px",
  "&::before, &::after": {
    content: '""',
    position: "absolute",
    height: "24px",
    border: 1,
    borderColor: "grey.300",
    borderBottom: 0,
    borderRadius: "12px 12px 0 0",
    bgcolor: "background.paper",
  },
  "&::before": { top: 0, left: 16, right: 16 },
  "&::after": { top: "3px", left: 8, right: 8 },
  "& > *": { position: "relative", zIndex: 1 },
};

const Chips = ({ item }) => {
  const chips = [
    item.curation === "essential" ? { label: "Essential", variant: "primary" } : null,
    item.curation === "recommended" ? { label: "Staff pick" } : null,
    item.language === "es" ? { label: "Español" } : null,
    ...(item.regions || []).map((r) => ({ label: r.toUpperCase() })),
  ].filter(Boolean);
  if (!chips.length) return null;
  return (
    <Stack direction="row" spacing={0.75} flexWrap="wrap" useFlexGap>
      {chips.map((c) => (
        <Chip key={c.label} label={c.label} size="small" variant={c.variant} />
      ))}
    </Stack>
  );
};

const metaLine = (item, extra = [], showKind = true) =>
  [
    showKind ? kindLabel(item) : null,
    ...extra,
    item.author,
    item.dated || (item.updatedAt ? `Updated ${shortDate(item.updatedAt)}` : null),
    item.attachmentCount ? `${item.attachmentCount} attachment${item.attachmentCount > 1 ? "s" : ""}` : null,
    item.linkOnly ? "Link out" : null,
  ]
    .filter(Boolean)
    .join(" · ");

const partCount = (item) => item.children?.length || 0;
const partsWord = (n) => `${n} part${n === 1 ? "" : "s"}`;

/** "SERIES · 6 PARTS", the same label on the map, in lists and in search. */
const SeriesLabel = ({ n, title, sx }) => (
  <Typography variant="bodySmall" bold sx={{ color: "primary.main", ...sx }}>
    <Box component="span" sx={{ letterSpacing: "0.04em", textTransform: "uppercase" }}>
      Series · {partsWord(n)}
    </Box>
    {title ? (
      <Box component="span" sx={{ fontWeight: 400 }}>
        {" "}
        · {title}
      </Box>
    ) : null}
  </Typography>
);

/** A series in a list: one stacked card, its part count, its first two parts and a link to all. */
function SeriesCard({ item, context, showWhy }) {
  const click = (id, extra) => libraryApi.click(id, { ...(context || {}), ...(extra || {}) });
  const n = partCount(item);
  const text = (showWhy && item.why) || item.summary || item.description || null;
  return (
    <Box sx={stackSx}>
      <Card size="small" sx={{ height: "100%" }}>
        <Stack spacing={1.25}>
          <Stack spacing={0.25}>
            <SeriesLabel n={n} />
            <Link href={`/library/item/${item.id}`} onClick={() => click(item.id)}>
              <Typography variant="bodyLarge" bold sx={clamp(2)}>
                {item.title}
              </Typography>
            </Link>
            {metaLine(item, [], false) ? (
              <Typography variant="bodySmall" lightened>
                {metaLine(item, [], false)}
              </Typography>
            ) : null}
          </Stack>
          {text ? (
            <Typography variant="bodyRegular" lightened sx={clamp(2)}>
              {text}
            </Typography>
          ) : null}
          {n ? (
            <Stack spacing={0.5}>
              {item.children.slice(0, 2).map((c, i) => (
                <Link key={c.id} href={`/library/item/${c.id}`} onClick={() => click(c.id, { viaSeries: item.id })}>
                  <Typography variant="bodySmall" sx={clamp(1)}>
                    {i + 1}. {c.title}
                  </Typography>
                </Link>
              ))}
              {n > 2 ? (
                <Link href={`/library/item/${item.id}`} onClick={() => click(item.id)}>
                  <Typography variant="bodySmall">All {n} parts →</Typography>
                </Link>
              ) : null}
            </Stack>
          ) : null}
          <Chips item={item} />
        </Stack>
      </Card>
    </Box>
  );
}

/** A series on the map: a titled list of its parts, like a folder, instead of a tall card. */
function SeriesGroup({ item, context, shown = 4 }) {
  const click = (id, extra) => libraryApi.click(id, { ...(context || {}), ...(extra || {}) });
  const n = partCount(item);
  return (
    <Card size="small" sx={{ height: "100%" }}>
      <SeriesLabel n={n} />
      <Link href={`/library/item/${item.id}`} onClick={() => click(item.id)}>
        <Typography variant="bodyLarge" bold sx={{ ...clamp(2), mt: 0.5 }}>
          {item.title}
        </Typography>
      </Link>
      <Stack sx={{ mt: 1 }}>
        {item.children.slice(0, shown).map((c, i) => (
          <ButtonBase
            key={c.id}
            component={NextLink}
            href={`/library/item/${c.id}`}
            onClick={() => click(c.id, { viaSeries: item.id })}
            sx={{ justifyContent: "flex-start", textAlign: "left", py: 0.75, borderTop: 1, borderColor: "divider" }}
          >
            <Typography variant="bodyRegular" sx={clamp(1)}>
              {i + 1}. {c.title}
            </Typography>
          </ButtonBase>
        ))}
        {n > shown ? (
          <Box sx={{ pt: 0.75, borderTop: 1, borderColor: "divider" }}>
            <Link href={`/library/item/${item.id}`} onClick={() => click(item.id)}>
              <Typography variant="bodySmall">All {n} parts →</Typography>
            </Link>
          </Box>
        ) : null}
      </Stack>
    </Card>
  );
}

export default function ItemCard({ item, context, showWhy = true, seriesAs = "card" }) {
  if (partCount(item)) {
    return seriesAs === "group" ? (
      <SeriesGroup item={item} context={context} />
    ) : (
      <SeriesCard item={item} context={context} showWhy={showWhy} />
    );
  }
  const click = () => libraryApi.click(item.id, context || {});
  const text = (showWhy && item.why) || item.summary || item.description || null;
  return (
    <Link href={`/library/item/${item.id}`} onClick={click} style={{ display: "block", height: "100%", color: "inherit" }}>
      <Card size="small" hoverable sx={{ height: "100%" }}>
        <Stack spacing={1.25}>
          <Stack spacing={0.25}>
            {item.partOf && item.partOf.title && item.partOf.index === 1 ? (
              // In a list, the first part stands for its series: labelled like a series on the map.
              <SeriesLabel n={item.partOf.count} title={item.partOf.title} sx={clamp(1)} />
            ) : item.partOf ? (
              <Typography variant="bodySmall" bold sx={{ color: "primary.main", ...clamp(1) }}>
                Part {item.partOf.index} of {item.partOf.count}
                {item.partOf.title ? (
                  <Box component="span" sx={{ fontWeight: 400 }}>
                    {" "}
                    · {item.partOf.title}
                  </Box>
                ) : null}
              </Typography>
            ) : item.isSeries && item.seriesParts ? (
              <SeriesLabel n={item.seriesParts} />
            ) : null}
            <Typography variant="bodyLarge" bold sx={clamp(2)}>
              {item.title}
            </Typography>
            <Typography variant="bodySmall" lightened>
              {metaLine(item, [], !(item.isSeries && item.seriesParts))}
            </Typography>
          </Stack>
          {text ? (
            <Typography variant="bodyRegular" lightened sx={clamp(3)}>
              {text}
            </Typography>
          ) : null}
          <Chips item={item} />
        </Stack>
      </Card>
    </Link>
  );
}

/** Cards in a responsive grid, or a short note when there are none. */
export function ItemGrid({ items, context, empty = "Nothing here yet.", columns = 3, showWhy = true, seriesAs = "card" }) {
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
        <ItemCard key={it.id} item={it} context={context} showWhy={showWhy} seriesAs={seriesAs} />
      ))}
    </Box>
  );
}

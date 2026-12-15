// Knowledge cards in Wisdom: knowledge kept as data rather than as a document (a state's licensing rules, and the
// like), shown above the documents in search, on Questions and at the top of a map sub-job. A card kept per state
// opens for the state the reader asked about, else the one they last looked at, else asks.
import { useEffect, useState } from "react";
import { Stack, Box } from "@mui/material";
import { Typography, Link } from "@ui";
import { rememberedState } from "@lib/stateCards";

export function cardHref(card, remembered) {
  if (!card.perState || card.state) return card.href;
  return remembered ? `/library/state/${remembered}/${card.topic}` : card.href;
}

export default function KnowledgeCards({ cards, compact = false }) {
  const [remembered, setRemembered] = useState(null);
  useEffect(() => setRemembered(rememberedState()), []);
  if (!cards?.length) return null;
  // Full size, the cards sit in the same three-column grid as the documents below them.
  const Wrap = compact
    ? ({ children }) => <Stack spacing={1}>{children}</Stack>
    : ({ children }) => (
        <Box sx={{ display: "grid", gap: 2, gridTemplateColumns: { xs: "1fr", sm: "repeat(2, minmax(0, 1fr))", lg: "repeat(3, minmax(0, 1fr))" } }}>{children}</Box>
      );
  return (
    <Wrap>
      {cards.map((c) => (
        <Link key={c.href} href={cardHref(c, remembered)} sx={{ textDecoration: "none", display: "block", height: "100%" }}>
          <Box
            sx={{
              height: "100%",
              boxSizing: "border-box",
              p: compact ? 1.25 : 2,
              borderRadius: 2,
              border: 1,
              borderColor: "primary.light",
              bgcolor: "background.paper",
              "&:hover": { bgcolor: "action.hover" },
            }}
          >
            <Stack spacing={0.5}>
              <Typography variant={compact ? "bodySmall" : "bodyRegular"} bold>
                {c.perState && !c.state ? `${c.title} by state` : c.title}
              </Typography>
              {!compact ? (
                <Typography variant="bodySmall" lightened>
                  {c.description}
                  {c.perState && !c.state ? " Pick your state on the card." : ""}
                </Typography>
              ) : null}
            </Stack>
          </Box>
        </Link>
      ))}
    </Wrap>
  );
}

// Knowledge cards in Wisdom: knowledge kept as data rather than as a document (a state's licensing rules, and the
// like), shown above the documents in search, on Questions and at the top of a map sub-job. A card kept per state
// opens for the state the reader asked about, else the one they last looked at, else asks.
import { useEffect, useState } from "react";
import { Stack, Box, Chip } from "@mui/material";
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
  return (
    <Stack spacing={1}>
      {cards.map((c) => (
        <Link key={`${c.topic}-${c.state || ""}`} href={cardHref(c, remembered)} sx={{ textDecoration: "none" }}>
          <Box
            sx={{
              p: compact ? 1.25 : 2,
              borderRadius: 2,
              border: 1,
              borderColor: "primary.light",
              bgcolor: "background.paper",
              "&:hover": { bgcolor: "action.hover" },
            }}
          >
            <Stack spacing={0.5}>
              <Stack direction="row" spacing={1} alignItems="center" flexWrap="wrap" useFlexGap>
                <Typography variant={compact ? "bodySmall" : "bodyRegular"} bold>
                  {c.title}
                </Typography>
                <Chip size="small" color="primary" variant="outlined" label={c.label || "Card"} />
              </Stack>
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
    </Stack>
  );
}

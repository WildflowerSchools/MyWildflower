// A sample board resolution as a Wisdom card. The text lives in the board tool's catalog (shared/board/resolutions.ts),
// so the board tool drafts from the same wording people read here.
import { useState } from "react";
import { Stack, Box, Chip, Alert, Button } from "@mui/material";
import { Card, Typography, Link } from "@ui";

const Para = ({ children }) => (
  <Typography variant="bodyRegular" style={{ whiteSpace: "pre-line", lineHeight: 1.55 }}>
    {children}
  </Typography>
);

export default function ResolutionCard({ card }) {
  const [copied, setCopied] = useState(false);
  const copy = async () => {
    const text = card.certification ? `${card.title.toUpperCase()}\n\n${card.body}\n\n*********\n${card.certification}` : card.body;
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      setCopied(false);
    }
  };
  return (
    <Card>
      <Stack spacing={2}>
        <Stack direction="row" spacing={1} flexWrap="wrap" useFlexGap alignItems="center">
          <Chip size="small" label="Sample resolution" color="primary" variant="outlined" />
          {card.groupTitle ? <Chip size="small" label={card.groupTitle} /> : null}
          {card.credit ? (
            <Typography variant="bodySmall" lightened>
              From {card.credit}'s samples
            </Typography>
          ) : null}
        </Stack>
        <Box>
          <Typography variant="bodySmall" bold>
            When to use it
          </Typography>
          <Para>{card.when}</Para>
        </Box>
        {card.dated ? <Alert severity="warning">{card.dated}</Alert> : null}
        {card.notes ? (
          <Box sx={{ bgcolor: "#F2FAF9", borderRadius: 1, p: 2 }}>
            <Para>{card.notes}</Para>
          </Box>
        ) : null}
        <Box sx={{ border: "1px solid #e5e5e5", borderRadius: 1, p: 2, bgcolor: "#FCFCFC" }}>
          <Typography variant="bodyRegular" bold>
            {card.title}
          </Typography>
          <Box sx={{ mt: 1.5 }}>
            <Para>{card.body}</Para>
          </Box>
          {card.certification ? (
            <Box sx={{ mt: 2, pt: 2, borderTop: "1px dashed #ccc" }}>
              <Typography variant="bodySmall" lightened style={{ whiteSpace: "pre-line" }}>
                {card.certification}
              </Typography>
            </Box>
          ) : null}
        </Box>
        <Stack direction="row" spacing={1.5} flexWrap="wrap" useFlexGap alignItems="center">
          <Button variant="contained" size="small" href={`/board?resolution=${encodeURIComponent(card.key)}`}>
            Draft it for your board
          </Button>
          <Button variant="outlined" size="small" onClick={copy}>
            {copied ? "Copied" : "Copy the text"}
          </Button>
        </Stack>
        <Typography variant="bodySmall" lightened>
          Fill in every [bracket] and check it against your bylaws. In the board tool it goes on a meeting agenda, the board votes, and it is kept in the resolutions log.
        </Typography>
        {card.guidance ? (
          <Typography variant="bodySmall">
            Goes with: <Link href={card.guidance.path}>{card.guidance.title}</Link>
          </Typography>
        ) : null}
        {card.related?.length ? (
          <Box>
            <Typography variant="bodySmall" bold>
              More in {card.groupTitle || "this group"}
            </Typography>
            <Stack spacing={0.5} sx={{ mt: 0.5 }}>
              {card.related.map((r) => (
                <Link key={r.key} href={r.cardPath}>
                  <Typography variant="bodySmall">{r.title}</Typography>
                </Link>
              ))}
            </Stack>
          </Box>
        ) : null}
      </Stack>
    </Card>
  );
}

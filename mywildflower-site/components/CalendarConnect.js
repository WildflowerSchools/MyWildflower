// "Put these dates in your calendar": your private Wildflower calendar feed (checklist due dates for your
// schools and your boards' meetings), added to Google Calendar in one click or copied into any other
// calendar app. Calendar apps re-read the feed every few hours, so new dates show up on their own.
import { useState } from "react";
import { Alert, Popover, TextField, Box } from "@mui/material";
import { Stack, Typography, Button } from "@ui";
import { hostRequest } from "@lib/appFeedback";

const feedApi = {
  me: () => hostRequest("/api/calendar/me"),
  reset: () => hostRequest("/api/calendar/me/reset", { method: "POST" }),
};

export default function CalendarConnect({ compact = false }) {
  const [feed, setFeed] = useState(null);
  const [error, setError] = useState(null);
  const [anchor, setAnchor] = useState(null);
  const [copied, setCopied] = useState(false);

  const load = async () => {
    if (feed) return feed;
    try {
      const f = await feedApi.me();
      setFeed(f);
      return f;
    } catch (e) {
      setError(e.message || "The calendar isn't available just now.");
      return null;
    }
  };

  const google = async () => {
    // Open the window first (browsers block pop-ups opened after a wait), then point it at Google.
    const w = window.open("about:blank", "_blank");
    const f = await load();
    if (f && w) w.location.href = f.google;
    else if (w) w.close();
  };
  const other = async (e) => {
    setAnchor(e.currentTarget);
    setCopied(false);
    await load();
  };
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(feed.url);
      setCopied(true);
    } catch {
      setCopied(false);
    }
  };
  const reset = async () => {
    if (!window.confirm("Make a new calendar address? Calendars using the old one stop updating, and you add the new one again.")) return;
    try {
      setFeed(await feedApi.reset());
      setCopied(false);
    } catch (e) {
      setError(e.message);
    }
  };

  return (
    <Stack spacing={2}>
      {!compact ? (
        <Typography variant="bodySmall" lightened>
          Put your checklist due dates and board meetings in your own calendar. They stay up to date on their own.
        </Typography>
      ) : null}
      <Stack direction="row" spacing={2} alignItems="center" flexWrap="wrap" useFlexGap>
        <Button small variant="light" onClick={google} data-cy="calendar-google">
          <Typography variant="bodySmall" bold>
            Add to Google Calendar
          </Typography>
        </Button>
        <Button small variant="text" onClick={other}>
          <Typography variant="bodySmall" highlight>
            Other calendar apps
          </Typography>
        </Button>
      </Stack>
      {error ? (
        <Alert severity="warning" onClose={() => setError(null)}>
          {error}
        </Alert>
      ) : null}
      <Popover
        open={!!anchor}
        anchorEl={anchor}
        onClose={() => setAnchor(null)}
        anchorOrigin={{ vertical: "bottom", horizontal: "left" }}
      >
        <Box p={3} sx={{ maxWidth: 460 }}>
          <Stack spacing={2}>
            <Typography variant="bodyRegular" bold>
              Your calendar address
            </Typography>
            <Typography variant="bodySmall" lightened>
              In Apple Calendar choose File, New Calendar Subscription; in Outlook, Add calendar, Subscribe from web. Paste
              this address. Keep it to yourself: anyone with it can see these dates.
            </Typography>
            <TextField size="small" value={feed?.url || "…"} InputProps={{ readOnly: true }} onFocus={(e) => e.target.select()} />
            <Stack direction="row" spacing={2} alignItems="center">
              <Button small variant="light" onClick={copy} disabled={!feed}>
                <Typography variant="bodySmall" bold>
                  {copied ? "Copied" : "Copy"}
                </Typography>
              </Button>
              {feed?.webcal ? (
                <a href={feed.webcal}>
                  <Typography variant="bodySmall" highlight>
                    Open in my calendar app
                  </Typography>
                </a>
              ) : null}
              <Button small variant="text" onClick={reset} disabled={!feed}>
                <Typography variant="bodySmall" lightened>
                  Make a new address
                </Typography>
              </Button>
            </Stack>
          </Stack>
        </Box>
      </Popover>
    </Stack>
  );
}

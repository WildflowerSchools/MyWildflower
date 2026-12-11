// "App feedback": a screenshot of the page (taken before the dialog opens, so it shows the page),
// a category, and a note, sent to the shared review queue. Admins work the queue at /admin/feedback.
import { useRef, useState } from "react";
import {
  Dialog,
  DialogTitle,
  DialogContent,
  DialogActions,
  Button,
  TextField,
  Chip,
  Stack,
  FormControlLabel,
  Checkbox,
  Typography,
  Alert,
} from "@mui/material";
import { CAPTURE_EXCLUDE, captureVisiblePage, pageContext } from "@lib/capturePage";
import { feedbackApi, FEEDBACK_CATEGORIES } from "@lib/appFeedback";

/** Returns [open(), dialog]: call open() from any button, render dialog anywhere. */
export function useFeedbackDialog({ source = "mywildflower" } = {}) {
  const [open, setOpen] = useState(false);
  const [capturing, setCapturing] = useState(false);
  const [shot, setShot] = useState(null);
  const [include, setInclude] = useState(true);
  const [category, setCategory] = useState("bug");
  const [message, setMessage] = useState("");
  const [sending, setSending] = useState(false);
  const [error, setError] = useState(null);
  // The dialog can be dragged by its title, to see the page under it.
  const [offset, setOffset] = useState({ x: 0, y: 0 });
  const drag = useRef(null);
  const grab = (e) => {
    drag.current = { x: e.clientX, y: e.clientY, ox: offset.x, oy: offset.y };
    e.currentTarget.setPointerCapture(e.pointerId);
  };
  const move = (e) => {
    if (!drag.current) return;
    setOffset({ x: drag.current.ox + e.clientX - drag.current.x, y: drag.current.oy + e.clientY - drag.current.y });
  };
  const drop = () => { drag.current = null; };
  const [sent, setSent] = useState(false);

  const start = async () => {
    if (capturing) return;
    setCapturing(true);
    // let anything that triggered this (a closing menu) finish drawing first
    await new Promise((r) => setTimeout(r, 300));
    const picture = await captureVisiblePage("#ffffff");
    setCapturing(false);
    setShot(picture);
    setInclude(!!picture);
    setCategory("bug");
    setMessage("");
    setError(null);
    setSent(false);
    setOffset({ x: 0, y: 0 }); setOpen(true);
  };

  const send = async () => {
    if (!message.trim()) return setError("Write a note first.");
    setSending(true);
    setError(null);
    try {
      await feedbackApi.send({
        source,
        category,
        message,
        pageUrl: window.location.href,
        pagePath: window.location.pathname + window.location.search,
        pageTitle: document.title,
        screenshot: include ? shot : null,
        context: pageContext(),
      });
      setSent(true);
    } catch (e) {
      setError(e.message);
    } finally {
      setSending(false);
    }
  };

  const hint = FEEDBACK_CATEGORIES.find((c) => c.value === category)?.hint;
  const dialog = (
    <Dialog
      open={open}
      onClose={() => setOpen(false)}
      maxWidth="sm"
      fullWidth
      className={CAPTURE_EXCLUDE}
      PaperProps={{ style: { transform: `translate(${offset.x}px, ${offset.y}px)` } }}
      slotProps={{ backdrop: { style: { backgroundColor: "rgba(0,0,0,0.2)" } } }}
    >
      <DialogTitle sx={{ cursor: "move", userSelect: "none" }} title="Drag to move" onPointerDown={grab} onPointerMove={move} onPointerUp={drop} onPointerCancel={drop}>{sent ? "Thank you" : "App feedback"}</DialogTitle>
      <DialogContent>
        {sent ? (
          <Typography>
            Your note is in the review queue. The MyWildflower team reads
            every one.
          </Typography>
        ) : (
          <Stack spacing={2} sx={{ pt: 1 }}>
            <Stack direction="row" spacing={1} flexWrap="wrap" useFlexGap>
              {FEEDBACK_CATEGORIES.map((c) => (
                <Chip
                  key={c.value}
                  label={c.label}
                  title={c.hint}
                  color={category === c.value ? "primary" : "default"}
                  variant={category === c.value ? "filled" : "outlined"}
                  onClick={() => setCategory(c.value)}
                />
              ))}
            </Stack>
            <TextField
              autoFocus
              multiline
              minRows={4}
              label={hint}
              placeholder="What happened, what did you expect, or what would help?"
              value={message}
              onChange={(e) => setMessage(e.target.value)}
              inputProps={{ maxLength: 10000 }}
              fullWidth
            />
            {shot ? (
              <>
                <FormControlLabel
                  control={
                    <Checkbox
                      checked={include}
                      onChange={(e) => setInclude(e.target.checked)}
                    />
                  }
                  label="Include this screenshot"
                />
                <img
                  src={shot}
                  alt="Screenshot of the page"
                  style={{
                    width: "100%",
                    maxHeight: 220,
                    objectFit: "contain",
                    objectPosition: "top",
                    border: "1px solid #ddd",
                    borderRadius: 4,
                    opacity: include ? 1 : 0.3,
                  }}
                />
              </>
            ) : (
              <Typography variant="body2" color="text.secondary">
                A screenshot could not be taken; your note will be sent
                without one.
              </Typography>
            )}
            <Typography variant="caption" color="text.secondary">
              Sent with the page address and your browser and screen size, so
              we can see what you saw.
            </Typography>
            {error ? <Alert severity="error">{error}</Alert> : null}
          </Stack>
        )}
      </DialogContent>
      <DialogActions>
        {sent ? (
          <Button variant="contained" onClick={() => setOpen(false)}>
            Close
          </Button>
        ) : (
          <>
            <Button onClick={() => setOpen(false)}>Cancel</Button>
            <Button variant="contained" onClick={send} disabled={sending}>
              {sending ? "Sending…" : "Send"}
            </Button>
          </>
        )}
      </DialogActions>
    </Dialog>
  );
  return [start, dialog, capturing];
}

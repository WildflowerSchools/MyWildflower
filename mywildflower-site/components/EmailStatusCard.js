// The emails MyWildflower sent to a person and what SendGrid reported about each (sent, delivered, opened, bounced and
// so on). Shown on the person's page to administrators and the ops guide of the person's school or startup team; for
// anyone else the server says no and the card stays hidden. A bounced or dropped invitation gets a warning and a
// button to send it again.
import { useCallback, useEffect, useState } from "react";
import { Alert, Skeleton } from "@mui/material";
import { format, parseISO, isValid } from "date-fns";
import { Card, Stack, Typography, Button } from "@ui";
import peopleApi from "@api/people";

const STATUS = {
  sending: "Sending",
  sent: "Sent",
  failed: "Not sent",
  processed: "Sent",
  deferred: "Delayed",
  delivered: "Delivered",
  opened: "Opened",
  bounced: "Bounced",
  dropped: "Not delivered",
  spam_report: "Marked as spam",
};

const KIND = {
  network_invite: "Invitation to MyWildflower",
  school_added: "Added to a school",
  startup_invite: "Invitation to the Startup Journey",
  startup_partner_invite: "Invitation to join a startup team",
  school_partner_invite: "Invitation to join a school",
  sign_in_link: "Sign-in link",
  password_reset: "Password reset",
  new_tool: "New tool for their school",
  board_invite: "Board invitation",
  board_sign_in_link: "Board sign-in link",
  board_email_confirm: "Board email confirmation",
};

const when = (v) => {
  if (!v) return "";
  const d = parseISO(v);
  return isValid(d) ? format(d, "MMM d, yyyy 'at' h:mm a") : "";
};

const problemText = {
  bounced: "The invitation bounced: the receiving mail server refused it.",
  dropped: "The invitation was not delivered.",
  spam_report: "The person marked the invitation as spam.",
  failed: "The invitation did not go out.",
};

export default function EmailStatusCard({ personId }) {
  const [data, setData] = useState(null);
  const [hidden, setHidden] = useState(false);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState(null);

  const load = useCallback(() => {
    if (!personId) return;
    peopleApi
      .emailStatus(personId)
      .then(setData)
      .catch(() => setHidden(true)); // not an administrator or the ops guide, or the email log is off
  }, [personId]);
  useEffect(() => {
    load();
  }, [load]);

  if (hidden) return null;
  if (!data) return <Skeleton variant="rounded" height={100} />;

  const invite = data.latest_invite;
  const resend = async () => {
    setBusy(true);
    setNotice(null);
    try {
      const out = await peopleApi.resendInvite(personId);
      setNotice({ severity: "success", text: `The invitation was sent again to ${out.to}. Its status will show here in a few minutes.` });
      load();
    } catch (err) {
      setNotice({ severity: "error", text: err?.response?.data?.error || "The invitation could not be sent again." });
    } finally {
      setBusy(false);
    }
  };

  return (
    <Card>
      <Stack spacing={3}>
        <Typography variant="bodySmall" bold lightened>
          EMAILS FROM MYWILDFLOWER
        </Typography>
        {invite?.problem ? (
          <Alert severity="warning">
            <Stack spacing={2}>
              <span>
                {problemText[invite.status] || "The invitation was not delivered."}
                {invite.detail ? ` (${invite.detail})` : ""} Check that {invite.email} is right. If it isn't, correct the
                email on this profile first. An address that bounced once can stay blocked; if the invitation is not
                delivered again, ask the Wildflower tech team to clear the address in SendGrid.
              </span>
              <div>
                <Button small onClick={resend} disabled={busy}>
                  {busy ? "Sending..." : "Send invite again"}
                </Button>
              </div>
            </Stack>
          </Alert>
        ) : null}
        {notice ? <Alert severity={notice.severity}>{notice.text}</Alert> : null}
        {data.data.length === 0 ? (
          <Typography variant="bodyRegular" lightened>
            No emails recorded yet. Emails sent before this list was added are not shown.
          </Typography>
        ) : (
          data.data.map((e) => (
            <Stack key={e.id} spacing={0}>
              <Typography variant="bodyRegular" bold>
                {KIND[e.kind] || e.subject}
              </Typography>
              <Typography variant="bodySmall" lightened>
                {STATUS[e.status] || e.status}
                {e.status_at ? `, ${when(e.status_at)}` : ""}
                {e.opened_at && e.status !== "opened" ? ` (opened ${when(e.opened_at)})` : ""}
              </Typography>
              <Typography variant="bodySmall" lightened>
                Sent to {e.email} on {when(e.sent_at)}
              </Typography>
              {e.problem && e.detail ? (
                <Typography variant="bodySmall" lightened>
                  {e.detail}
                </Typography>
              ) : null}
            </Stack>
          ))
        )}
      </Stack>
    </Card>
  );
}

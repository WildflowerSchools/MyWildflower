// Staff queue: questions asked on Ask that the asker sent for staff review or offered to share. Staff add
// notes, mark them reviewed, and approve or reject sharing.
import { useEffect, useState } from "react";
import { Stack, Alert, Skeleton, Button, Chip, TextField } from "@mui/material";
import { serverSideTranslations } from "next-i18next/serverSideTranslations";
import { Card, Typography, Link } from "@ui";
import StaffPage, { ChoiceRow } from "@components/library/StaffPage";
import { useLibraryAccess } from "@components/library/LibraryPage";
import { fullDate } from "@lib/library";
import { staffApi } from "@lib/libraryStaff";

function Question({ it, onChange }) {
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const act = async (fn) => {
    setBusy(true);
    setError(null);
    try {
      await fn();
      await onChange();
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  };
  const share = it.share || {};
  return (
    <Card>
      <Stack spacing={1.25}>
        <Stack direction="row" spacing={1} justifyContent="space-between" alignItems="flex-start">
          <Typography variant="bodyRegular" bold>
            {it.question}
          </Typography>
          <Stack direction="row" spacing={0.5} sx={{ flexShrink: 0 }}>
            {it.reviewedAt ? <Chip size="small" color="success" label="Reviewed" /> : <Chip size="small" color="warning" label="Unreviewed" />}
            {share.requested ? (
              <Chip
                size="small"
                variant="outlined"
                color={share.status === "approved" ? "success" : share.status === "rejected" ? "default" : "info"}
                label={`Share: ${share.status === "pending" ? "waiting" : share.status}`}
              />
            ) : null}
          </Stack>
        </Stack>
        <Typography variant="bodySmall" lightened>
          {it.askerName} &lt;{it.askerEmail}&gt; · {fullDate(it.createdAt)}
          {share.requested ? ` · asked to share ${share.attribution === "name" ? "with their name" : "anonymously"}` : ""}
          {it.covered === false ? " · the Library did not cover this" : ""}
          {it.model ? ` · answered by ${it.model}` : ""}
        </Typography>
        <Typography variant="bodySmall" sx={{ whiteSpace: "pre-wrap", bgcolor: "action.hover", p: 1.5, borderRadius: 1 }}>
          {it.answer || "No answer was recorded."}
        </Typography>
        {it.citations?.length ? (
          <Stack component="ol" sx={{ m: 0, pl: 3 }}>
            {it.citations.map((c) => (
              <li key={c.itemId}>
                <Link href={`/library/item/${c.itemId}`}>
                  <Typography variant="bodySmall">{c.title}</Typography>
                </Link>
              </li>
            ))}
          </Stack>
        ) : null}
        {it.notes?.map((n) => (
          <Typography key={n.id} variant="bodySmall">
            <strong>{n.authorName}</strong> · {fullDate(n.createdAt)}: {n.body}
          </Typography>
        ))}
        <TextField size="small" multiline minRows={2} value={note} onChange={(e) => setNote(e.target.value)} placeholder="What did we learn from this question?" inputProps={{ "aria-label": "Add a note" }} />
        {error ? <Alert severity="error">{error}</Alert> : null}
        <Stack direction="row" spacing={1} flexWrap="wrap" useFlexGap>
          <Button size="small" disabled={busy || !note.trim()} onClick={() => act(() => staffApi.post(`/questions/${it.id}/notes`, { body: note.trim() }).then(() => setNote("")))}>
            Save note
          </Button>
          <Button size="small" variant={it.reviewedAt ? "text" : "contained"} disabled={busy} onClick={() => act(() => staffApi.patch(`/questions/${it.id}`, { reviewed: !it.reviewedAt }))}>
            {it.reviewedAt ? "Mark unreviewed" : "Mark reviewed"}
          </Button>
          {share.requested && share.status !== "approved" ? (
            <Button size="small" disabled={busy} onClick={() => act(() => staffApi.patch(`/questions/${it.id}`, { shareStatus: "approved" }))}>
              Approve sharing
            </Button>
          ) : null}
          {share.requested && share.status !== "rejected" ? (
            <Button size="small" disabled={busy} onClick={() => act(() => staffApi.patch(`/questions/${it.id}`, { shareStatus: "rejected" }))}>
              Reject sharing
            </Button>
          ) : null}
        </Stack>
        {it.reviewedAt ? (
          <Typography variant="bodySmall" lightened>
            Reviewed by {it.reviewedBy} on {fullDate(it.reviewedAt)}
            {it.shareDecidedAt ? ` · sharing decided by ${it.shareDecidedBy} on ${fullDate(it.shareDecidedAt)}` : ""}
          </Typography>
        ) : null}
      </Stack>
    </Card>
  );
}

const Questions = () => {
  const { ready } = useLibraryAccess();
  const [reviewed, setReviewed] = useState("unreviewed");
  const [share, setShare] = useState("all");
  const [page, setPage] = useState(1);
  const [data, setData] = useState(null);
  const [error, setError] = useState(null);
  const load = () =>
    staffApi
      .get(`/questions?reviewed=${reviewed}&share=${share}&page=${page}&limit=25`)
      .then(setData)
      .catch((e) => setError(e.message));
  useEffect(() => setPage(1), [reviewed, share]);
  useEffect(() => {
    if (ready) load();
  }, [ready, reviewed, share, page]);
  const p = data?.pagination;
  return (
    <StaffPage section="questions" title="User questions" blurb="Questions appear here when the asker ticks “let staff review this” or offers to share it.">
      <Stack direction={{ xs: "column", md: "row" }} spacing={2}>
        <ChoiceRow label="Review state" value={reviewed} onChange={setReviewed} options={[["all", "All"], ["unreviewed", "Unreviewed"], ["reviewed", "Reviewed"]]} />
        <ChoiceRow label="Sharing" value={share} onChange={setShare} options={[["all", "All"], ["pending", "Waiting on approval"], ["approved", "Approved"], ["rejected", "Rejected"]]} />
      </Stack>
      {error ? <Alert severity="error">{error}</Alert> : null}
      {!data && !error ? <Skeleton variant="rounded" height={160} /> : null}
      {data && !data.questions.length ? (
        <Typography variant="bodyRegular" lightened>
          No question matches these filters.
        </Typography>
      ) : null}
      {data?.questions.map((it) => (
        <Question key={it.id} it={it} onChange={load} />
      ))}
      {p && p.pageCount > 1 ? (
        <Stack direction="row" spacing={2} alignItems="center">
          <Button size="small" disabled={page <= 1} onClick={() => setPage(page - 1)}>
            Previous
          </Button>
          <Typography variant="bodySmall">
            Page {page} of {p.pageCount} · {p.total} total
          </Typography>
          <Button size="small" disabled={page >= p.pageCount} onClick={() => setPage(page + 1)}>
            Next
          </Button>
        </Stack>
      ) : null}
    </StaffPage>
  );
};

export async function getServerSideProps({ locale }) {
  return { props: { ...(await serverSideTranslations(locale, ["common"])) } };
}

export default Questions;

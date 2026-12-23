// Staff queue: materials teacher leaders shared, waiting for a decision (publish on the map, or decline
// with a note), and documents boards shared, which are up already and wait to be looked over. Published and declined ones can be listed too.
import { useEffect, useState } from "react";
import { Stack, Alert, Skeleton, Button, TextField, Chip, FormControlLabel, Checkbox, Divider } from "@mui/material";
import { Card, Typography, Link } from "@ui";
import { ChoiceRow, PlacementPicker, useMapChoices } from "@components/library/StaffPage";
import { useLibraryAccess } from "@components/library/LibraryPage";
import { fullDate } from "@lib/library";
import { staffApi } from "@lib/libraryStaff";

const kindText = (r) =>
  r.nativeKind === "google"
    ? `Google ${r.googleKind === "spreadsheets" ? "Sheet" : r.googleKind === "presentation" ? "Slides" : r.googleKind === "document" ? "Doc" : "file"}`
    : "Uploaded file";

function Contribution({ r, subs, stages, types, onDone }) {
  const type = types.find((t) => t.key === r.materialTypeKey);
  // A document a school's board shared: already up for everyone, and here to be looked over.
  const live = r.status === "published" && r.awaitingLook;
  const [open, setOpen] = useState(false);
  const [title, setTitle] = useState(r.title);
  const [desc, setDesc] = useState(r.description || "");
  const [chosen, setChosen] = useState(() => r.subjobKeys?.length ? r.subjobKeys : subs.filter((s) => s.jobKey === type?.jobKey).map((s) => s.key).slice(0, 1));
  const [stageKeys, setStageKeys] = useState([]);
  const [note, setNote] = useState("");
  const [copy, setCopy] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const act = async (fn) => {
    setBusy(true);
    setError(null);
    try {
      await fn();
      onDone();
    } catch (e) {
      setError(e.message);
      setBusy(false);
    }
  };
  return (
    <Card>
      <Stack spacing={1.5}>
        <Stack direction={{ xs: "column", md: "row" }} justifyContent="space-between" spacing={2}>
          <Stack spacing={0.25}>
            <Typography variant="bodySmall" lightened>
              {type ? type.name : "Other resource"} · {kindText(r)}
            </Typography>
            {r.status === "published" ? (
              <Link href={`/library/item/${r.id}`}>
                <Typography variant="bodyLarge" bold>
                  {r.title}
                </Typography>
              </Link>
            ) : (
              <Typography variant="bodyLarge" bold>
                {r.title}
              </Typography>
            )}
            <Typography variant="bodySmall" lightened>
              From {r.authorName || "unknown"}
              {r.authorEmail ? ` (${r.authorEmail})` : ""} · {fullDate(r.createdAt)} ·{" "}
              <a href={r.url} target="_blank" rel="noopener noreferrer">
                open the original ↗
              </a>
            </Typography>
          </Stack>
          {r.status === "pending" || live ? (
            <Button variant={open ? "text" : "contained"} onClick={() => setOpen(!open)} sx={{ alignSelf: "flex-start" }}>
              {open ? "Close" : "Review"}
            </Button>
          ) : (
            <Chip size="small" color={r.status === "published" ? "success" : "error"} label={r.status === "published" ? "Published" : "Not added"} />
          )}
        </Stack>
        {live ? (
          <Alert severity="info">
            This is already in the Library for everyone. Look it over: keep it, tidy its title or place, or take it down.
          </Alert>
        ) : null}
        {r.contributionNote ? (
          <Typography variant="bodySmall" sx={{ borderLeft: 3, borderColor: "divider", pl: 1.5 }}>
            {r.contributionNote}
          </Typography>
        ) : null}
        <Typography variant="bodySmall" lightened>
          {r.bodyText
            ? `${r.bodyText}${r.bodyText.length >= 600 ? "…" : ""}`
            : "No text could be read yet (a private Google file, or a file without text). Open the original to check it."}
        </Typography>
        {open ? (
          <>
            <Divider />
            <Stack direction={{ xs: "column", sm: "row" }} spacing={1}>
              <TextField size="small" fullWidth label="Title" value={title} onChange={(e) => setTitle(e.target.value)} />
              <TextField size="small" fullWidth label="One-line description" value={desc} onChange={(e) => setDesc(e.target.value)} placeholder="What it is and when to use it" />
            </Stack>
            <PlacementPicker subs={subs} chosen={chosen} setChosen={setChosen} stages={stages} stageKeys={stageKeys} setStageKeys={setStageKeys} />
            {r.nativeKind === "google" ? (
              <FormControlLabel
                control={<Checkbox size="small" checked={copy} onChange={(e) => setCopy(e.target.checked)} />}
                label={
                  <Typography variant="bodySmall">
                    <strong>Copy into the Library's Drive</strong> and link to the copy. Untick only if the contributor will keep
                    this file up to date: the Library then shows whatever they change in it, without review, and loses it if
                    they delete it.
                  </Typography>
                }
              />
            ) : null}
            {error ? <Alert severity="error">{error}</Alert> : null}
            <Stack direction={{ xs: "column", sm: "row" }} spacing={1} alignItems={{ sm: "center" }}>
              <TextField size="small" fullWidth value={note} onChange={(e) => setNote(e.target.value)} placeholder={live ? "If taking it down, a short note for the person who shared it" : "If declining, a short note for the contributor"} />
              <Button disabled={busy} sx={{ flexShrink: 0 }} onClick={() => act(() => staffApi.post(`/native/contributions/${r.id}/decline`, { note }))}>
                {live ? "Take it down" : "Decline"}
              </Button>
              <Button
                variant="contained"
                disabled={busy || !chosen.length}
                sx={{ flexShrink: 0 }}
                onClick={() =>
                  act(() =>
                    staffApi.post(`/native/contributions/${r.id}/approve`, {
                      subjobKeys: chosen,
                      stages: stageKeys,
                      title,
                      description: desc || null,
                      copyToWisdom: copy,
                    })
                  )
                }
              >
                {busy ? "Working…" : live ? "Keep it" : "Publish on the map"}
              </Button>
            </Stack>
          </>
        ) : null}
      </Stack>
    </Card>
  );
}

export default function SharedPanel() {
  const { ready } = useLibraryAccess();
  const { subs, stages } = useMapChoices(ready);
  const [status, setStatus] = useState("pending");
  const [data, setData] = useState(null);
  const [error, setError] = useState(null);
  const load = () =>
    staffApi
      .get(`/native/contributions?status=${status}`)
      .then(setData)
      .catch((e) => setError(e.message));
  useEffect(() => {
    if (!ready) return;
    setData(null);
    load();
  }, [ready, status]);
  return (
    <>
      <ChoiceRow
        label="Status"
        value={status}
        onChange={setStatus}
        options={[
          ["pending", "Waiting"],
          ["published", "Published"],
          ["declined", "Not added"],
          ["all", "All"],
        ]}
      />
      {error ? <Alert severity="error">{error}</Alert> : null}
      {!data && !error ? <Skeleton variant="rounded" height={160} /> : null}
      {data && !data.contributions.length ? (
        <Typography variant="bodyRegular" lightened>
          Nothing here.
        </Typography>
      ) : null}
      {data?.contributions.map((r) => (
        <Contribution key={r.id} r={r} subs={subs} stages={stages} types={data.types} onDone={load} />
      ))}
    </>
  );
}

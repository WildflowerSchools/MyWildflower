// Staff overview: the AI pause switch, counts and spend, the nightly refresh (re-index), and moving the
// remaining items off Connected.
import { useState } from "react";
import { Stack, Alert, Skeleton, Button, Box } from "@mui/material";
import { serverSideTranslations } from "next-i18next/serverSideTranslations";
import { Card, Typography, Link } from "@ui";
import StaffPage from "@components/library/StaffPage";
import { useLibraryAccess } from "@components/library/LibraryPage";
import { useStaffGet, useAction, Metrics, RunInfo } from "@components/library/StaffKit";
import { staffApi } from "@lib/libraryStaff";

function ImportPanel({ ready, onChange }) {
  const [openRun, setOpenRun] = useState(null);
  const status = useStaffGet(ready, "/import/status", { poll: (d) => d?.running });
  const run = useStaffGet(ready && !!openRun, openRun ? `/runs/${openRun}` : null, { poll: (d) => d?.status === "running" });
  const act = useAction();
  const d = status.data;
  if (status.error) return <Alert severity="error">{status.error}</Alert>;
  if (!d) return <Skeleton variant="rounded" height={160} />;
  const c = d.counts;
  const remaining = c.remainingPosts + c.remainingSeries + c.remainingQuestions;
  const start = (b) =>
    act.run(async () => {
      const r = await staffApi.post("/import/start", b);
      setOpenRun(r.runId);
      await status.reload();
      onChange?.();
    });
  const busy = d.running || act.busy;
  return (
    <Card>
      <Stack spacing={1.5}>
        <Typography variant="h4" bold>
          Move off Connected
        </Typography>
        <Typography variant="bodySmall" lightened>
          Copies every Connected item into the Library for good: files go to the Library's Drive folder (Office files become Google Docs, Slides and Sheets), posts with real text become Google Docs, and series and questions become Library items. Ids, placements, curation and votes are kept. It can be stopped and run again; finished items are skipped and failed ones retried. Try a few first, then import everything.
        </Typography>
        <Stack direction="row" spacing={1} flexWrap="wrap" useFlexGap>
          <Button variant="contained" disabled={busy || !d.driveReady || remaining === 0} onClick={() => start({})}>
            {d.running ? "Importing…" : "Import everything"}
          </Button>
          <Button variant="outlined" disabled={busy || !d.driveReady || remaining === 0} onClick={() => start({ limit: 5 })}>
            Import 5 as a test
          </Button>
          <Button variant="outlined" disabled={busy || remaining === 0} onClick={() => start({ dryRun: true, limit: 50 })}>
            Dry run (next 50)
          </Button>
        </Stack>
        {!d.driveReady ? (
          <Alert severity="info">Drive is not set up here. GOOGLE_SERVICE_ACCOUNT_JSON and GOOGLE_SHARED_DRIVE_ID must be set for files to be uploaded. A dry run still works.</Alert>
        ) : null}
        <Metrics
          items={[
            ["Still in Connected", remaining],
            ["Posts left", c.remainingPosts],
            ["Series left", c.remainingSeries],
            ["Questions left", c.remainingQuestions],
            ["Imported", c.imported],
            ["Files in Drive", c.files],
            ["Failed last time", c.failed],
          ]}
        />
        <Typography variant="bodySmall">
          Connected sync is <b>{d.connectedSyncEnabled ? "on" : "off"}</b>:{" "}
          {d.connectedSyncEnabled
            ? "the nightly refresh still reads Connected for items not yet imported. It switches itself off when nothing is left."
            : "the nightly refresh no longer talks to Connected; it only refreshes Google files. Connected can be shut down."}{" "}
          <Button
            size="small"
            variant="text"
            disabled={act.busy}
            onClick={() =>
              act.run(async () => {
                await staffApi.put("/settings", { connectedSyncEnabled: !d.connectedSyncEnabled });
                await status.reload();
              })
            }
          >
            {d.connectedSyncEnabled ? "Switch off now" : "Switch back on"}
          </Button>
        </Typography>
        {act.error ? <Alert severity="error">{act.error}</Alert> : null}
        <RunInfo run={run.data || d.lastRuns[0]} runs={d.lastRuns} open={!!openRun} onOpen={setOpenRun} />
        {d.failed.length ? (
          <Stack spacing={0.5}>
            <Typography variant="bodyRegular" bold>
              Could not be imported
            </Typography>
            <Typography variant="bodySmall" lightened>
              These are retried on the next run. If one keeps failing, open it to see what it holds.
            </Typography>
            {d.failed.map((f) => (
              <Typography key={f.id} variant="bodySmall">
                <Link href={`/library/item/${f.id}`}>{f.title}</Link> ({f.kind}) {f.error}
              </Typography>
            ))}
          </Stack>
        ) : null}
      </Stack>
    </Card>
  );
}

const Overview = () => {
  const { ready } = useLibraryAccess();
  const [openRun, setOpenRun] = useState(null);
  const ov = useStaffGet(ready, "/overview", { poll: (d) => d?.indexing });
  const run = useStaffGet(ready && !!openRun, openRun ? `/runs/${openRun}` : null, { poll: (d) => d?.status === "running" });
  const act = useAction();
  const d = ov.data;
  const s = d?.settings;
  const reindex = (full) =>
    act.run(async () => {
      const r = await staffApi.post("/reindex", { full });
      setOpenRun(r.runId);
      await ov.reload();
    });
  return (
    <StaffPage section="overview" title="Library overview">
      {ov.error ? <Alert severity="error">{ov.error}</Alert> : null}
      {!d && !ov.error ? <Skeleton variant="rounded" height={240} /> : null}
      {d ? (
        <>
          <Alert
            severity={s.killSwitch ? "warning" : "success"}
            action={
              <Button
                color={s.killSwitch ? "primary" : "error"}
                variant="contained"
                size="small"
                disabled={act.busy}
                onClick={() =>
                  act.run(async () => {
                    await staffApi.put("/settings", { killSwitch: !s.killSwitch });
                    await ov.reload();
                  })
                }
              >
                {s.killSwitch ? "Resume AI features" : "Pause all AI features"}
              </Button>
            }
          >
            <b>AI pause switch:</b> {s.killSwitch ? "ON. Draft feedback and Ask are paused for everyone." : "Off. Draft feedback and Ask are running."}
          </Alert>
          <Metrics
            items={[
              ["Items", d.counts.items],
              ["With searchable text", d.counts.withText],
              ["Link-only", d.counts.linkOnly],
              ["Embedded passages", d.counts.chunks],
              ["Dated items awaiting a decision", d.counts.pendingReview],
              ["People", `${d.counts.users} (${d.counts.staff} staff)`],
              ["Draft reviews today", `${d.usageToday.reviews} / ${s.reviewsPerDayGlobal}`],
              ["Ask turns today", `${d.usageToday.chatTurns} / ${s.chatTurnsPerDayGlobal}`],
              ["Spend today", `$${(d.usageToday.reviewCost + d.usageToday.chatCost).toFixed(2)}`],
              ["Draft reviews all time", `${d.counts.submissions} ($${d.counts.submissionCost.toFixed(2)})`],
            ]}
          />
          <Card>
            <Stack spacing={1.5}>
              <Typography variant="h4" bold>
                {s.connectedSyncEnabled ? "Re-index Connected" : "Nightly refresh"}
              </Typography>
              <Typography variant="bodySmall" lightened>
                {s.connectedSyncEnabled
                  ? "Pulls every post, series and question from Connected, reads attachment and linked Google Doc text, embeds what changed, writes summaries and recomputes scores. Runs every night; run it now after big changes in Connected."
                  : "Connected sync is off. The refresh picks up edits made in Google, embeds what changed, writes summaries and recomputes scores."}
              </Typography>
              <Stack direction="row" spacing={1} flexWrap="wrap" useFlexGap>
                <Button variant="contained" disabled={d.indexing || d.importing || act.busy} onClick={() => reindex(false)}>
                  {d.indexing ? "Running…" : s.connectedSyncEnabled ? "Re-index now" : "Refresh now"}
                </Button>
                <Button variant="outlined" disabled={d.indexing || d.importing || act.busy} onClick={() => reindex(true)}>
                  Full re-index
                </Button>
                <Button
                  variant="outlined"
                  disabled={act.busy}
                  onClick={() =>
                    act.run(async () => {
                      await staffApi.post("/rescore");
                      await ov.reload();
                    })
                  }
                >
                  Recompute scores
                </Button>
              </Stack>
              {act.error ? <Alert severity="error">{act.error}</Alert> : null}
              {run.data || d.lastRuns[0] ? (
                <RunInfo run={run.data || d.lastRuns[0]} runs={d.lastRuns} open={!!openRun} onOpen={setOpenRun} />
              ) : (
                <Typography variant="bodySmall" lightened>
                  No refresh has run on this site yet.
                </Typography>
              )}
            </Stack>
          </Card>
          <ImportPanel ready={ready} onChange={ov.reload} />
          <Box>
            <Typography variant="bodySmall" lightened>
              Draft feedback: {s.reviewModel} ({s.reviewEffort}) · Ask and summaries: {s.chatModel} / {s.assistModel} · Embeddings: {s.embeddingModel} · {s.reviewsPerAccountPerDay} reviews per person per day, {s.reviewsPerDayGlobal} per day overall. <Link href="/library/admin/settings">Change in Settings</Link>.
            </Typography>
          </Box>
        </>
      ) : null}
    </StaffPage>
  );
};

export async function getServerSideProps({ locale }) {
  return { props: { ...(await serverSideTranslations(locale, ["common"])) } };
}

export default Overview;

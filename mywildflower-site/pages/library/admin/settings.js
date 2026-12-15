// Staff settings: AI models, daily limits and cost controls, and the helpfulness score.
import { useEffect, useState } from "react";
import { Stack, Alert, Skeleton, Button, TextField, MenuItem, Box } from "@mui/material";
import { serverSideTranslations } from "next-i18next/serverSideTranslations";
import { Card, Typography } from "@ui";
import StaffPage from "@components/library/StaffPage";
import { useLibraryAccess } from "@components/library/LibraryPage";
import { useStaffGet, useAction } from "@components/library/StaffKit";
import { staffApi } from "@lib/libraryStaff";

const MODELS = ["gpt-5.6-sol", "gpt-5.6-terra", "gpt-5.6-luna", "claude-opus-5-5", "claude-sonnet-5-5", "claude-haiku-5-5"];
const Grid = ({ children }) => <Box sx={{ display: "grid", gap: 2, gridTemplateColumns: "repeat(auto-fill, minmax(220px, 1fr))" }}>{children}</Box>;

const Settings = () => {
  const { ready } = useLibraryAccess();
  const q = useStaffGet(ready, "/settings");
  const [form, setForm] = useState(null);
  const [saved, setSaved] = useState(false);
  const act = useAction();
  useEffect(() => {
    if (q.data) setForm(q.data.settings);
  }, [q.data]);
  const set = (k, v) => {
    setSaved(false);
    setForm({ ...form, [k]: v });
  };
  const num = (k, label) => <TextField key={k} size="small" type="number" label={label} value={form[k]} onChange={(e) => set(k, Number(e.target.value))} inputProps={{ min: 0, step: "any" }} />;
  const sel = (k, label, opts) => (
    <TextField key={k} size="small" select label={label} value={form[k]} onChange={(e) => set(k, e.target.value)}>
      {opts.map((o) => (
        <MenuItem key={o} value={o}>
          {o}
        </MenuItem>
      ))}
    </TextField>
  );
  const weight = (k, label) => (
    <TextField key={k} size="small" type="number" label={label} value={form.scoreWeights[k]} inputProps={{ min: 0, max: 1, step: 0.05 }} onChange={(e) => set("scoreWeights", { ...form.scoreWeights, [k]: Number(e.target.value) })} />
  );
  const save = () =>
    act.run(async () => {
      const { staffDomain, ...rest } = form; // Wildflower staff are decided by the host; the domain is not used here
      await staffApi.put("/settings", rest);
      await q.reload();
      setSaved(true);
    });
  const worst = form ? (form.reviewsPerDayGlobal * ((11_000 * 4 + (form.maxReviewOutputTokens + 8000) * 20) / 1e6)).toFixed(0) : 0;
  return (
    <StaffPage section="settings" title="Settings">
      {q.error ? <Alert severity="error">{q.error}</Alert> : null}
      {!form && !q.error ? <Skeleton variant="rounded" height={300} /> : null}
      {form ? (
        <>
          <Card>
            <Stack spacing={1.5}>
              <Typography variant="h4" bold>
                Models
              </Typography>
              <Grid>
                {sel("reviewModel", "Draft feedback", MODELS)}
                {sel("reviewEffort", "Draft feedback reasoning effort", ["low", "medium", "high"])}
                {sel("assistModel", "Query rewriting, explanations, summaries", MODELS)}
                {sel("chatModel", "Ask answers", MODELS)}
                {sel("embeddingModel", "Embeddings", ["text-embedding-3-small", "text-embedding-3-large"])}
              </Grid>
              <Typography variant="bodySmall" lightened>
                Each material type can override the model and effort. Changing the embedding model needs a full re-index. The Claude models need the ANTHROPIC_API_KEY secret; embeddings always use OpenAI. Each review, answer and draft records the model that ran it.
              </Typography>
            </Stack>
          </Card>
          <Card>
            <Stack spacing={1.5}>
              <Typography variant="h4" bold>
                Limits and cost controls
              </Typography>
              <Grid>
                {num("reviewsPerAccountPerDay", "Draft reviews per person per day")}
                {num("reviewsPerDayGlobal", "Draft reviews per day, whole site")}
                {num("chatTurnsPerAccountPerDay", "Ask turns per person per day")}
                {num("chatTurnsPerDayGlobal", "Ask turns per day, whole site")}
                {num("draftsPerAccountPerDay", "\"Draft it for me\" per person per day")}
                {num("draftsPerDayGlobal", "Drafts per day, whole site")}
                {num("maxUploadBytes", "Largest upload (bytes)")}
                {num("maxDraftChars", "Longest draft (characters)")}
                {num("maxReviewOutputTokens", "Longest review (output tokens)")}
              </Grid>
              <Typography variant="bodySmall" lightened>
                Worst-case daily review spend at these limits: about ${worst} (every review at the caps on {form.reviewModel}). Typical use is a small fraction of that.
              </Typography>
            </Stack>
          </Card>
          <Card>
            <Stack spacing={1.5}>
              <Typography variant="h4" bold>
                Helpfulness score
              </Typography>
              <Grid>
                {weight("curation", "Curation weight")}
                {weight("usage", "Usage weight")}
                {weight("freshness", "Freshness weight")}
                <TextField
                  size="small"
                  label="Freshness ladder (by year since update)"
                  value={form.freshnessLadder.join(", ")}
                  onChange={(e) =>
                    set(
                      "freshnessLadder",
                      e.target.value
                        .split(",")
                        .map((x) => Number(x.trim()))
                        .filter((x) => !Number.isNaN(x))
                    )
                  }
                />
                <TextField
                  size="small"
                  label="Evergreen types (decay at half speed)"
                  value={form.evergreenContentTypes.join(", ")}
                  onChange={(e) =>
                    set(
                      "evergreenContentTypes",
                      e.target.value
                        .split(",")
                        .map((x) => x.trim())
                        .filter(Boolean)
                    )
                  }
                />
                {num("startHereCap", "Start here cap")}
                {num("signalBlendCeiling", "Most that reader signals can count (0 to 1)")}
                {num("signalHalfLifeDays", "Reader signal half-life (days)")}
              </Grid>
              <Typography variant="bodySmall" lightened>
                The three weights must add to 1. Scores recompute monthly, after every refresh, and on demand from the overview.
              </Typography>
            </Stack>
          </Card>
          {act.error ? <Alert severity="error">{act.error}</Alert> : saved ? <Alert severity="success">Saved.</Alert> : null}
          <Stack direction="row" spacing={1} justifyContent="flex-end">
            <Button variant="outlined" onClick={() => setForm(q.data.defaults)}>
              Reset to defaults
            </Button>
            <Button variant="contained" disabled={act.busy} onClick={save}>
              Save settings
            </Button>
          </Stack>
        </>
      ) : null}
    </StaffPage>
  );
};

export async function getServerSideProps({ locale }) {
  return { props: { ...(await serverSideTranslations(locale, ["common"])) } };
}

export default Settings;

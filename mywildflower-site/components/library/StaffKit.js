// Small pieces the Library's staff pages share: loading a staff endpoint, running an action with its
// error, metric tiles, a run's status and log, and the series builder.
import { useCallback, useEffect, useState } from "react";
import { Stack, Box, Button, TextField, IconButton, Alert, Chip } from "@mui/material";
import { Card, Typography, Link } from "@ui";
import { RubricBar, verdictColor } from "@components/library/Markdown";
import { fullDate, libraryHref } from "@lib/library";
import { staffApi } from "@lib/libraryStaff";

/** GET a staff endpoint once the Library is reachable, again whenever `path` changes or on reload(). */
export function useStaffGet(ready, path, { poll } = {}) {
  const [data, setData] = useState(null);
  const [error, setError] = useState(null);
  const reload = useCallback(
    () =>
      path
        ? staffApi
            .get(path)
            .then((d) => {
              setData(d);
              setError(null);
              return d;
            })
            .catch((e) => setError(e.message))
        : Promise.resolve(null),
    [path]
  );
  useEffect(() => {
    if (ready) reload();
  }, [ready, reload]);
  const polling = poll ? poll(data) : false;
  useEffect(() => {
    if (!ready || !polling) return undefined;
    const t = setInterval(reload, 4000);
    return () => clearInterval(t);
  }, [ready, polling, reload]);
  return { data, error, reload, setData };
}

/** Run staff actions one at a time, keeping the last error and whether one is running. */
export function useAction() {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const run = async (fn) => {
    setBusy(true);
    setError(null);
    try {
      return await fn();
    } catch (e) {
      setError(e.message);
      return undefined;
    } finally {
      setBusy(false);
    }
  };
  return { busy, error, setError, run };
}

export function Metrics({ items }) {
  return (
    <Box sx={{ display: "grid", gap: 1.5, gridTemplateColumns: "repeat(auto-fill, minmax(160px, 1fr))" }}>
      {items.map(([label, value]) => (
        <Card key={label} variant="lightened" size="small">
          <Typography variant="h4" bold>
            {value}
          </Typography>
          <Typography variant="bodySmall" lightened>
            {label}
          </Typography>
        </Card>
      ))}
    </Box>
  );
}

/** The latest index or import run, its log while open or running, and the earlier runs to open. */
export function RunInfo({ run, runs = [], open, onOpen }) {
  if (!run) return null;
  const stats = Object.entries(run.stats || {})
    .map(([k, v]) => `${k} ${k === "bytesUploaded" ? `${(Number(v) / 1024 / 1024).toFixed(0)} MB` : String(v)}`)
    .join(", ");
  return (
    <Stack spacing={1}>
      <Typography variant="bodySmall" lightened>
        Last run: {run.status} · started {fullDate(run.startedAt)} by {run.triggeredBy || "?"}
        {run.finishedAt ? ` · finished ${new Date(run.finishedAt).toLocaleTimeString()}` : ""}
        {stats ? ` · ${stats}` : ""}
      </Typography>
      {run.error ? <Alert severity="error">Run failed: {run.error}</Alert> : null}
      {(open || run.status === "running") && run.log ? (
        <Box component="pre" sx={{ m: 0, p: 1.5, maxHeight: 280, overflow: "auto", bgcolor: "neutral.lightest", borderRadius: 1, fontSize: 12, whiteSpace: "pre-wrap" }}>
          {run.log}
        </Box>
      ) : null}
      {runs.length ? (
        <Stack direction="row" spacing={1} flexWrap="wrap" useFlexGap>
          {runs.map((r) => (
            <Button key={r.id} size="small" variant="text" onClick={() => onOpen(r.id)}>
              {r.status} · {fullDate(r.startedAt)}
            </Button>
          ))}
        </Stack>
      ) : null}
    </Stack>
  );
}

/** Pick Library items by searching, in order: series parts and a material type's linked resources. */
const staffSearch = (q) => staffApi.get(`/item-search?q=${encodeURIComponent(q)}`).then((r) => r.results);

export function ItemListBuilder({ title, ids, setIds, max = 100, search = staffSearch }) {
  const [q, setQ] = useState("");
  const [results, setResults] = useState([]);
  useEffect(() => {
    if (q.trim().length < 2) {
      setResults([]);
      return undefined;
    }
    const t = setTimeout(() => {
      search(q.trim())
        .then((r) => setResults(r.slice(0, 8)))
        .catch(() => setResults([]));
    }, 250);
    return () => clearTimeout(t);
  }, [q]);
  const move = (i, d) => {
    const j = i + d;
    if (j < 0 || j >= ids.length) return;
    const next = [...ids];
    [next[i], next[j]] = [next[j], next[i]];
    setIds(next);
  };
  return (
    <Stack spacing={1}>
      <Typography variant="bodySmall" bold>
        {title}
      </Typography>
      {ids.length ? (
        <Stack component="ol" spacing={0.5} sx={{ m: 0, pl: 2.5 }}>
          {ids.map((it, i) => (
            <li key={it.id}>
              <Stack direction="row" alignItems="center" spacing={0.5}>
                <Typography variant="bodySmall" sx={{ flex: 1 }}>
                  {it.title}
                </Typography>
                <IconButton size="small" aria-label="Move up" onClick={() => move(i, -1)} disabled={i === 0}>
                  ↑
                </IconButton>
                <IconButton size="small" aria-label="Move down" onClick={() => move(i, 1)} disabled={i === ids.length - 1}>
                  ↓
                </IconButton>
                <Button size="small" color="error" onClick={() => setIds(ids.filter((x) => x.id !== it.id))}>
                  Remove
                </Button>
              </Stack>
            </li>
          ))}
        </Stack>
      ) : (
        <Typography variant="bodySmall" lightened>
          Nothing yet. Search for items to add.
        </Typography>
      )}
      <TextField size="small" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search items to add" disabled={ids.length >= max} />
      {results
        .filter((r) => !ids.some((x) => x.id === r.id))
        .map((r) => (
          <Button
            key={r.id}
            size="small"
            variant="text"
            sx={{ justifyContent: "flex-start", textTransform: "none" }}
            onClick={() => {
              setIds([...ids, { id: r.id, title: r.title }]);
              setQ("");
              setResults([]);
            }}
          >
            + {r.title}
          </Button>
        ))}
    </Stack>
  );
}


const Section = ({ title, items, render = (x) => x }) =>
  items?.length ? (
    <Stack spacing={0.75}>
      <Typography variant="bodyRegular" bold>
        {title}
      </Typography>
      <Stack component="ul" spacing={0.5} sx={{ m: 0, pl: 2.5 }}>
        {items.map((x, i) => (
          <li key={i}>
            <Typography variant="bodySmall">{render(x)}</Typography>
          </li>
        ))}
      </Stack>
    </Stack>
  ) : null;

/** A draft review as the reviewer returned it (staff views: the draft log and the prompt tester). */
export function ReviewView({ r }) {
  return (
    <Stack spacing={2}>
      <Chip label={r.verdict} color={verdictColor(r.verdict)} sx={{ alignSelf: "flex-start" }} />
      <Typography variant="bodyRegular">
        <strong>If you fix one thing:</strong> {r.one_thing}
      </Typography>
      <Typography variant="bodyRegular">{r.summary}</Typography>
      <Stack spacing={0.75}>
        <Typography variant="bodyRegular" bold>
          Objectives
        </Typography>
        {r.rubric.map((c) => (
          <Stack key={c.criterion} spacing={0.25}>
            <Stack direction="row" spacing={1} alignItems="center">
              <Typography variant="bodySmall" bold>
                {c.criterion}
              </Typography>
              <RubricBar score={c.score} />
              <Typography variant="bodySmall" lightened>
                {c.score}/5
              </Typography>
            </Stack>
            <Typography variant="bodySmall" lightened>
              {c.note}
            </Typography>
          </Stack>
        ))}
      </Stack>
      <Section title="What is working" items={r.strengths} />
      <Section title="Priority changes" items={r.priority_changes} render={(p) => `${p.what}. ${p.why} How: ${p.how}`} />
      <Section title="Line notes" items={r.line_notes} render={(n) => `“${n.quote}”: ${n.note}`} />
      <Section title="Example rewrites" items={r.example_rewrites} render={(e) => `“${e.original}” → ${e.rewrite} (${e.why})`} />
      <Section title="Questions for the writer" items={r.questions_for_writer} />
      <Section title="Verify with people" items={r.verify_with_humans} />
      <Section
        title="Resources to use"
        items={r.recommended_resources}
        render={(x) => (
          <>
            <Link href={libraryHref(x.url)}>{x.title}</Link>: {x.why}
          </>
        )}
      />
      <Section title="Nits" items={r.nits} />
    </Stack>
  );
}

/** On an item page, for staff only: when it was last reviewed, a button to mark it reviewed, and where to edit it. */
export function StaffItemBar({ item, onChanged }) {
  const act = useAction();
  const [reviewed, setReviewed] = useState(null);
  const at = reviewed?.reviewedAt ?? item.reviewedAt;
  const by = reviewed?.reviewedBy ?? item.reviewedBy;
  return (
    <Alert
      severity="info"
      icon={false}
      action={
        <Stack direction="row" spacing={1}>
          <Button
            size="small"
            disabled={act.busy}
            onClick={() =>
              act.run(async () => {
                const r = await staffApi.post(`/review/${item.id}/reviewed`);
                setReviewed({ reviewedAt: r?.reviewedAt || new Date().toISOString(), reviewedBy: r?.reviewedBy || "you" });
                onChanged?.();
              })
            }
          >
            Mark reviewed today
          </Button>
          <Button size="small" href={item.native ? `/library/admin/resources/${item.id}` : `/library/admin/curation?q=${encodeURIComponent(item.title)}`}>
            {item.native ? "Edit" : "Curate"}
          </Button>
        </Stack>
      }
    >
      <Typography variant="bodySmall">
        Staff: {at ? `last reviewed ${fullDate(at)}${by ? ` by ${by}` : ""}` : "not reviewed yet"}.{act.error ? ` ${act.error}` : ""}
      </Typography>
    </Alert>
  );
}

/** Whatever placements remain keep a primary, so an item is never placed with none. */
export function withoutSubjob(placements, key) {
  const kept = placements.filter((p) => p.key !== key).map((p) => ({ subjobKey: p.key, isPrimary: p.isPrimary }));
  if (kept.length && !kept.some((p) => p.isPrimary)) kept[0].isPrimary = true;
  return kept;
}

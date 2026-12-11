// One reviewed draft: the verdict, the one thing to fix, objectives (with movement since the last
// version), the draft with line notes numbered in place, and tabs for changes, notes, rewrites and
// questions. Polls while the review is still running.
import { useEffect, useMemo, useState } from "react";
import { useRouter } from "next/router";
import { Stack, Alert, Skeleton, Box, Button, Chip, Tabs, Tab } from "@mui/material";
import { serverSideTranslations } from "next-i18next/serverSideTranslations";
import { Card, Typography, Link } from "@ui";
import LibraryPage, { useLibraryAccess } from "@components/library/LibraryPage";
import { RubricBar, verdictColor } from "@components/library/Markdown";
import { libraryApi, fullDate, libraryHref } from "@lib/library";

/** Find each line note's quote in the draft and number it in place. */
function annotate(draft, notes) {
  const marks = [];
  const lower = draft.toLowerCase();
  notes.forEach((ln, i) => {
    const q = ln.quote.replace(/^["“”']+|["“”']+$/g, "").trim();
    if (q.length < 6) return;
    let idx = lower.indexOf(q.toLowerCase());
    if (idx < 0 && q.length > 40) idx = lower.indexOf(q.slice(0, 40).toLowerCase());
    if (idx >= 0 && !marks.some((m) => idx < m.end && idx + q.length > m.start))
      marks.push({ start: idx, end: idx + Math.min(q.length, draft.length - idx), n: i + 1 });
  });
  marks.sort((a, b) => a.start - b.start);
  const out = [];
  let pos = 0;
  for (const m of marks) {
    if (m.start > pos) out.push(draft.slice(pos, m.start));
    out.push(
      <Box component="mark" key={m.n} id={`mark-${m.n}`} sx={{ bgcolor: "warning.light", borderRadius: "2px", px: "2px" }}>
        {draft.slice(m.start, m.end)}
        <sup>{m.n}</sup>
      </Box>
    );
    pos = m.end;
  }
  if (pos < draft.length) out.push(draft.slice(pos));
  return out;
}

const List = ({ items, ordered }) => (
  <Stack component={ordered ? "ol" : "ul"} spacing={0.75} sx={{ m: 0, pl: 2.5 }}>
    {items.map((x, i) => (
      <li key={i}>
        <Typography variant="bodySmall">{x}</Typography>
      </li>
    ))}
  </Stack>
);

const H = ({ children }) => (
  <Typography variant="bodyRegular" bold sx={{ mt: 1 }}>
    {children}
  </Typography>
);

const Draft = () => {
  const { ready } = useLibraryAccess();
  const { id } = useRouter().query;
  const [s, setS] = useState(null);
  const [error, setError] = useState(null);
  const [tab, setTab] = useState("overview");

  useEffect(() => {
    if (!ready || !id) return;
    let live = true;
    let timer;
    const tick = () =>
      libraryApi
        .draft(id)
        .then((d) => {
          if (!live) return;
          setS(d);
          if (d.status === "queued" || d.status === "running") timer = setTimeout(tick, 2500);
        })
        .catch((e) => live && setError(e.status === 404 ? "This draft was not found." : e.message));
    tick();
    return () => {
      live = false;
      clearTimeout(timer);
    };
  }, [ready, id]);

  const r = s?.review;
  const annotated = useMemo(() => (r ? annotate(s.draftText, r.line_notes || []) : [s?.draftText || ""]), [s?.draftText, r]);
  const parentScores = new Map((s?.parentReview?.rubric || []).map((c) => [c.criterion, c.score]));

  return (
    <LibraryPage
      tab="materials"
      search={false}
      crumbs={[{ label: "Get feedback on a draft", href: "/library/materials" }, ...(s ? [{ label: s.title || "Untitled draft" }] : [])]}
    >
      {error ? <Alert severity="error">{error}</Alert> : null}
      {!s && !error ? <Skeleton variant="rounded" height={320} /> : null}
      {s ? (
        <>
          <Stack direction={{ xs: "column", md: "row" }} justifyContent="space-between" spacing={2} alignItems={{ md: "flex-start" }}>
            <Stack spacing={0.5}>
              <Typography variant="bodySmall" lightened>
                {s.typeName} · version {s.versionNumber}
              </Typography>
              <Typography variant="h3" bold>
                {s.title || "Untitled draft"}
              </Typography>
              <Typography variant="bodySmall" lightened>
                Submitted {fullDate(s.createdAt)}
                {s.filename ? ` from ${s.filename}` : ""} · {(s.charCount || 0).toLocaleString()} characters
                {s.parentReview ? ` · revised from a draft reviewed ${fullDate(s.parentReview.createdAt)}` : ""}
              </Typography>
            </Stack>
            {s.status === "done" ? (
              <Stack direction="row" spacing={1} sx={{ flexShrink: 0 }}>
                <Button variant="outlined" href={`/library-api/submissions/${s.id}/download`}>
                  Download
                </Button>
                <Button
                  variant="contained"
                  href={`/library/materials/${s.typeKey}?resubmit=${s.id}&text=${encodeURIComponent(s.draftText.slice(0, 6000))}`}
                >
                  Revise and resubmit
                </Button>
              </Stack>
            ) : null}
          </Stack>

          {s.status === "queued" || s.status === "running" ? (
            <Alert severity="info">
              Reading your draft. The reviewer is working through it against the guide for this type. This usually takes
              under a minute.
            </Alert>
          ) : s.status === "failed" ? (
            <Alert severity="error">
              The review did not complete: {s.error || "unknown error"}. You can{" "}
              <Link href={`/library/materials/${s.typeKey}`}>submit it again</Link>.
            </Alert>
          ) : null}

          {r ? (
            <>
              <Card>
                <Box sx={{ display: "grid", gap: 3, gridTemplateColumns: { xs: "1fr", md: "minmax(0, 1fr) minmax(0, 1fr)" } }}>
                  <Stack spacing={1.5}>
                    <Chip label={r.verdict} color={verdictColor(r.verdict)} sx={{ alignSelf: "flex-start", fontWeight: 600 }} />
                    <Typography variant="bodyRegular">
                      <strong>If you fix one thing:</strong> {r.one_thing}
                    </Typography>
                  </Stack>
                  <Stack spacing={0.75}>
                    {r.rubric.map((c) => {
                      const prev = parentScores.get(c.criterion);
                      const d = prev !== undefined ? c.score - prev : null;
                      return (
                        <Stack key={c.criterion} direction="row" spacing={1.5} alignItems="center" justifyContent="space-between">
                          <Typography variant="bodySmall">{c.criterion}</Typography>
                          <Stack direction="row" spacing={1} alignItems="center" sx={{ flexShrink: 0 }}>
                            <RubricBar score={c.score} />
                            <Typography variant="bodySmall" lightened>
                              {c.score}/5
                              {d ? ` ${d > 0 ? "▲" : "▼"}${Math.abs(d)}` : ""}
                            </Typography>
                          </Stack>
                        </Stack>
                      );
                    })}
                  </Stack>
                </Box>
              </Card>
              <Box sx={{ display: "grid", gap: 3, gridTemplateColumns: { xs: "1fr", lg: "minmax(0, 1fr) minmax(0, 1fr)" }, alignItems: "start" }}>
                <Card>
                  <Typography variant="bodySmall" lightened sx={{ mb: 1.5, display: "block" }}>
                    Your draft · notes are numbered in place
                  </Typography>
                  <Typography variant="bodyRegular" component="div" sx={{ whiteSpace: "pre-wrap", lineHeight: 1.7 }}>
                    {annotated}
                  </Typography>
                </Card>
                <Card sx={{ position: { lg: "sticky" }, top: { lg: 16 } }}>
                  <Tabs
                    value={tab}
                    onChange={(_e, v) => setTab(v)}
                    variant="scrollable"
                    scrollButtons="auto"
                    sx={{ minHeight: 36, mb: 2, "& .MuiTab-root": { minHeight: 36, textTransform: "none" } }}
                  >
                    <Tab value="overview" label="Overview" />
                    <Tab value="changes" label={`Changes (${r.priority_changes.length})`} />
                    <Tab value="notes" label={`Line notes (${r.line_notes.length})`} />
                    <Tab value="rewrites" label={`Rewrites (${r.example_rewrites.length})`} />
                    <Tab value="questions" label={`Questions (${r.questions_for_writer.length})`} />
                  </Tabs>
                  {tab === "overview" ? (
                    <Stack spacing={1.5}>
                      <Typography variant="bodyRegular">{r.summary}</Typography>
                      <H>What is working</H>
                      <List items={r.strengths} />
                      <H>How it meets the objectives</H>
                      {r.rubric.map((c) => (
                        <Stack key={c.criterion} spacing={0.25}>
                          <Stack direction="row" spacing={1} alignItems="center">
                            <Typography variant="bodySmall" bold>
                              {c.criterion}
                            </Typography>
                            <RubricBar score={c.score} />
                          </Stack>
                          <Typography variant="bodySmall" lightened>
                            {c.note}
                          </Typography>
                        </Stack>
                      ))}
                      {r.verify_with_humans.length ? (
                        <Alert severity="warning">
                          <Typography variant="bodySmall" bold>
                            Verify with your Operations Guide, attorney or accountant
                          </Typography>
                          <List items={r.verify_with_humans} />
                        </Alert>
                      ) : null}
                      {r.recommended_resources.length ? (
                        <>
                          <H>Resources to use</H>
                          <Stack component="ul" spacing={0.75} sx={{ m: 0, pl: 2.5 }}>
                            {r.recommended_resources.map((x, i) => (
                              <li key={i}>
                                <Typography variant="bodySmall">
                                  <Link href={libraryHref(x.url)}>{x.title}</Link>: {x.why}
                                </Typography>
                              </li>
                            ))}
                          </Stack>
                        </>
                      ) : null}
                      {r.nits.length ? (
                        <>
                          <H>Nits</H>
                          <List items={r.nits} />
                        </>
                      ) : null}
                    </Stack>
                  ) : null}
                  {tab === "changes" ? (
                    <Stack component="ol" spacing={1.5} sx={{ m: 0, pl: 2.5 }}>
                      {r.priority_changes.map((p, i) => (
                        <li key={i}>
                          <Typography variant="bodySmall" bold>
                            {p.what}
                          </Typography>
                          <Typography variant="bodySmall" lightened sx={{ display: "block" }}>
                            {p.why}
                          </Typography>
                          <Typography variant="bodySmall" sx={{ display: "block" }}>
                            <em>How:</em> {p.how}
                          </Typography>
                        </li>
                      ))}
                    </Stack>
                  ) : null}
                  {tab === "notes" ? (
                    r.line_notes.length ? (
                      <Stack spacing={1.5}>
                        {r.line_notes.map((n, i) => (
                          <Stack key={i} direction="row" spacing={1.5} component="a" href={`#mark-${i + 1}`} sx={{ color: "inherit", textDecoration: "none" }}>
                            <Chip size="small" label={i + 1} />
                            <Stack>
                              <Typography variant="bodySmall" lightened sx={{ fontStyle: "italic" }}>
                                “{n.quote}”
                              </Typography>
                              <Typography variant="bodySmall">{n.note}</Typography>
                            </Stack>
                          </Stack>
                        ))}
                      </Stack>
                    ) : (
                      <Typography variant="bodySmall" lightened>
                        No line notes for this draft.
                      </Typography>
                    )
                  ) : null}
                  {tab === "rewrites" ? (
                    <Stack spacing={2}>
                      <Typography variant="bodySmall" lightened>
                        One option, not a replacement. Keep your own voice.
                      </Typography>
                      {r.example_rewrites.map((e, i) => (
                        <Stack key={i} spacing={0.5}>
                          <Typography variant="bodySmall" lightened sx={{ fontStyle: "italic" }}>
                            “{e.original}”
                          </Typography>
                          <Box sx={{ borderLeft: 3, borderColor: "primary.main", pl: 1.5 }}>
                            <Typography variant="bodySmall">{e.rewrite}</Typography>
                          </Box>
                          <Typography variant="bodySmall" lightened>
                            {e.why}
                          </Typography>
                        </Stack>
                      ))}
                    </Stack>
                  ) : null}
                  {tab === "questions" ? <List items={r.questions_for_writer} /> : null}
                  <Typography variant="bodySmall" lightened sx={{ display: "block", mt: 2 }}>
                    This feedback was generated by an AI reviewer using Wildflower's guidance for this kind of document. It
                    is a starting point, not a decision. Your Operations Guide is the person to talk to about anything
                    legal, financial or licensing-related.
                  </Typography>
                </Card>
              </Box>
            </>
          ) : (
            <Card variant="lightened">
              <Typography variant="bodySmall" lightened sx={{ display: "block", mb: 1 }}>
                Your draft as submitted
              </Typography>
              <Typography variant="bodySmall" component="pre" sx={{ whiteSpace: "pre-wrap", m: 0, fontFamily: "inherit" }}>
                {s.draftText}
              </Typography>
            </Card>
          )}
        </>
      ) : null}
    </LibraryPage>
  );
};

export async function getServerSideProps({ locale }) {
  return { props: { ...(await serverSideTranslations(locale, ["common"])) } };
}

export default Draft;

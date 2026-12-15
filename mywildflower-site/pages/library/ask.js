// Questions: a conversation whose answers come only from Wisdom content and cite the resources they drew
// on, with more resources on the topic and the people who know it (their Experts profiles) beside each.
// The asker can let staff review the exchange and offer it as a shared example; below are
// approved examples from others and the asker's own earlier questions.
import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/router";
import {
  Stack,
  Alert,
  Box,
  Button,
  TextField,
  FormControlLabel,
  Checkbox,
  Select,
  MenuItem,
  Accordion,
  AccordionSummary,
  AccordionDetails,
  Chip,
  Skeleton,
  Avatar,
} from "@mui/material";
import { serverSideTranslations } from "next-i18next/serverSideTranslations";
import { Card, Typography, Link, Icon } from "@ui";
import LibraryPage, { useLibraryAccess } from "@components/library/LibraryPage";
import KnowledgeCards from "@components/library/KnowledgeCards";
import { libraryApi, fullDate } from "@lib/library";

const newId = () =>
  typeof crypto !== "undefined" && crypto.randomUUID
    ? crypto.randomUUID()
    : "10000000-1000-4000-8000-100000000000".replace(/[018]/g, (c) =>
        (c ^ ((Math.random() * 16) >> (c / 4))).toString(16),
      );

function Cites({ citations, from }) {
  if (!citations?.length) return null;
  return (
    <Stack component="ol" spacing={0.25} sx={{ m: 0, mt: 1, pl: 3 }}>
      {citations.map((c) => (
        <li key={c.itemId}>
          <Link href={`/library/item/${c.itemId}`} onClick={() => libraryApi.click(c.itemId, { from })}>
            <Typography variant="bodySmall">{c.title}</Typography>
          </Link>
        </li>
      ))}
    </Stack>
  );
}

const KIND = { tl: "Teacher leader", staff: "Foundation staff", other: "Network" };

/** Below an answer: more documents on the topic, and people to talk to (their Experts profiles). */
function Related({ related, experts, cards }) {
  if (!related?.length && !experts?.length && !cards?.length) return null;
  return (
    <Stack spacing={1.5} sx={{ mt: 2 }}>
      {cards?.length ? <KnowledgeCards cards={cards} compact /> : null}
      {related?.length ? (
        <Stack spacing={0.5}>
          <Typography variant="bodySmall" bold>
            More in Wisdom
          </Typography>
          <Stack component="ul" spacing={0.25} sx={{ m: 0, pl: 3 }}>
            {related.map((r) => (
              <li key={r.itemId}>
                <Link
                  href={`/library/item/${r.itemId}`}
                  onClick={() => libraryApi.click(r.itemId, { from: "chat_related" })}
                >
                  <Typography variant="bodySmall">{r.title}</Typography>
                </Link>
              </li>
            ))}
          </Stack>
        </Stack>
      ) : null}
      {experts?.length ? (
        <Stack spacing={0.75}>
          <Typography variant="bodySmall" bold>
            People who know this
          </Typography>
          <Stack direction="row" spacing={1} flexWrap="wrap" useFlexGap>
            {experts.map((p) => (
              <Link key={p.key} href={`/library/experts?person=${encodeURIComponent(p.key)}`}>
                <Stack
                  direction="row"
                  spacing={1}
                  alignItems="center"
                  sx={{
                    px: 1.25,
                    py: 0.75,
                    borderRadius: 2,
                    border: 1,
                    borderColor: "divider",
                    bgcolor: "background.paper",
                  }}
                >
                  <Avatar src={p.image || undefined} sx={{ width: 28, height: 28, fontSize: 12 }}>
                    {p.name
                      .split(/\s+/)
                      .filter(Boolean)
                      .slice(0, 2)
                      .map((w) => w[0])
                      .join("")
                      .toUpperCase()}
                  </Avatar>
                  <Stack spacing={0}>
                    <Typography variant="bodySmall" bold>
                      {p.name}
                    </Typography>
                    <Typography variant="bodyMini" lightened>
                      {[KIND[p.kind], p.topics.map((t) => t.name).join(", ")].filter(Boolean).join(" · ")}
                    </Typography>
                  </Stack>
                </Stack>
              </Link>
            ))}
          </Stack>
        </Stack>
      ) : null}
    </Stack>
  );
}

function shareLabel(q) {
  if (!q.share?.requested) return null;
  if (q.share.status === "approved") return "Shared as an example";
  if (q.share.status === "rejected") return "Not shared";
  return "Offered to share · waiting on staff";
}

/** A past question that opens to show its answer, with "Use this question". */
function QuestionRow({ question, meta, chips = [], answer, citations, from, onReuse }) {
  return (
    <Accordion disableGutters variant="outlined" sx={{ "&:before": { display: "none" }, borderRadius: 1 }}>
      <AccordionSummary expandIcon={<Icon type="chevronDown" size="small" />}>
        <Stack spacing={0.5}>
          <Typography variant="bodyRegular">{question}</Typography>
          <Stack direction="row" spacing={1} alignItems="center" flexWrap="wrap" useFlexGap>
            <Typography variant="bodySmall" lightened>
              {meta}
            </Typography>
            {chips.filter(Boolean).map((c) => (
              <Chip key={c} size="small" variant="outlined" label={c} />
            ))}
          </Stack>
        </Stack>
      </AccordionSummary>
      <AccordionDetails>
        <Typography variant="bodyRegular" sx={{ whiteSpace: "pre-wrap" }}>
          {answer || "No answer was recorded for this question."}
        </Typography>
        <Cites citations={citations} from={from} />
        <Button size="small" sx={{ mt: 1 }} onClick={() => onReuse(question)}>
          Use this question
        </Button>
      </AccordionDetails>
    </Accordion>
  );
}

const Ask = () => {
  const { ready } = useLibraryAccess();
  const router = useRouter();
  const [msgs, setMsgs] = useState([]);
  const [q, setQ] = useState("");
  const [staffReview, setStaffReview] = useState(false);
  const [share, setShare] = useState(false);
  const [shareAttribution, setShareAttribution] = useState("anonymous");
  const [convo] = useState(newId);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState(null);
  const [examples, setExamples] = useState(null);
  const [mine, setMine] = useState(null);
  const endRef = useRef(null);
  const boxRef = useRef(null);

  useEffect(() => {
    if (typeof router.query.q === "string" && !q) setQ(router.query.q);
  }, [router.query.q]);

  const loadMine = () =>
    libraryApi
      .myQuestions()
      .then((d) => setMine(d.questions))
      .catch(() => setMine([]));
  useEffect(() => {
    if (!ready) return;
    libraryApi
      .sharedQuestions()
      .then((d) => setExamples(d.examples))
      .catch(() => setExamples([]));
    loadMine();
  }, [ready]);

  useEffect(() => {
    if (msgs.length) endRef.current?.scrollIntoView({ behavior: "smooth", block: "nearest" });
  }, [msgs.length, pending]);

  const send = async () => {
    const question = q.trim();
    if (!question || pending) return;
    const history = msgs.map((m) => ({ role: m.role, content: m.content }));
    setMsgs((m) => [...m, { role: "user", content: question }]);
    setQ("");
    setError(null);
    setPending(true);
    try {
      const r = await libraryApi.ask({
        conversationId: convo,
        question,
        history,
        staffReview,
        share,
        shareAttribution,
      });
      setMsgs((m) => [
        ...m,
        {
          role: "assistant",
          content: r.answer,
          citations: r.citations,
          covered: r.covered,
          related: r.related,
          experts: r.experts,
          cards: r.cards,
        },
      ]);
      loadMine();
    } catch (e) {
      setError({ status: e.status, message: e.message });
    } finally {
      setPending(false);
    }
  };

  const reuse = (question) => {
    setQ(question);
    boxRef.current?.scrollIntoView({ behavior: "smooth", block: "center" });
    boxRef.current?.focus();
  };

  return (
    <LibraryPage
      tab="ask"
      heading="Ask a question"
      intro="Ask in your own words. You get an answer drawn from Wisdom's documents with links to the ones it used, more documents on the topic, and the people in the network who know it best."
      search={false}
    >
      <Card>
        <Stack spacing={2}>
          {msgs.map((m, i) => (
            <Box
              key={i}
              sx={{
                alignSelf: m.role === "user" ? "flex-end" : "stretch",
                maxWidth: m.role === "user" ? "85%" : "100%",
                p: 2,
                borderRadius: 2,
                bgcolor: m.role === "user" ? "primary.main" : m.covered === false ? "warning.light" : "action.hover",
                color: m.role === "user" ? "primary.contrastText" : "text.primary",
              }}
            >
              <Typography variant="bodyRegular" sx={{ whiteSpace: "pre-wrap", color: "inherit" }}>
                {m.content}
              </Typography>
              <Cites citations={m.citations} from="chat" />
              <Related related={m.related} experts={m.experts} cards={m.cards} />
            </Box>
          ))}
          {pending ? <Skeleton variant="rounded" height={64} /> : null}
          {error ? (
            <Alert severity={error.status === 429 ? "info" : "error"}>
              {error.status === 429 ? error.message : `Could not answer: ${error.message}`}
            </Alert>
          ) : null}
          <div ref={endRef} />
          <form
            onSubmit={(e) => {
              e.preventDefault();
              send();
            }}
          >
            <Stack direction="row" spacing={1}>
              <TextField
                inputRef={boxRef}
                fullWidth
                size="small"
                multiline
                maxRows={6}
                value={q}
                onChange={(e) => setQ(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter" && !e.shiftKey) {
                    e.preventDefault();
                    send();
                  }
                }}
                placeholder="Ask a question"
                inputProps={{ "aria-label": "Your question" }}
              />
              <Button type="submit" variant="contained" disabled={pending || !q.trim()}>
                Ask
              </Button>
            </Stack>
          </form>
          <Stack spacing={0}>
            <FormControlLabel
              control={
                <Checkbox size="small" checked={staffReview} onChange={(e) => setStaffReview(e.target.checked)} />
              }
              label={
                <Typography variant="bodySmall">
                  Let Wildflower Foundation partners review this question and answer to improve the Library
                </Typography>
              }
            />
            <FormControlLabel
              control={<Checkbox size="small" checked={share} onChange={(e) => setShare(e.target.checked)} />}
              label={
                <Typography variant="bodySmall">
                  Share this question on this page as an example of what people are asking
                </Typography>
              }
            />
            {share ? (
              <Stack direction="row" spacing={1} alignItems="center" sx={{ pl: 4 }} flexWrap="wrap" useFlexGap>
                <Select
                  size="small"
                  value={shareAttribution}
                  onChange={(e) => setShareAttribution(e.target.value)}
                  inputProps={{ "aria-label": "How your shared question appears" }}
                >
                  <MenuItem value="anonymous">Share anonymously</MenuItem>
                  <MenuItem value="name">Share with my name</MenuItem>
                </Select>
                <Typography variant="bodySmall" lightened>
                  Staff approve shared questions before anyone else sees them.
                </Typography>
              </Stack>
            ) : null}
          </Stack>
          <Typography variant="bodySmall" lightened>
            Answers are written by an AI model from Library passages. Check anything legal or financial with your
            Operations Guide.
          </Typography>
        </Stack>
      </Card>

      {examples?.length ? (
        <Stack spacing={1.5}>
          <Stack spacing={0.5}>
            <Typography variant="bodyLarge" bold>
              What others are asking
            </Typography>
            <Typography variant="bodySmall" lightened>
              Questions teacher leaders offered as examples, approved by staff.
            </Typography>
          </Stack>
          {examples.map((ex) => (
            <QuestionRow
              key={ex.id}
              question={ex.question}
              meta={`${ex.askerName || "Anonymous"} · ${fullDate(ex.createdAt) || ""}`}
              answer={ex.answer}
              citations={ex.citations}
              from="ask_example"
              onReuse={reuse}
            />
          ))}
        </Stack>
      ) : null}

      <Stack spacing={1.5}>
        <Stack spacing={0.5}>
          <Typography variant="bodyLarge" bold>
            Your questions
          </Typography>
          <Typography variant="bodySmall" lightened>
            Everything you have asked here, newest first.
          </Typography>
        </Stack>
        {mine === null ? (
          <Skeleton variant="rounded" height={80} />
        ) : mine.length ? (
          mine.map((m) => (
            <QuestionRow
              key={m.id}
              question={m.question}
              meta={fullDate(m.createdAt) || ""}
              chips={[m.staffReviewRequested ? "Sent for staff review" : null, shareLabel(m)]}
              answer={m.answer}
              citations={m.citations}
              from="ask_mine"
              onReuse={reuse}
            />
          ))
        ) : (
          <Typography variant="bodyRegular" lightened>
            Questions you ask here will be listed so you can come back to the answers.
          </Typography>
        )}
      </Stack>
    </LibraryPage>
  );
};

export async function getServerSideProps({ locale }) {
  return { props: { ...(await serverSideTranslations(locale, ["common"])) } };
}

export default Ask;

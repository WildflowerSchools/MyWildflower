// A Library state card (licensing, quality rating, nonprofit formation), drawn from Field Guide's State policy data: the researched rules plus what
// Wildflower teacher leaders learned, with the paperwork checklist and Wildflower's templates. Nothing here is typed
// into the Library: change the data in Field Guide and the card changes.
import { createContext, useContext, useEffect, useMemo, useState } from "react";
import { Stack, Box, Collapse, Chip, Alert, MenuItem, Tooltip, Select as MuiSelect } from "@mui/material";
import { useLibraryAccess } from "@components/library/LibraryPage";
import { stateCardsApi, rememberState } from "@lib/stateCards";
import { Card, Typography, Link } from "@ui";

const linkKind = { template: "Template", example: "Example", state: "State", resource: "Resource" };
const outside = { target: "_blank", rel: "noopener noreferrer" };
// Words that differ between topics come with the card; these are the licensing card's.
const DEFAULT_WORDS = { agency: "Licensed by", steps: "How to get licensed", submit: "Send to licensor", asOf: "Rules as of" };

function Section({ title, children, defaultOpen = true, count }) {
  const [open, setOpen] = useState(defaultOpen);
  return (
    <Box sx={{ borderTop: "1px solid #eee", pt: 2 }}>
      <Box
        component="button"
        type="button"
        onClick={() => setOpen(!open)}
        aria-expanded={open}
        sx={{ all: "unset", cursor: "pointer", display: "flex", alignItems: "center", gap: 1, width: "100%" }}
      >
        <Typography variant="bodyLarge" bold>
          {title}
        </Typography>
        {count != null ? <Chip size="small" label={count} /> : null}
        <Box sx={{ ml: "auto", color: "text.secondary", fontSize: 13 }}>{open ? "Hide" : "Show"}</Box>
      </Box>
      <Collapse in={open}>
        <Box sx={{ pt: 1.5 }}>{children}</Box>
      </Collapse>
    </Box>
  );
}

// Glossary words (ratio, group size, ...) are linked wherever they appear: hover for the definition, click to jump to it.
const GlossaryContext = createContext(null);
const slug = (t) => `glossary-${t.toLowerCase().replace(/[^a-z0-9]+/g, "-")}`;
const escapeRe = (t) => t.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

function Glossed({ text }) {
  const g = useContext(GlossaryContext);
  if (!g || !text) return text ?? null;
  const parts = String(text).split(g.re);
  const seen = new Set();
  return parts.map((part, i) => {
    const def = i % 2 === 1 ? g.defs.get(part.toLowerCase()) : null;
    if (!def || seen.has(def.term)) return part;
    seen.add(def.term);
    return (
      <Tooltip key={i} title={`${def.term}: ${def.definition}`} arrow>
        <a href={`#${slug(def.term)}`} style={{ color: "inherit", textDecoration: "underline dotted", textUnderlineOffset: 3 }}>
          {part}
        </a>
      </Tooltip>
    );
  });
}

function useGlossary(glossary) {
  return useMemo(() => {
    if (!glossary?.length) return null;
    const defs = new Map();
    const words = [];
    for (const g of glossary) {
      for (const w of [g.term, g.term.endsWith("s") ? null : `${g.term}s`].filter(Boolean)) {
        defs.set(w.toLowerCase(), g);
        words.push(w);
      }
    }
    words.sort((a, b) => b.length - a.length);
    return { defs, re: new RegExp(`\\b(${words.map(escapeRe).join("|")})\\b`, "i") };
  }, [glossary]);
}

const Para = ({ children }) => (
  <Typography variant="bodyRegular" style={{ whiteSpace: "pre-line", lineHeight: 1.55 }}>
    {typeof children === "string" ? <Glossed text={children} /> : children}
  </Typography>
);

function Notes({ title, items, credit }) {
  if (!items?.length) return null;
  return (
    <Box sx={{ bgcolor: "#F2FAF9", borderRadius: 1, p: 2 }}>
      <Typography variant="bodyRegular" bold>
        {title}
      </Typography>
      <Box component="ul" sx={{ m: 0, mt: 1, pl: 2.5 }}>
        {items.map((t) => (
          <li key={t}>
            <Typography variant="bodyRegular">
              <Glossed text={t} />
            </Typography>
          </li>
        ))}
      </Box>
      {credit ? (
        <Typography variant="bodySmall" lightened>
          {credit}
        </Typography>
      ) : null}
    </Box>
  );
}

function Fact({ f }) {
  const [exact, setExact] = useState(false);
  const showExact = f.rule && f.value !== f.rule;
  return (
    <Box>
      <Typography variant="bodySmall" bold>
        {f.label}
      </Typography>
      {f.value ? <Para>{f.value}</Para> : null}
      {f.note && f.note !== f.value ? (
        <Box sx={{ mt: 0.75, pl: 1.5, borderLeft: "3px solid #9FD6CF" }}>
          <Typography variant="bodySmall">
            <b>From Wildflower schools:</b> <Glossed text={f.note} />
          </Typography>
        </Box>
      ) : null}
      {f.ruleMissing ? (
        <Typography variant="bodySmall" lightened>
          The state doesn't publish this; this is what Wildflower schools found.
        </Typography>
      ) : null}
      {showExact || f.cites?.length ? (
        <Box sx={{ mt: 0.5 }}>
          <Box component="button" type="button" onClick={() => setExact(!exact)} sx={{ all: "unset", cursor: "pointer", fontSize: 12, color: "text.secondary" }}>
            {exact ? "Hide the exact rule" : "The exact rule"}
          </Box>
          <Collapse in={exact}>
            <Typography variant="bodySmall" lightened style={{ whiteSpace: "pre-line" }}>
              {showExact ? f.rule : null}
              {f.cites?.length ? `${showExact ? "\n" : ""}Source: ${f.cites.join("; ")}` : null}
            </Typography>
          </Collapse>
        </Box>
      ) : null}
    </Box>
  );
}

function Facts({ facts, openGroup = "Children and staff" }) {
  const groups = [];
  for (const f of facts) {
    let g = groups.find((x) => x.name === f.group);
    if (!g) groups.push((g = { name: f.group, items: [] }));
    g.items.push(f);
  }
  return (
    <Stack spacing={2}>
      {groups.map((g) => (
        <Section key={g.name} title={g.name} defaultOpen={g.name === openGroup}>
          <Stack spacing={1.5}>
            {g.items.map((f) => (
              <Fact key={f.label} f={f} />
            ))}
          </Stack>
        </Section>
      ))}
    </Stack>
  );
}

function Task({ t, submitLabel }) {
  const meta = [t.submit ? `${submitLabel}: ${t.submit}` : null, t.time ? `Takes: ${t.time}` : null, t.when ? `When: ${t.when}` : null].filter(Boolean);
  return (
    <Box sx={{ p: 1.5, border: "1px solid #eee", borderRadius: 1 }}>
      <Typography variant="bodyRegular" bold>
        {t.task}
      </Typography>
      {meta.length ? (
        <Typography variant="bodySmall" lightened>
          {meta.join(" · ")}
        </Typography>
      ) : null}
      {t.notes ? (
        <Box sx={{ mt: 0.5 }}>
          <Para>{t.notes}</Para>
        </Box>
      ) : null}
      {t.changed ? (
        <Alert severity="info" sx={{ mt: 1, py: 0 }}>
          Changed since the old guide: {t.changed}
        </Alert>
      ) : null}
      {t.links.length ? (
        <Stack direction="row" flexWrap="wrap" gap={1} sx={{ mt: 1 }}>
          {t.links.map((l) => (
            <Chip
              key={l.url}
              component="a"
              href={l.url}
              clickable
              {...outside}
              variant={l.kind === "template" ? "filled" : "outlined"}
              color={l.kind === "template" ? "primary" : "default"}
              label={`${linkKind[l.kind] || "Link"}: ${l.title}`}
            />
          ))}
        </Stack>
      ) : null}
    </Box>
  );
}

export default function StateCard({ card }) {
  const glossary = useGlossary(card.glossary);
  if (!card.found) {
    return (
      <Card>
        <Typography variant="bodyRegular">
          Field Guide has no {card.title.toLowerCase()} research for {card.stateName} yet.
        </Typography>
      </Card>
    );
  }
  const words = { ...DEFAULT_WORDS, ...(card.words || {}) };
  const tasks = card.checklist.reduce((n, p) => n + p.tasks.length, 0);
  return (
    <GlossaryContext.Provider value={glossary}>
    <Card>
      <Stack spacing={2.5}>
        <Stack spacing={1}>
          <Typography variant="bodySmall" lightened>
            {card.title} · {card.stateName}
            {card.retrieved ? ` · Rules checked ${card.retrieved}` : ""}
          </Typography>
          {card.summary ? <Para>{card.summary}</Para> : null}
          {card.agency?.name ? (
            <Typography variant="bodySmall">
              {words.agency}{" "}
              {card.agency.website ? (
                <a href={card.agency.website} {...outside}>
                  {card.agency.name}
                </a>
              ) : (
                card.agency.name
              )}
            </Typography>
          ) : null}
          {card.stale ? (
            <Alert severity="warning">Field Guide could not be reached, so this is the last copy we read from it.</Alert>
          ) : null}
        </Stack>

        <Notes title="Before you start (in every state)" items={card.everyStateTips} />
        <Notes
          title={`From ${card.stateName} teacher leaders`}
          items={card.tips}
          credit={card.credit ? `From the guides by ${card.credit}` : null}
        />

        {card.steps.length ? (
          <Section title={words.steps} count={card.steps.length}>
            <Box component="ol" sx={{ m: 0, pl: 2.5 }}>
              {card.steps.map((s) => (
                <li key={s}>
                  <Typography variant="bodyRegular">
                    <Glossed text={s} />
                  </Typography>
                </li>
              ))}
            </Box>
          </Section>
        ) : null}

        {card.checklist.length ? (
          <Section title="Paperwork checklist" count={tasks} defaultOpen={false}>
            <Stack spacing={2.5}>
              {card.checklist.map((p) => (
                <Stack key={p.phase} spacing={1}>
                  <Typography variant="bodySmall" bold lightened>
                    {p.phase.toUpperCase()}
                  </Typography>
                  {p.tasks.map((t) => (
                    <Task key={t.task} t={t} submitLabel={words.submit} />
                  ))}
                </Stack>
              ))}
            </Stack>
          </Section>
        ) : null}

        <Facts facts={card.facts} openGroup={words.openGroup} />

        {card.changes.length ? (
          <Section title="What changed since the old guide" count={card.changes.length} defaultOpen={false}>
            <Box component="ul" sx={{ m: 0, pl: 2.5 }}>
              {card.changes.map((c) => (
                <li key={c}>
                  <Typography variant="bodySmall">{c}</Typography>
                </li>
              ))}
            </Box>
          </Section>
        ) : null}

        {card.glossary?.length ? (
          <Section title="Words to know" count={card.glossary.length} defaultOpen={false}>
            <Stack spacing={1}>
              {card.glossary.map((g) => (
                <Box key={g.term} id={slug(g.term)} sx={{ scrollMarginTop: 80 }}>
                  <Typography variant="bodySmall">
                    <b>{g.term}:</b> {g.definition}
                  </Typography>
                </Box>
              ))}
            </Stack>
          </Section>
        ) : null}

        <Section title="Contacts and sources" defaultOpen={false}>
          <Stack spacing={1}>
            {card.contacts.map((c) => (
              <Typography key={c} variant="bodySmall">
                {c}
              </Typography>
            ))}
            {card.regulations?.text ? (
              <Typography variant="bodySmall">
                Rules:{" "}
                {card.regulations.link ? (
                  <a href={card.regulations.link} {...outside}>
                    {card.regulations.text}
                  </a>
                ) : (
                  card.regulations.text
                )}
              </Typography>
            ) : null}
            {card.sources.map((s) => (
              <Typography key={s.url} variant="bodySmall">
                <a href={s.url} {...outside}>
                  {s.title}
                </a>
              </Typography>
            ))}
            <Typography variant="bodySmall" lightened>
              {[
                card.research?.status ? `Research: ${card.research.status}` : null,
                card.research?.confidence ? `confidence ${card.research.confidence}` : null,
                card.retrieved ? `checked ${card.retrieved}` : null,
              ]
                .filter(Boolean)
                .join(", ")}
              {card.research?.verification ? `. ${card.research.verification}` : ""}
              {card.asOf ? `. ${words.asOf}: ${card.asOf}` : ""}
            </Typography>
          </Stack>
        </Section>
      </Stack>
    </Card>
    </GlossaryContext.Provider>
  );
}

export function StatePicker({ value, states, onChange }) {
  return (
    <MuiSelect size="small" value={value} onChange={(e) => onChange(e.target.value)} aria-label="State" sx={{ minWidth: 200, bgcolor: "white" }}>
      {states.map((s) => (
        <MenuItem key={s.code} value={s.code}>
          {s.name}
        </MenuItem>
      ))}
    </MuiSelect>
  );
}

export function useStateCard(topic, state) {
  const { ready } = useLibraryAccess();
  const [meta, setMeta] = useState(null);
  const [card, setCard] = useState(null);
  const [error, setError] = useState(null);
  useEffect(() => {
    if (ready) stateCardsApi.meta().then(setMeta).catch(() => setMeta({ states: [], topics: [] }));
  }, [ready]);
  useEffect(() => {
    if (!ready || !topic || !state) return;
    setCard(null);
    setError(null);
    rememberState(state);
    stateCardsApi.card(topic, state).then(setCard).catch((e) => setError(e.message));
  }, [ready, topic, state]);
  return { meta, card, error };
}


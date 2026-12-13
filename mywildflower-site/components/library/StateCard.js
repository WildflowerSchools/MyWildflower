// A Library state card (licensing first), drawn from Field Guide's State policy data: the researched rules plus what
// Wildflower teacher leaders learned, with the paperwork checklist and Wildflower's templates. Nothing here is typed
// into the Library: change the data in Field Guide and the card changes.
import { useEffect, useState } from "react";
import { Stack, Box, Collapse, Chip, Alert, MenuItem, Select as MuiSelect } from "@mui/material";
import { useLibraryAccess } from "@components/library/LibraryPage";
import { stateCardsApi, rememberState } from "@lib/stateCards";
import { Card, Typography, Link } from "@ui";

const linkKind = { template: "Template", example: "Example", state: "State", resource: "Resource" };
const outside = { target: "_blank", rel: "noopener noreferrer" };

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

const Para = ({ children }) => (
  <Typography variant="bodyRegular" style={{ whiteSpace: "pre-line", lineHeight: 1.55 }}>
    {children}
  </Typography>
);

function Facts({ facts }) {
  const groups = [];
  for (const f of facts) {
    let g = groups.find((x) => x.name === f.group);
    if (!g) groups.push((g = { name: f.group, items: [] }));
    g.items.push(f);
  }
  return (
    <Stack spacing={2}>
      {groups.map((g) => (
        <Section key={g.name} title={g.name} defaultOpen={g.name === "Children and staff"}>
          <Stack spacing={1.5}>
            {g.items.map((f) => (
              <Box key={f.label}>
                <Typography variant="bodySmall" bold>
                  {f.label}
                </Typography>
                <Para>{f.value}</Para>
              </Box>
            ))}
          </Stack>
        </Section>
      ))}
    </Stack>
  );
}

function Task({ t }) {
  const meta = [t.submit ? `Send to licensor: ${t.submit}` : null, t.time ? `Takes: ${t.time}` : null, t.when ? `When: ${t.when}` : null].filter(Boolean);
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
  if (!card.found) {
    return (
      <Card>
        <Typography variant="bodyRegular">
          Field Guide has no {card.title.toLowerCase()} research for {card.stateName} yet.
        </Typography>
      </Card>
    );
  }
  const tasks = card.checklist.reduce((n, p) => n + p.tasks.length, 0);
  return (
    <Card>
      <Stack spacing={2.5}>
        <Stack spacing={1}>
          <Typography variant="bodySmall" lightened>
            {card.title} · {card.stateName}
            {card.asOf ? ` · Rules as of ${card.asOf}` : ""}
          </Typography>
          {card.summary ? <Para>{card.summary}</Para> : null}
          {card.agency?.name ? (
            <Typography variant="bodySmall">
              Licensed by{" "}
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

        {card.tips.length ? (
          <Box sx={{ bgcolor: "#F2FAF9", borderRadius: 1, p: 2 }}>
            <Typography variant="bodyRegular" bold>
              From Wildflower teacher leaders
            </Typography>
            <Box component="ul" sx={{ m: 0, mt: 1, pl: 2.5 }}>
              {card.tips.map((t) => (
                <li key={t}>
                  <Typography variant="bodyRegular">{t}</Typography>
                </li>
              ))}
            </Box>
            {card.credit ? (
              <Typography variant="bodySmall" lightened>
                From the guides by {card.credit}
              </Typography>
            ) : null}
          </Box>
        ) : null}

        {card.steps.length ? (
          <Section title="How to get licensed" count={card.steps.length}>
            <Box component="ol" sx={{ m: 0, pl: 2.5 }}>
              {card.steps.map((s) => (
                <li key={s}>
                  <Typography variant="bodyRegular">{s}</Typography>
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
                    <Task key={t.task} t={t} />
                  ))}
                </Stack>
              ))}
            </Stack>
          </Section>
        ) : null}

        <Facts facts={card.facts} />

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
            </Typography>
          </Stack>
        </Section>
      </Stack>
    </Card>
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


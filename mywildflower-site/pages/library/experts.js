// Wisdom's Experts tab: who in the network knows what. Teacher leaders and Foundation staff are placed on
// the jobs of the map by what they have written, answered and look after, and by the topics they put their
// own name to. Each person shows as a chip with a level (Seedling to Wildflower) and small ability badges
// (resources written, questions answered, resources looked after, topics offered). Two views: the expertise
// map (one card per job) and everyone in a ranked list. A search box narrows both by person, school or
// topic, and "Add your expertise" lets the reader name the topics they know.
import { useEffect, useMemo, useState } from "react";
import { useRouter } from "next/router";
import {
  Stack,
  Box,
  Alert,
  Skeleton,
  Button,
  Chip,
  Avatar,
  Tooltip,
  ToggleButton,
  ToggleButtonGroup,
  Drawer,
  Dialog,
  DialogTitle,
  DialogContent,
  DialogActions,
  Autocomplete,
  TextField as MuiTextField,
  RadioGroup,
  Radio,
  FormControlLabel,
  LinearProgress,
  ButtonBase,
  Divider,
  IconButton as MuiIconButton,
} from "@mui/material";
import { serverSideTranslations } from "next-i18next/serverSideTranslations";
import { Card, Typography, Link, Icon, TextField, IconButton } from "@ui";
import LibraryPage, { useLibraryAccess } from "@components/library/LibraryPage";
import { libraryApi, NOT_RUNNING } from "@lib/library";

// ---- levels and badges ---------------------------------------------------------------------------

const LEVEL_LOOK = {
  0: { emoji: "·", color: "#9e9e9e", name: "" },
  1: { emoji: "🌱", color: "#8bc34a", name: "Seedling" },
  2: { emoji: "🌿", color: "#2e7d32", name: "Sprout" },
  3: { emoji: "🌼", color: "#f9a825", name: "Bloom" },
  4: { emoji: "🌸", color: "#ad1457", name: "Wildflower" },
};

const ABILITIES = [
  { key: "docs", emoji: "📄", label: "Author", tip: (n) => `Wrote ${n} resource${n === 1 ? "" : "s"} in Wisdom` },
  { key: "answers", emoji: "💬", label: "Answerer", tip: (n) => `Answered ${n} question${n === 1 ? "" : "s"}` },
  { key: "stewarded", emoji: "🛡️", label: "Steward", tip: (n) => `Looks after ${n} resource${n === 1 ? "" : "s"}` },
  { key: "claims", emoji: "🙋", label: "Volunteer", tip: (n) => `Offered to help on ${n} topic${n === 1 ? "" : "s"}` },
];

const ACHIEVEMENTS = [
  { key: "prolific", emoji: "✍️", label: "Prolific author", detail: "Wrote 10 or more resources" },
  { key: "helper", emoji: "🤝", label: "Go-to helper", detail: "Answered 5 or more questions" },
  { key: "guardian", emoji: "🏰", label: "Guardian", detail: "Looks after 5 or more resources" },
  { key: "polymath", emoji: "🧭", label: "Polymath", detail: "Sprout or higher in 4 or more areas" },
  { key: "mentor", emoji: "🎓", label: "Mentor", detail: "Offered to teach 3 or more topics" },
];

const KIND = { tl: "Teacher leader", staff: "Foundation staff", other: "Network" };

const initials = (name) =>
  name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0].toUpperCase())
    .join("");

function PersonAvatar({ person, level = 0, size = 32 }) {
  const look = LEVEL_LOOK[level] || LEVEL_LOOK[0];
  return (
    <Avatar
      src={person.image || undefined}
      alt=""
      sx={{
        width: size,
        height: size,
        fontSize: size * 0.4,
        bgcolor: person.kind === "staff" ? "#5c6bc0" : "#26a69a",
        border: `${size > 40 ? 3 : 2}px solid ${look.color}`,
      }}
    >
      {initials(person.name)}
    </Avatar>
  );
}

/** A small counted ability: 📄 12. Hidden when the count is 0. */
function AbilityPip({ ability, n, big = false }) {
  if (!n) return null;
  return (
    <Tooltip title={ability.tip(n)} arrow>
      <Box
        component="span"
        sx={{
          display: "inline-flex",
          alignItems: "center",
          gap: big ? 0.75 : 0.25,
          px: big ? 1 : 0.5,
          py: big ? 0.5 : 0,
          borderRadius: 1,
          bgcolor: "action.hover",
          fontSize: big ? 14 : 11,
          lineHeight: big ? 1.4 : 1.6,
          whiteSpace: "nowrap",
        }}
      >
        <span aria-hidden>{ability.emoji}</span>
        {big ? <span>{ability.label}</span> : null}
        <b>{n}</b>
      </Box>
    </Tooltip>
  );
}

function Abilities({ counts, big = false }) {
  return (
    <Stack direction="row" spacing={0.5} flexWrap="wrap" useFlexGap>
      {ABILITIES.map((a) => (
        <AbilityPip key={a.key} ability={a} n={counts[a.key]} big={big} />
      ))}
    </Stack>
  );
}

/** One person on a topic: avatar ringed by their level there, name, level, and the counts behind it. */
function ExpertChip({ person, signal, onOpen, me }) {
  const look = LEVEL_LOOK[signal.level] || LEVEL_LOOK[0];
  const counts = { docs: signal.docs, answers: signal.answers, stewarded: signal.stewarded, claims: signal.claim ? 1 : 0 };
  return (
    <ButtonBase
      onClick={() => onOpen(person.key)}
      sx={{
        display: "flex",
        justifyContent: "flex-start",
        textAlign: "left",
        gap: 1,
        p: 0.75,
        pr: 1.25,
        borderRadius: 2,
        border: 1,
        borderColor: me ? "primary.main" : "divider",
        bgcolor: "background.paper",
        "&:hover": { bgcolor: "action.hover" },
        maxWidth: "100%",
      }}
    >
      <PersonAvatar person={person} level={signal.level} size={32} />
      <Stack spacing={0.25} sx={{ minWidth: 0 }}>
        <Stack direction="row" spacing={0.5} alignItems="center">
          <Typography variant="bodySmall" bold sx={{ whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>
            {person.name}
          </Typography>
          <Tooltip title={`${look.name}: level ${signal.level} of 4 here`} arrow>
            <span aria-label={look.name} style={{ fontSize: 12 }}>
              {look.emoji}
            </span>
          </Tooltip>
          {signal.claim === "teach" ? (
            <Tooltip title="Offers to teach this" arrow>
              <span style={{ fontSize: 12 }} aria-label="Offers to teach this">
                🎓
              </span>
            </Tooltip>
          ) : null}
        </Stack>
        <Stack direction="row" spacing={0.5} alignItems="center">
          <Typography variant="bodyMini" lightened sx={{ whiteSpace: "nowrap" }}>
            {KIND[person.kind]}
          </Typography>
          <Abilities counts={counts} />
        </Stack>
      </Stack>
    </ButtonBase>
  );
}

// ---- the expertise map -------------------------------------------------------------------------

const SHOWN = 8;

function JobCard({ job, people, onOpen, meKey, subFilter, onAdd }) {
  const [all, setAll] = useState(false);
  const [bySub, setBySub] = useState(false);
  const ranked = people
    .map((p) => ({ p, s: p.topics.find((t) => t.key === job.key) }))
    .filter((x) => x.s)
    .sort((a, b) => b.s.score - a.s.score || a.p.name.localeCompare(b.p.name));
  const shown = all ? ranked : ranked.slice(0, SHOWN);
  const top = ranked[0]?.s.level || 0;
  return (
    <Card sx={{ height: "100%", p: 2.5 }}>
      <Stack spacing={1.5}>
        <Stack direction="row" justifyContent="space-between" alignItems="flex-start" spacing={1}>
          <Stack spacing={0.25} sx={{ minWidth: 0 }}>
            <Typography variant="bodyLarge" bold>
              {job.name}
            </Typography>
            <Typography variant="bodySmall" lightened>
              {ranked.length ? `${ranked.length} ${ranked.length === 1 ? "person" : "people"} ${top ? `· up to ${LEVEL_LOOK[top].emoji} ${LEVEL_LOOK[top].name}` : ""}` : "No one yet"}
            </Typography>
          </Stack>
          <Tooltip title={`Add yourself to ${job.name}`} arrow>
            <MuiIconButton size="small" onClick={() => onAdd(job.key)} aria-label={`Add yourself to ${job.name}`}>
              <span style={{ fontSize: 16 }}>🙋</span>
            </MuiIconButton>
          </Tooltip>
        </Stack>
        {!ranked.length ? (
          <Typography variant="bodySmall" lightened>
            Be the first: if you have done this, add your name so others can find you.
          </Typography>
        ) : bySub ? (
          <Stack spacing={1.5}>
            {job.subjobs
              .filter((sj) => !subFilter || subFilter(sj))
              .map((sj) => {
                const here = people
                  .map((p) => ({ p, s: p.topics.find((t) => t.key === sj.key) }))
                  .filter((x) => x.s)
                  .sort((a, b) => b.s.score - a.s.score);
                return (
                  <Stack key={sj.key} spacing={0.75}>
                    <Link href={`/library/subjob/${sj.key}`}>
                      <Typography variant="bodySmall" bold>
                        {sj.name}
                      </Typography>
                    </Link>
                    {here.length ? (
                      <Stack direction="row" spacing={0.75} flexWrap="wrap" useFlexGap>
                        {here.slice(0, 6).map(({ p, s }) => (
                          <ExpertChip key={p.key} person={p} signal={s} onOpen={onOpen} me={p.key === meKey} />
                        ))}
                        {here.length > 6 ? (
                          <Typography variant="bodyMini" lightened sx={{ alignSelf: "center" }}>
                            +{here.length - 6} more
                          </Typography>
                        ) : null}
                      </Stack>
                    ) : (
                      <Typography variant="bodyMini" lightened>
                        No one yet.
                      </Typography>
                    )}
                  </Stack>
                );
              })}
          </Stack>
        ) : (
          <Stack direction="row" spacing={0.75} flexWrap="wrap" useFlexGap>
            {shown.map(({ p, s }) => (
              <ExpertChip key={p.key} person={p} signal={s} onOpen={onOpen} me={p.key === meKey} />
            ))}
          </Stack>
        )}
        {ranked.length ? (
          <Stack direction="row" spacing={1}>
            {!bySub && ranked.length > SHOWN ? (
              <Button size="small" onClick={() => setAll(!all)}>
                {all ? "Show fewer" : `Show all ${ranked.length}`}
              </Button>
            ) : null}
            {job.subjobs.length ? (
              <Button size="small" onClick={() => setBySub(!bySub)}>
                {bySub ? "Show everyone" : "By sub-topic"}
              </Button>
            ) : null}
          </Stack>
        ) : null}
      </Stack>
    </Card>
  );
}

// ---- everyone, ranked ---------------------------------------------------------------------------

function PeopleList({ people, jobsByKey, onOpen, meKey }) {
  const [n, setN] = useState(30);
  if (!people.length)
    return (
      <Typography variant="bodyRegular" lightened>
        No one matches.
      </Typography>
    );
  return (
    <Stack spacing={1}>
      {people.slice(0, n).map((p, i) => {
        const best = p.topics.filter((t) => jobsByKey[t.key]).slice(0, 3);
        return (
          <ButtonBase
            key={p.key}
            onClick={() => onOpen(p.key)}
            sx={{
              display: "grid",
              gridTemplateColumns: { xs: "32px 44px 1fr", md: "32px 44px minmax(180px, 1.2fr) 1.5fr 1.5fr" },
              alignItems: "center",
              gap: 1.5,
              textAlign: "left",
              p: 1.25,
              borderRadius: 2,
              border: 1,
              borderColor: p.key === meKey ? "primary.main" : "divider",
              "&:hover": { bgcolor: "action.hover" },
            }}
          >
            <Typography variant="bodySmall" lightened sx={{ textAlign: "right" }}>
              {i + 1}
            </Typography>
            <PersonAvatar person={p} level={p.topics[0]?.level || 0} size={44} />
            <Stack spacing={0.25} sx={{ minWidth: 0 }}>
              <Typography variant="bodyRegular" bold>
                {p.name}
                {p.key === meKey ? " (you)" : ""}
              </Typography>
              <Typography variant="bodySmall" lightened>
                {[KIND[p.kind], p.school].filter(Boolean).join(" · ")}
              </Typography>
            </Stack>
            <Box sx={{ display: { xs: "none", md: "block" } }}>
              <Stack spacing={0.5}>
                <Abilities counts={p.totals} />
                {p.badges.length ? (
                  <Stack direction="row" spacing={0.5}>
                    {p.badges.map((b) => {
                      const a = ACHIEVEMENTS.find((x) => x.key === b.key);
                      return (
                        <Tooltip key={b.key} title={`${b.label}: ${b.detail}`} arrow>
                          <span style={{ fontSize: 16 }}>{a?.emoji || "⭐"}</span>
                        </Tooltip>
                      );
                    })}
                  </Stack>
                ) : null}
              </Stack>
            </Box>
            <Box sx={{ display: { xs: "none", md: "block" } }}>
              <Stack direction="row" spacing={0.5} flexWrap="wrap" useFlexGap>
                {best.map((t) => (
                  <Chip
                    key={t.key}
                    size="small"
                    variant="outlined"
                    label={`${LEVEL_LOOK[t.level]?.emoji || ""} ${jobsByKey[t.key].name}`}
                  />
                ))}
              </Stack>
            </Box>
          </ButtonBase>
        );
      })}
      {people.length > n ? (
        <Button onClick={() => setN(n + 30)} sx={{ alignSelf: "flex-start" }}>
          Show more ({people.length - n} left)
        </Button>
      ) : null}
    </Stack>
  );
}

// ---- one person -------------------------------------------------------------------------------

function nextLevel(score, levels) {
  const next = levels.find((l) => score < l.min);
  const prev = [...levels].reverse().find((l) => score >= l.min);
  if (!next) return { pct: 100, text: "Top level" };
  const from = prev?.min || 0;
  return { pct: Math.round(((score - from) / (next.min - from)) * 100), text: `${next.min - score} to ${next.name}` };
}

function PersonDrawer({ personKey, data, onClose, onEdit }) {
  const [detail, setDetail] = useState(null);
  const [error, setError] = useState(null);
  useEffect(() => {
    setDetail(null);
    setError(null);
    if (!personKey) return;
    libraryApi
      .expert(personKey)
      .then(setDetail)
      .catch((e) => setError(e.message));
  }, [personKey, data]);
  const names = useMemo(() => {
    const m = {};
    for (const j of data?.jobs || []) {
      m[j.key] = { name: j.name };
      for (const s of j.subjobs) m[s.key] = { name: s.name, job: j.name };
    }
    return m;
  }, [data]);
  const p = detail?.person;
  const isMe = personKey && personKey === data?.me?.key;
  const jobTopics = (p?.topics || []).filter((t) => names[t.key] && !names[t.key].job);
  const subTopics = (p?.topics || []).filter((t) => names[t.key]?.job);
  return (
    <Drawer anchor="right" open={!!personKey} onClose={onClose} PaperProps={{ sx: { width: { xs: "100%", sm: 460 }, p: 3 } }}>
      <Stack spacing={3}>
        <Stack direction="row" justifyContent="flex-end">
          <IconButton aria-label="Close" onClick={onClose}>
            <Icon type="close" />
          </IconButton>
        </Stack>
        {error ? <Alert severity="error">{error}</Alert> : null}
        {!p && !error ? <Skeleton variant="rounded" height={300} /> : null}
        {p ? (
          <>
            <Stack direction="row" spacing={2} alignItems="center">
              <PersonAvatar person={p} level={p.topics[0]?.level || 0} size={72} />
              <Stack spacing={0.25}>
                <Typography variant="h4" bold>
                  {p.name}
                </Typography>
                <Typography variant="bodySmall" lightened>
                  {[KIND[p.kind], p.school, p.place].filter(Boolean).join(" · ")}
                </Typography>
                <Stack direction="row" spacing={1.5}>
                  {p.personId ? (
                    <Link href={`/network/people/${p.personId}`}>
                      <Typography variant="bodySmall">Network profile →</Typography>
                    </Link>
                  ) : null}
                  {isMe ? (
                    <Link href="#" onClick={(e) => (e.preventDefault(), onEdit())}>
                      <Typography variant="bodySmall">Edit your expertise</Typography>
                    </Link>
                  ) : null}
                </Stack>
              </Stack>
            </Stack>

            <Stack spacing={1}>
              <Typography variant="bodySmall" bold>
                Abilities
              </Typography>
              <Abilities counts={p.totals} big />
            </Stack>

            <Stack spacing={1}>
              <Typography variant="bodySmall" bold>
                Achievements
              </Typography>
              <Stack direction="row" spacing={1} flexWrap="wrap" useFlexGap>
                {ACHIEVEMENTS.map((a) => {
                  const got = p.badges.some((b) => b.key === a.key);
                  return (
                    <Tooltip key={a.key} title={got ? a.detail : `Locked: ${a.detail}`} arrow>
                      <Box
                        sx={{
                          px: 1,
                          py: 0.5,
                          borderRadius: 2,
                          border: 1,
                          borderColor: got ? "warning.main" : "divider",
                          opacity: got ? 1 : 0.4,
                          filter: got ? "none" : "grayscale(1)",
                          fontSize: 13,
                        }}
                      >
                        {a.emoji} {a.label}
                      </Box>
                    </Tooltip>
                  );
                })}
              </Stack>
            </Stack>

            <Stack spacing={1.5}>
              <Typography variant="bodySmall" bold>
                Expertise
              </Typography>
              {jobTopics.map((t) => {
                const look = LEVEL_LOOK[t.level] || LEVEL_LOOK[0];
                const nl = nextLevel(t.score, data.levels);
                const subs = subTopics.filter((s) => names[s.key].job === names[t.key].name);
                return (
                  <Stack key={t.key} spacing={0.5}>
                    <Stack direction="row" justifyContent="space-between" alignItems="baseline">
                      <Typography variant="bodyRegular" bold>
                        {look.emoji} {names[t.key].name}
                      </Typography>
                      <Typography variant="bodySmall" lightened>
                        {look.name || "Getting started"} · {nl.text}
                      </Typography>
                    </Stack>
                    <LinearProgress variant="determinate" value={nl.pct} sx={{ height: 6, borderRadius: 3, "& .MuiLinearProgress-bar": { bgcolor: look.color } }} />
                    {subs.length ? (
                      <Typography variant="bodySmall" lightened>
                        {subs.map((s) => `${names[s.key].name}${s.claim === "teach" ? " 🎓" : ""}`).join(" · ")}
                      </Typography>
                    ) : null}
                    {t.note || subs.find((s) => s.note) ? (
                      <Typography variant="bodySmall" sx={{ fontStyle: "italic" }}>
                        “{t.note || subs.find((s) => s.note).note}”
                      </Typography>
                    ) : null}
                  </Stack>
                );
              })}
            </Stack>

            <Divider />
            {[
              ["docs", "Resources written"],
              ["answers", "Questions answered"],
              ["stewarded", "Resources looked after"],
            ].map(([k, title]) =>
              detail[k]?.length ? (
                <Stack key={k} spacing={0.75}>
                  <Typography variant="bodySmall" bold>
                    {title} ({detail[k].length})
                  </Typography>
                  {detail[k].slice(0, 25).map((r, i) =>
                    r.id ? (
                      <Link key={r.id} href={`/library/item/${r.id}`}>
                        <Typography variant="bodySmall">{r.title}</Typography>
                      </Link>
                    ) : (
                      <Typography key={`q${i}`} variant="bodySmall" lightened>
                        {r.title}
                      </Typography>
                    )
                  )}
                  {detail[k].length > 25 ? (
                    <Typography variant="bodyMini" lightened>
                      and {detail[k].length - 25} more
                    </Typography>
                  ) : null}
                </Stack>
              ) : null
            )}
          </>
        ) : null}
      </Stack>
    </Drawer>
  );
}

// ---- adding your expertise ----------------------------------------------------------------------

function ExpertiseDialog({ open, onClose, data, startTopic, onSaved }) {
  const options = useMemo(() => {
    const out = [];
    for (const j of data?.jobs || []) {
      out.push({ key: j.key, label: `${j.name} (all of it)`, group: j.name });
      for (const s of j.subjobs) out.push({ key: s.key, label: s.name, group: j.name });
    }
    return out;
  }, [data]);
  const label = (key) => options.find((o) => o.key === key)?.label?.replace(" (all of it)", "") || key;
  const [topic, setTopic] = useState(null);
  const [level, setLevel] = useState("done");
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  useEffect(() => {
    if (!open) return;
    setTopic(startTopic ? options.find((o) => o.key === startTopic) || null : null);
    setLevel("done");
    setNote("");
    setError(null);
  }, [open, startTopic]);
  useEffect(() => {
    const mine = data?.me?.claims?.find((c) => c.topic === topic?.key);
    if (mine) {
      setLevel(mine.level);
      setNote(mine.note || "");
    }
  }, [topic?.key]);
  const save = async () => {
    if (!topic) return;
    setBusy(true);
    setError(null);
    try {
      await libraryApi.claimTopic(topic.key, level, note);
      setTopic(null);
      setNote("");
      await onSaved();
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  };
  const drop = async (key) => {
    setBusy(true);
    try {
      await libraryApi.dropTopic(key);
      await onSaved();
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  };
  const mine = data?.me?.claims || [];
  return (
    <Dialog open={open} onClose={onClose} fullWidth maxWidth="sm">
      <DialogTitle>Add your expertise</DialogTitle>
      <DialogContent>
        <Stack spacing={2.5} sx={{ pt: 1 }}>
          <Typography variant="bodySmall" lightened>
            Name the parts of running a school you know, so teacher leaders and staff can find you. You can change or take these away any time.
          </Typography>
          {error ? <Alert severity="error">{error}</Alert> : null}
          <Autocomplete
            options={options}
            groupBy={(o) => o.group}
            getOptionLabel={(o) => o.label}
            isOptionEqualToValue={(a, b) => a.key === b.key}
            value={topic}
            onChange={(_e, v) => setTopic(v)}
            renderInput={(params) => <MuiTextField {...params} label="Topic" placeholder="Search topics, e.g. budget, licensing, enrollment" />}
          />
          <RadioGroup value={level} onChange={(e) => setLevel(e.target.value)}>
            <FormControlLabel value="done" control={<Radio />} label="🙋 I've done this and can share how it went" />
            <FormControlLabel value="teach" control={<Radio />} label="🎓 I can walk someone through it" />
          </RadioGroup>
          <MuiTextField
            label="What should people ask you about? (optional)"
            value={note}
            onChange={(e) => setNote(e.target.value)}
            multiline
            minRows={2}
            inputProps={{ maxLength: 500 }}
          />
          {mine.length ? (
            <Stack spacing={1}>
              <Typography variant="bodySmall" bold>
                Your topics
              </Typography>
              <Stack direction="row" spacing={1} flexWrap="wrap" useFlexGap>
                {mine.map((c) => (
                  <Chip
                    key={c.topic}
                    label={`${c.level === "teach" ? "🎓" : "🙋"} ${label(c.topic)}`}
                    onClick={() => setTopic(options.find((o) => o.key === c.topic) || null)}
                    onDelete={busy ? undefined : () => drop(c.topic)}
                  />
                ))}
              </Stack>
            </Stack>
          ) : null}
        </Stack>
      </DialogContent>
      <DialogActions>
        <Button onClick={onClose}>Done</Button>
        <Button variant="contained" disabled={!topic || busy} onClick={save}>
          {data?.me?.claims?.some((c) => c.topic === topic?.key) ? "Update" : "Add"}
        </Button>
      </DialogActions>
    </Dialog>
  );
}

// ---- the page ----------------------------------------------------------------------------------

const q1 = (v) => (typeof v === "string" ? v : "");

const ExpertsPage = () => {
  const { ready } = useLibraryAccess();
  const router = useRouter();
  const [data, setData] = useState(null);
  const [error, setError] = useState(null);
  const [q, setQ] = useState("");
  const [who, setWho] = useState("all");
  const [view, setView] = useState("map");
  const [open, setOpen] = useState(null);
  const [adding, setAdding] = useState(null); // null | { topic }

  const load = () =>
    libraryApi
      .experts()
      .then((d) => {
        setData(d);
        setError(null);
      })
      .catch((e) => setError(e.status === 404 ? NOT_RUNNING : e.message));

  useEffect(() => {
    if (ready) load();
  }, [ready]);
  useEffect(() => {
    if (router.isReady) {
      setQ(q1(router.query.q));
      if (q1(router.query.person)) setOpen(q1(router.query.person));
    }
  }, [router.isReady]);

  const term = q.trim().toLowerCase();
  const jobsByKey = useMemo(() => Object.fromEntries((data?.jobs || []).map((j) => [j.key, j])), [data]);
  const people = (data?.people || []).filter((p) => who === "all" || p.kind === who);
  const personHit = (p) => !term || [p.name, p.school, p.place, ...(p.roles || [])].filter(Boolean).join(" ").toLowerCase().includes(term);
  const topicHit = (name) => term && name.toLowerCase().includes(term);
  const jobsHit = (data?.jobs || []).filter((j) => topicHit(j.name) || j.subjobs.some((s) => topicHit(s.name)));
  // A topic search shows those jobs with everyone in them; otherwise the search narrows the people.
  const topicSearch = term && jobsHit.length > 0;
  const shownPeople = topicSearch ? people : people.filter(personHit);
  const shownJobs = (topicSearch ? jobsHit : data?.jobs || []).filter((j) => !term || topicSearch || shownPeople.some((p) => p.topics.some((t) => t.key === j.key)));
  const ranked = [...shownPeople]
    .filter((p) => !topicSearch || p.topics.some((t) => jobsHit.some((j) => j.key === t.key)))
    .sort((a, b) => jobScore(b, jobsByKey) - jobScore(a, jobsByKey) || a.name.localeCompare(b.name));
  const counts = { all: data?.people?.length || 0, tl: (data?.people || []).filter((p) => p.kind === "tl").length, staff: (data?.people || []).filter((p) => p.kind === "staff").length };
  const iAmOn = !!data?.me?.key;

  const openPerson = (key) => {
    setOpen(key);
    router.replace({ pathname: router.pathname, query: { ...router.query, person: key } }, undefined, { shallow: true, scroll: false });
  };
  const closePerson = () => {
    setOpen(null);
    const { person, ...rest } = router.query;
    router.replace({ pathname: router.pathname, query: rest }, undefined, { shallow: true, scroll: false });
  };

  return (
    <LibraryPage
      tab="experts"
      heading="Who knows what"
      intro="Teacher leaders and Foundation staff, placed by what they have written, answered and look after, and by what they offer to share."
      search={false}
      actions={
        <Button variant="contained" onClick={() => setAdding({ topic: null })}>
          🙋 Add your expertise
        </Button>
      }
    >
      {error ? <Alert severity="error">{error}</Alert> : null}
      {!data && !error ? <Skeleton variant="rounded" height={360} /> : null}
      {data ? (
        <Stack spacing={3}>
          <Stack direction={{ xs: "column", md: "row" }} spacing={2} alignItems={{ md: "center" }}>
            <Box sx={{ flex: 1, maxWidth: { md: 420 } }}>
              <TextField
                name="experts-search"
                fullWidth
                placeholder="Search a person, a school or a topic..."
                value={q}
                onChange={(e) => setQ(e.target.value)}
                endAdornment={<Icon type="search" variant="lightened" />}
                inputProps={{ "aria-label": "Search experts" }}
              />
            </Box>
            <ToggleButtonGroup size="small" exclusive value={who} onChange={(_e, v) => v && setWho(v)} aria-label="Whose expertise">
              <ToggleButton value="all" sx={{ textTransform: "none" }}>
                Everyone ({counts.all})
              </ToggleButton>
              <ToggleButton value="tl" sx={{ textTransform: "none" }}>
                Teacher leaders ({counts.tl})
              </ToggleButton>
              <ToggleButton value="staff" sx={{ textTransform: "none" }}>
                Foundation staff ({counts.staff})
              </ToggleButton>
            </ToggleButtonGroup>
            <ToggleButtonGroup size="small" exclusive value={view} onChange={(_e, v) => v && setView(v)} aria-label="View">
              <ToggleButton value="map" sx={{ textTransform: "none" }}>
                Map
              </ToggleButton>
              <ToggleButton value="people" sx={{ textTransform: "none" }}>
                Leaderboard
              </ToggleButton>
            </ToggleButtonGroup>
          </Stack>

          <Legend levels={data.levels} />

          {!iAmOn ? (
            <Card variant="lightened" sx={{ p: 2 }}>
              <Stack direction={{ xs: "column", sm: "row" }} spacing={2} alignItems={{ sm: "center" }} justifyContent="space-between">
                <Typography variant="bodyRegular">
                  You're not on the map yet. Know something about running a school? Add your name to a topic so others can find you.
                </Typography>
                <Button variant="outlined" onClick={() => setAdding({ topic: null })} sx={{ flexShrink: 0 }}>
                  Add your expertise
                </Button>
              </Stack>
            </Card>
          ) : null}

          {view === "map" ? (
            shownJobs.length ? (
              <Box sx={{ display: "grid", gap: 2, gridTemplateColumns: { xs: "1fr", md: "1fr 1fr", xl: "1fr 1fr 1fr" }, alignItems: "start" }}>
                {shownJobs.map((j) => (
                  <JobCard
                    key={`${j.key}-${term}-${who}`}
                    job={j}
                    people={shownPeople}
                    onOpen={openPerson}
                    meKey={data.me?.key}
                    subFilter={topicSearch && !topicHit(j.name) ? (sj) => topicHit(sj.name) : null}
                    onAdd={(topic) => setAdding({ topic })}
                  />
                ))}
              </Box>
            ) : (
              <Typography variant="bodyRegular" lightened>
                No one matches “{q}”.
              </Typography>
            )
          ) : (
            <PeopleList people={ranked} jobsByKey={jobsByKey} onOpen={openPerson} meKey={data.me?.key} />
          )}
        </Stack>
      ) : null}
      <PersonDrawer personKey={open} data={data} onClose={closePerson} onEdit={() => setAdding({ topic: null })} />
      <ExpertiseDialog open={!!adding} startTopic={adding?.topic} data={data} onClose={() => setAdding(null)} onSaved={load} />
    </LibraryPage>
  );
};

/** A person's standing overall: their scores across the jobs (sub-jobs are already counted in their job). */
const jobScore = (p, jobsByKey) => p.topics.filter((t) => jobsByKey[t.key]).reduce((a, t) => a + t.score, 0);

function Legend({ levels }) {
  return (
    <Stack direction="row" spacing={2} flexWrap="wrap" useFlexGap alignItems="center">
      <Typography variant="bodySmall" lightened>
        Levels:
      </Typography>
      {levels.map((l) => (
        <Typography key={l.level} variant="bodySmall">
          {LEVEL_LOOK[l.level].emoji} {l.name}
        </Typography>
      ))}
      <Typography variant="bodySmall" lightened>
        · Badges:
      </Typography>
      {ABILITIES.map((a) => (
        <Typography key={a.key} variant="bodySmall">
          {a.emoji} {a.label}
        </Typography>
      ))}
      <Typography variant="bodySmall">🎓 Offers to teach</Typography>
    </Stack>
  );
}

export async function getServerSideProps({ locale }) {
  return { props: { ...(await serverSideTranslations(locale, ["common"])) } };
}

export default ExpertsPage;

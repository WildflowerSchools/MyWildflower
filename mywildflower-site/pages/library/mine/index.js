// My resources: every resource that is the reader's (they wrote it, shared it here, or look after it as
// steward) in one table, with where each stands (waiting for review, declined, readers' flags, review due),
// how it is doing, and what they can do with it: edit, mark reviewed, mark out of date, retire, hand it on.
// Then questions near their work the Library could not answer, and ways to add more.
import { useEffect, useMemo, useState } from "react";
import NextLink from "next/link";
import {
  Stack,
  Box,
  Skeleton,
  Alert,
  Button,
  Chip,
  IconButton,
  Menu,
  MenuItem,
  Table,
  TableHead,
  TableBody,
  TableRow,
  TableCell,
  Dialog,
  DialogTitle,
  DialogContent,
  DialogActions,
  TextField,
  Autocomplete,
  Snackbar,
} from "@mui/material";
import MoreVertIcon from "@mui/icons-material/MoreVert";
import { serverSideTranslations } from "next-i18next/serverSideTranslations";
import { Card, Typography, Link } from "@ui";
import LibraryPage, { useLibraryAccess } from "@components/library/LibraryPage";
import { libraryApi, kindLabel, shortDate } from "@lib/library";

const roleWords = { wrote: "You wrote it", added: "You added it", submitted: "You shared it", steward: "You are its steward" };
const statusChip = {
  published: null,
  pending: { label: "Waiting for review", color: "warning" },
  declined: { label: "Declined", color: "error" },
  retired: { label: "Retired", color: "default" },
};

/** What needs the person's attention on a row, in plain words. */
function attention(r) {
  const out = [];
  if (r.flags.length)
    out.push(
      `${r.flags.length} reader flag${r.flags.length > 1 ? "s" : ""}${r.flags[0].note ? `: "${r.flags[0].note}"` : ""}`
    );
  if (r.status === "declined") out.push(r.staffNote ? `Staff note: ${r.staffNote}` : "Staff declined it");
  if (r.reviewDue) out.push(r.reviewedAt ? "Due for a review" : "Never reviewed");
  return out;
}

const FILTERS = [
  { key: "all", label: "All", test: () => true },
  { key: "attention", label: "Needs attention", test: (r) => attention(r).length > 0 },
  { key: "pending", label: "Waiting for review", test: (r) => r.status === "pending" },
  { key: "steward", label: "You steward", test: (r) => r.roles.includes("steward") },
  { key: "retired", label: "Retired or out of date", test: (r) => r.status === "retired" || r.markedDated },
];

function StewardDialog({ row, onClose, onDone }) {
  const [q, setQ] = useState("");
  const [options, setOptions] = useState([]);
  const [pick, setPick] = useState(null);
  const [error, setError] = useState(null);
  useEffect(() => {
    if (q.trim().length < 2) return undefined;
    const t = setTimeout(() => libraryApi.people(q.trim()).then((d) => setOptions(d.people)).catch(() => setOptions([])), 250);
    return () => clearTimeout(t);
  }, [q]);
  const save = async (userId) => {
    try {
      const r = await libraryApi.mine(row.id, "steward", { userId });
      onDone(r.steward ? `${r.steward} now looks after "${row.title}".` : `No one is the steward of "${row.title}" now.`);
    } catch (e) {
      setError(e.message);
    }
  };
  return (
    <Dialog open onClose={onClose} fullWidth maxWidth="xs">
      <DialogTitle>Hand on "{row.title}"</DialogTitle>
      <DialogContent>
        <Stack spacing={2} sx={{ pt: 1 }}>
          <Typography variant="bodySmall" lightened>
            The steward keeps it current and answers readers' flags. You stay credited as its author. They need to have used the Library once.
          </Typography>
          <Autocomplete
            options={options}
            getOptionLabel={(o) => `${o.name}${o.staff ? " (Foundation staff)" : ""}`}
            filterOptions={(x) => x}
            onInputChange={(_, v) => setQ(v)}
            onChange={(_, v) => setPick(v)}
            renderInput={(params) => <TextField {...params} size="small" label="Search by name" autoFocus />}
            noOptionsText={q.trim().length < 2 ? "Type a name" : "No one by that name has used the Library"}
          />
          {error ? <Alert severity="error">{error}</Alert> : null}
        </Stack>
      </DialogContent>
      <DialogActions>
        {row.steward ? (
          <Button color="error" onClick={() => save(null)} sx={{ mr: "auto" }}>
            Remove steward
          </Button>
        ) : null}
        <Button onClick={onClose}>Cancel</Button>
        <Button variant="contained" disabled={!pick} onClick={() => save(pick.id)}>
          Hand it on
        </Button>
      </DialogActions>
    </Dialog>
  );
}

function RowMenu({ r, run, onSteward }) {
  const [el, setEl] = useState(null);
  const close = () => setEl(null);
  const item = (label, fn) => (
    <MenuItem
      key={label}
      onClick={() => {
        close();
        fn();
      }}
    >
      {label}
    </MenuItem>
  );
  const link = typeof window !== "undefined" ? `${window.location.origin}/library/item/${r.id}` : "";
  const items = [
    r.status !== "pending" && r.status !== "declined" ? item("Open", () => window.open(`/library/item/${r.id}`, "_self")) : null,
    r.status === "published" ? item("Still accurate (mark reviewed)", () => run(r, "reviewed", {}, "Marked reviewed. Readers' flags on it are closed.")) : null,
    r.status === "published"
      ? r.markedDated
        ? item("No longer out of date", () => run(r, "dated", { dated: false }, "It is back in Start here and Most used."))
        : item("Mark out of date", () => run(r, "dated", { dated: true }, "Marked out of date. It stays searchable but leaves Start here and Most used."))
      : null,
    item(r.steward && !r.roles.includes("steward") ? `Change steward (now ${r.steward})` : "Hand on to someone else", () => onSteward(r)),
    r.editable && r.status === "published"
      ? item("Retire", () => window.confirm(`Take "${r.title}" off the map? You can put it back here.`) && run(r, "retire", { retired: true }, "Retired. It is off the map."))
      : null,
    r.editable && r.status === "retired" ? item("Put back on the map", () => run(r, "retire", { retired: false }, "It is back on the map.")) : null,
    r.status === "published" ? item("Copy link", () => navigator.clipboard?.writeText(link).then(() => run(null, null, null, "Link copied."))) : null,
  ].filter(Boolean);
  return (
    <>
      <IconButton size="small" aria-label={`More for ${r.title}`} onClick={(e) => setEl(e.currentTarget)}>
        <MoreVertIcon fontSize="small" />
      </IconButton>
      <Menu anchorEl={el} open={!!el} onClose={close}>
        {items}
      </Menu>
    </>
  );
}

function ResourceTable({ rows, run, onSteward }) {
  return (
    <Box sx={{ overflowX: "auto" }}>
      <Table size="small" sx={{ minWidth: 820, "& td": { verticalAlign: "top", py: 1.5 }, "& th": { whiteSpace: "nowrap" } }}>
        <TableHead>
          <TableRow>
            <TableCell>Resource</TableCell>
            <TableCell>Where it stands</TableCell>
            <TableCell align="right" title="Times it was opened in the last 30 days">Opens, 30 days</TableCell>
            <TableCell align="right">Helpful</TableCell>
            <TableCell align="right">Bookmarks</TableCell>
            <TableCell>Last reviewed</TableCell>
            <TableCell />
          </TableRow>
        </TableHead>
        <TableBody>
          {rows.map((r) => {
            const chip = statusChip[r.status];
            const notes = attention(r);
            return (
              <TableRow key={r.id} hover>
                <TableCell sx={{ minWidth: 240, maxWidth: 360 }}>
                  <Stack spacing={0.25}>
                    {r.status === "published" || r.status === "retired" ? (
                      <Link href={`/library/item/${r.id}`}>
                        <Typography variant="bodyRegular" bold>
                          {r.title}
                        </Typography>
                      </Link>
                    ) : (
                      <Typography variant="bodyRegular" bold>
                        {r.title}
                      </Typography>
                    )}
                    <Typography variant="bodySmall" lightened>
                      {[kindLabel(r), r.roles.map((x) => roleWords[x] || x).join(", "), r.steward && !r.roles.includes("steward") ? `Steward: ${r.steward}` : null]
                        .filter(Boolean)
                        .join(" · ")}
                    </Typography>
                    {r.place ? (
                      <Typography variant="bodySmall" lightened>
                        <Link href={`/library/subjob/${r.place.key}`}>
                          {r.place.jobName} › {r.place.name}
                        </Link>
                      </Typography>
                    ) : null}
                  </Stack>
                </TableCell>
                <TableCell sx={{ maxWidth: 300 }}>
                  <Stack spacing={0.5} alignItems="flex-start">
                    <Stack direction="row" spacing={0.5} flexWrap="wrap" useFlexGap>
                      {chip ? <Chip size="small" label={chip.label} color={chip.color} variant="outlined" /> : <Chip size="small" label="Published" variant="outlined" />}
                      {r.markedDated ? <Chip size="small" label="Out of date" variant="outlined" /> : null}
                      {r.hidden ? <Chip size="small" label="Hidden by staff" variant="outlined" /> : null}
                    </Stack>
                    {notes.map((n) => (
                      <Typography key={n} variant="bodySmall" sx={{ color: "warning.dark" }}>
                        {n}
                      </Typography>
                    ))}
                  </Stack>
                </TableCell>
                <TableCell align="right">
                  <Typography variant="bodyRegular">{r.clicks30d.toLocaleString()}</Typography>
                </TableCell>
                <TableCell align="right">
                  <Typography variant="bodyRegular" sx={{ whiteSpace: "nowrap" }} title={`${r.helpful.yes} yes, ${r.helpful.no} not really`}>
                    {r.helpful.yes || r.helpful.no ? `${r.helpful.yes} of ${r.helpful.yes + r.helpful.no}` : "—"}
                  </Typography>
                </TableCell>
                <TableCell align="right">
                  <Typography variant="bodyRegular">{r.bookmarks || "—"}</Typography>
                </TableCell>
                <TableCell>
                  <Typography variant="bodySmall">{r.reviewedAt ? shortDate(r.reviewedAt) : r.status === "published" ? "Never" : "—"}</Typography>
                </TableCell>
                <TableCell align="right" sx={{ whiteSpace: "nowrap" }}>
                  {r.editable ? (
                    <Button size="small" variant="outlined" component={NextLink} href={`/library/mine/${r.id}`}>
                      Edit
                    </Button>
                  ) : null}
                  <RowMenu r={r} run={run} onSteward={onSteward} />
                </TableCell>
              </TableRow>
            );
          })}
        </TableBody>
      </Table>
    </Box>
  );
}

const MyResources = () => {
  const { ready } = useLibraryAccess();
  const [rows, setRows] = useState(null);
  const [gaps, setGaps] = useState(null);
  const [error, setError] = useState(null);
  const [filter, setFilter] = useState("all");
  const [toast, setToast] = useState(null);
  const [steward, setSteward] = useState(null);
  const load = () =>
    libraryApi
      .myResources()
      .then((d) => setRows(d.resources))
      .catch((e) => setError(e.message));
  useEffect(() => {
    if (!ready) return;
    load();
    libraryApi.gaps().then((d) => setGaps(d.gaps)).catch(() => setGaps([]));
  }, [ready]);
  const run = async (r, action, body, message) => {
    try {
      if (r) await libraryApi.mine(r.id, action, body);
      setToast(message);
      if (r) await load();
    } catch (e) {
      setToast(e.message);
    }
  };
  // Rows that need something from the person come first; otherwise newest first, as the server sends them.
  const sorted = useMemo(() => (rows ? [...rows].sort((a, b) => Number(attention(b).length > 0) - Number(attention(a).length > 0)) : []), [rows]);
  const shown = sorted.filter(FILTERS.find((f) => f.key === filter).test);
  const counts = Object.fromEntries(FILTERS.map((f) => [f.key, sorted.filter(f.test).length]));

  return (
    <LibraryPage
      heading="My resources"
      intro="Everything you wrote, shared or look after as steward, where each one stands, and what you can do with it."
      search={false}
      actions={
        <>
          <Button size="small" variant="outlined" component={NextLink} href="/library/materials">
            Get feedback on a draft
          </Button>
          <Button size="small" variant="contained" component={NextLink} href="/library/share">
            Share a resource
          </Button>
        </>
      }
      crumbs={[{ label: "My resources" }]}
    >
      {error ? <Alert severity="error">{error}</Alert> : null}
      {!rows && !error ? <Skeleton variant="rounded" height={320} /> : null}
      {rows && !rows.length ? (
        <Card>
          <Stack spacing={1} alignItems="flex-start">
            <Typography variant="bodyLarge" bold>
              Nothing here yet
            </Typography>
            <Typography variant="bodyRegular" lightened>
              Resources you share, resources credited to you by name, and resources you look after as steward show here.
            </Typography>
            <Button variant="contained" size="small" component={NextLink} href="/library/share">
              Share a resource
            </Button>
          </Stack>
        </Card>
      ) : null}
      {rows?.length ? (
        <Card>
          <Stack spacing={2}>
            <Stack direction="row" spacing={1} flexWrap="wrap" useFlexGap>
              {FILTERS.filter((f) => f.key === "all" || counts[f.key]).map((f) => (
                <Chip
                  key={f.key}
                  label={`${f.label} (${counts[f.key]})`}
                  color={filter === f.key ? "primary" : "default"}
                  variant={filter === f.key ? "filled" : "outlined"}
                  onClick={() => setFilter(f.key)}
                />
              ))}
            </Stack>
            <ResourceTable rows={shown} run={run} onSteward={setSteward} />
          </Stack>
        </Card>
      ) : null}

      {gaps?.length ? (
        <Card>
          <Stack spacing={1.5}>
            <Stack spacing={0.25}>
              <Typography variant="bodyLarge" bold>
                Questions near your work
              </Typography>
              <Typography variant="bodySmall" lightened>
                Asked in the last 90 days. The Library drew on your resources but could not fully answer them. Only the question is shown, not who asked.
              </Typography>
            </Stack>
            {gaps.map((g, i) => (
              <Stack key={i} spacing={0.25} sx={{ borderTop: 1, borderColor: "divider", pt: 1.25 }}>
                <Typography variant="bodyRegular">"{g.question}"</Typography>
                <Typography variant="bodySmall" lightened>
                  {shortDate(g.at)} · near{" "}
                  {g.near.map((n, j) => (
                    <span key={n.id}>
                      {j ? ", " : ""}
                      <Link href={`/library/item/${n.id}`}>{n.title}</Link>
                    </span>
                  ))}{" "}
                  · <Link href="/library/share">Write something for this</Link>
                </Typography>
              </Stack>
            ))}
          </Stack>
        </Card>
      ) : null}

      {steward ? (
        <StewardDialog
          row={steward}
          onClose={() => setSteward(null)}
          onDone={(m) => {
            setSteward(null);
            setToast(m);
            load();
          }}
        />
      ) : null}
      <Snackbar open={!!toast} autoHideDuration={5000} onClose={() => setToast(null)} message={toast} />
    </LibraryPage>
  );
};

export async function getServerSideProps({ locale }) {
  return { props: { ...(await serverSideTranslations(locale, ["common"])) } };
}

export default MyResources;

// Staff curation: find any item and set how readers see it. Essential or Staff pick, pinned in Start
// here, hidden, placements on the map, regions, document type, the title, author, date and description
// shown to readers, a dated label and an internal staff note. Overrides survive every refresh.
import { useEffect, useState } from "react";
import { useRouter } from "next/router";
import {
  Stack,
  Alert,
  Skeleton,
  Button,
  Chip,
  TextField,
  MenuItem,
  Box,
  Collapse,
  IconButton,
  Tooltip,
  Radio,
  Checkbox,
  FormControlLabel,
  Table,
  TableHead,
  TableBody,
  TableRow,
  TableCell,
  TableContainer,
} from "@mui/material";
import { serverSideTranslations } from "next-i18next/serverSideTranslations";
import { Typography, Link, Icon } from "@ui";
import StaffPage, { useMapChoices } from "@components/library/StaffPage";
import { useLibraryAccess } from "@components/library/LibraryPage";
import { useStaffGet, useAction, withoutSubjob } from "@components/library/StaffKit";
import { libraryApi, shortDate } from "@lib/library";
import { staffApi } from "@lib/libraryStaff";

function SaveField({ label, initial, placeholder, type, onSave, extra }) {
  const [v, setV] = useState(initial || "");
  return (
    <Stack direction="row" spacing={1} alignItems="center">
      <TextField size="small" fullWidth type={type} label={label} value={v} placeholder={placeholder} InputLabelProps={type === "date" ? { shrink: true } : undefined} onChange={(e) => setV(e.target.value)} />
      <Button size="small" variant="outlined" onClick={() => onSave(v)}>
        Save
      </Button>
      {extra ? extra(setV) : null}
    </Stack>
  );
}

function RowEditor({ r, subs, docTypes, regions, act }) {
  const [pl, setPl] = useState(r.placements.map((p) => ({ subjobKey: p.key, isPrimary: p.isPrimary })));
  const [addKey, setAddKey] = useState("");
  return (
    <Stack spacing={2} sx={{ p: 2, bgcolor: "action.hover", borderRadius: 1 }}>
      <Stack spacing={1}>
        <Typography variant="bodySmall" bold>
          Placements (one primary; an item can live in several places)
        </Typography>
        <Stack direction="row" spacing={1} flexWrap="wrap" useFlexGap alignItems="center">
          {pl.map((p) => (
            <Chip
              key={p.subjobKey}
              size="small"
              variant={p.isPrimary ? "filled" : "outlined"}
              color={p.isPrimary ? "primary" : "default"}
              icon={<Radio size="small" checked={p.isPrimary} sx={{ p: 0 }} onChange={() => setPl(pl.map((x) => ({ ...x, isPrimary: x.subjobKey === p.subjobKey })))} />}
              label={subs.find((s) => s.key === p.subjobKey)?.name || p.subjobKey}
              onDelete={() => setPl(pl.filter((x) => x.subjobKey !== p.subjobKey))}
            />
          ))}
          <TextField size="small" select label="Add to…" value={addKey} onChange={(e) => setAddKey(e.target.value)} sx={{ minWidth: 220 }}>
            {subs
              .filter((s) => !pl.some((p) => p.subjobKey === s.key))
              .map((s) => (
                <MenuItem key={s.key} value={s.key} dense>
                  {s.jobName} › {s.name}
                </MenuItem>
              ))}
          </TextField>
          <Button
            size="small"
            disabled={!addKey}
            onClick={() => {
              setPl([...pl, { subjobKey: addKey, isPrimary: pl.length === 0 }]);
              setAddKey("");
            }}
          >
            Add
          </Button>
          <Button size="small" variant="contained" onClick={() => act.save(`/items/${r.id}/placements`, { placements: pl }, "put")}>
            Save placements
          </Button>
        </Stack>
      </Stack>
      <Stack spacing={0.5}>
        <Typography variant="bodySmall" bold>
          Regions (what this is written for; none means it applies wherever the reader is)
        </Typography>
        <Stack direction="row" flexWrap="wrap" useFlexGap>
          {regions.map((g) => (
            <FormControlLabel
              key={g.key}
              control={
                <Checkbox
                  size="small"
                  checked={r.regions.includes(g.key)}
                  onChange={(e) => act.save(`/items/${r.id}/regions`, { regions: e.target.checked ? [...r.regions, g.key] : r.regions.filter((x) => x !== g.key) })}
                />
              }
              label={<Typography variant="bodySmall">{g.label}</Typography>}
            />
          ))}
        </Stack>
      </Stack>
      <Box sx={{ display: "grid", gap: 2, gridTemplateColumns: { xs: "1fr", md: "1fr 1fr" } }}>
        <TextField size="small" select label="Document type (what readers filter by)" value={r.contentType || ""} onChange={(e) => act.save(`/items/${r.id}/type`, { contentType: e.target.value || null })}>
          <MenuItem value="">None</MenuItem>
          {docTypes
            .filter((t) => t.key !== "series")
            .map((t) => (
              <MenuItem key={t.key} value={t.key}>
                {t.label}
              </MenuItem>
            ))}
        </TextField>
        <Box />
        <SaveField label="Title shown to readers (empty uses the source's)" initial={r.displayTitle} placeholder={r.title} onSave={(v) => act.meta(r.id, { displayTitle: v || null })} />
        <SaveField label="Author shown to readers (empty uses the source's)" initial={r.displayAuthor} placeholder="e.g. Sep Kamvar" onSave={(v) => act.meta(r.id, { displayAuthor: v || null })} />
        <SaveField label="Date shown to readers (empty uses the source's)" type="date" initial={(r.displayPublishedAt || "").slice(0, 10)} onSave={(v) => act.meta(r.id, { displayPublishedAt: v || null })} />
        <SaveField
          label="Description shown to readers (saving it empty shows none)"
          initial={r.displayDescription}
          placeholder={r.description || ""}
          onSave={(v) => act.meta(r.id, { displayDescription: v })}
          extra={(setV) => (
            <Button
              size="small"
              sx={{ whiteSpace: "nowrap" }}
              onClick={() => {
                setV("");
                act.meta(r.id, { displayDescription: null });
              }}
            >
              Use the source's
            </Button>
          )}
        />
        <SaveField label="Dated label (empty clears it)" initial={r.dated} placeholder="e.g. Dated 2021" onSave={(v) => act.meta(r.id, { datedLabel: v || null })} />
        <SaveField label="Staff note (internal)" initial={r.staffNote} onSave={(v) => act.meta(r.id, { staffNote: v || null })} />
      </Box>
      {r.sourceKind === "native" ? (
        <Link href={`/library/admin/resources/${r.id}`}>
          <Typography variant="bodySmall">Edit its content, Google link and versions</Typography>
        </Link>
      ) : null}
    </Stack>
  );
}

const Curation = () => {
  const { ready } = useLibraryAccess();
  const { subs, stages } = useMapChoices(ready);
  const [meta, setMeta] = useState(null);
  const [q, setQ] = useState("");
  const [applied, setApplied] = useState("");
  const [filter, setFilter] = useState("");
  const [docType, setDocType] = useState("");
  const [subjob, setSubjob] = useState("");
  const [page, setPage] = useState(0);
  const [open, setOpen] = useState(null);
  const router = useRouter();
  useEffect(() => {
    if (ready) libraryApi.meta().then(setMeta).catch(() => {});
  }, [ready]);
  // Arriving from an item page's "Curate" button: start with that item found.
  useEffect(() => {
    const fromItem = typeof router.query.q === "string" ? router.query.q : "";
    if (fromItem) {
      setQ(fromItem);
      setApplied(fromItem);
    }
  }, [router.query.q]);
  const path = `/items?q=${encodeURIComponent(applied)}&filter=${filter}&subjob=${encodeURIComponent(subjob)}&page=${page}&types=${encodeURIComponent(docType)}`;
  const list = useStaffGet(ready, path);
  const a = useAction();
  const act = {
    save: (p, b, method = "patch") =>
      a.run(async () => {
        await staffApi[method](p, b);
        await list.reload();
      }),
    meta: (id, b) => act.save(`/items/${id}/meta`, b),
  };
  const filterSub = subs.find((s) => s.key === subjob) || null;
  const regions = (meta?.regions || []).filter((g) => g.key !== "general");
  const docTypes = meta?.docTypes || [];
  const resetPage = (fn) => (e) => {
    fn(e.target.value);
    setPage(0);
  };
  return (
    <StaffPage section="curation" title="Curation" blurb="Set the order items appear in on the map. A hidden item never shows. The rest go in this order: pinned items in their pinned spot, then items marked Essential, then Staff picks, then everything else by its helpfulness score. Your settings here stay in place when the library refreshes.">
      <Stack direction="row" spacing={1} flexWrap="wrap" useFlexGap alignItems="center">
        <TextField
          size="small"
          label="Find an item by title or text"
          value={q}
          onChange={(e) => setQ(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              setApplied(q);
              setPage(0);
            }
          }}
          sx={{ minWidth: 260 }}
        />
        <TextField size="small" select label="Sub-job" value={subjob} onChange={resetPage(setSubjob)} sx={{ minWidth: 200 }}>
          <MenuItem value="">Any sub-job</MenuItem>
          {subs.map((s) => (
            <MenuItem key={s.key} value={s.key} dense>
              {s.jobName} › {s.name}
            </MenuItem>
          ))}
        </TextField>
        <TextField size="small" select label="Type" value={docType} onChange={resetPage(setDocType)} sx={{ minWidth: 150 }}>
          <MenuItem value="">Any type</MenuItem>
          {docTypes.map((t) => (
            <MenuItem key={t.key} value={t.key}>
              {t.label}
            </MenuItem>
          ))}
        </TextField>
        <TextField size="small" select label="Show" value={filter} onChange={resetPage(setFilter)} sx={{ minWidth: 200 }}>
          <MenuItem value="">All items</MenuItem>
          <MenuItem value="curated">Essential or Staff pick</MenuItem>
          <MenuItem value="unplaced">Not on the map</MenuItem>
          <MenuItem value="hidden">Hidden</MenuItem>
          <MenuItem value="dated">Labeled dated</MenuItem>
          <MenuItem value="linkonly">Link-only</MenuItem>
        </TextField>
        <Button
          variant="contained"
          onClick={() => {
            setApplied(q);
            setPage(0);
          }}
        >
          Search
        </Button>
        <Box sx={{ flex: 1 }} />
        <Button variant="outlined" href="/library/admin/resources/new">
          Add a resource
        </Button>
      </Stack>
      {a.error ? <Alert severity="error">{a.error}</Alert> : null}
      {list.error ? <Alert severity="error">{list.error}</Alert> : null}
      {!list.data && !list.error ? <Skeleton variant="rounded" height={300} /> : null}
      {list.data && !list.data.items.length ? (
        <Typography variant="bodyRegular" lightened>
          No items match.
        </Typography>
      ) : null}
      {list.data?.items.length ? (
        <TableContainer>
          <Table size="small">
            <TableHead>
              <TableRow>
                <TableCell>Item</TableCell>
                <TableCell>Score</TableCell>
                <TableCell>Views</TableCell>
                <TableCell>Updated</TableCell>
                <TableCell>Curation</TableCell>
                <TableCell>Pinned in Start here</TableCell>
                <TableCell>Placements</TableCell>
                <TableCell />
              </TableRow>
            </TableHead>
            <TableBody>
              {list.data.items.map((r) => {
                const removeFrom = filterSub && r.placements.some((p) => p.key === filterSub.key) ? filterSub : null;
                return [
                  <TableRow key={r.id} sx={{ opacity: r.hidden ? 0.55 : 1, "& td": { borderBottom: open === r.id ? 0 : undefined } }}>
                    <TableCell sx={{ maxWidth: 360 }}>
                      <Link href={`/library/item/${r.id}`}>
                        <Typography variant="bodySmall">{r.title}</Typography>
                      </Link>{" "}
                      {r.hidden ? <Chip size="small" color="error" variant="outlined" label="hidden" /> : null}{" "}
                      {!r.hasText ? (
                        <Tooltip title="No searchable text">
                          <Chip size="small" variant="outlined" label="thin" />
                        </Tooltip>
                      ) : null}
                    </TableCell>
                    <TableCell>{r.score}</TableCell>
                    <TableCell>{r.views}</TableCell>
                    <TableCell>
                      <Typography variant="bodySmall">{shortDate(r.updatedAt)}</Typography>
                    </TableCell>
                    <TableCell>
                      <TextField size="small" select value={r.curation || ""} onChange={(e) => act.meta(r.id, { curation: e.target.value || null })} sx={{ minWidth: 120 }}>
                        <MenuItem value="">None</MenuItem>
                        <MenuItem value="recommended">Staff pick</MenuItem>
                        <MenuItem value="essential">Essential</MenuItem>
                      </TextField>
                    </TableCell>
                    <TableCell>
                      <Stack direction="row" spacing={0.5}>
                        <TextField
                          size="small"
                          select
                          value={r.pinnedStage || ""}
                          onChange={(e) => act.meta(r.id, { pinnedStage: e.target.value || null, pinnedPosition: e.target.value ? r.pinnedPosition ?? 50 : null })}
                          sx={{ minWidth: 120 }}
                        >
                          <MenuItem value="">Not pinned</MenuItem>
                          {stages.map((s) => (
                            <MenuItem key={s.key} value={s.key}>
                              {s.name}
                            </MenuItem>
                          ))}
                        </TextField>
                        {r.pinnedStage ? (
                          <TextField
                            size="small"
                            type="number"
                            defaultValue={r.pinnedPosition ?? 50}
                            onBlur={(e) => Number(e.target.value) !== r.pinnedPosition && act.meta(r.id, { pinnedPosition: Number(e.target.value) })}
                            sx={{ width: 76 }}
                            inputProps={{ "aria-label": "Position within Start here" }}
                          />
                        ) : null}
                      </Stack>
                    </TableCell>
                    <TableCell sx={{ maxWidth: 240 }}>
                      <Typography variant="bodySmall">
                        {r.placements.map((p, i) => (
                          <span key={p.key}>
                            {i ? "; " : ""}
                            {p.isPrimary ? <b>{p.name}</b> : p.name}
                          </span>
                        ))}
                      </Typography>
                    </TableCell>
                    <TableCell>
                      <Stack direction="row">
                        <Button size="small" onClick={() => setOpen(open === r.id ? null : r.id)}>
                          {open === r.id ? "Close" : "Edit"}
                        </Button>
                        <Button size="small" onClick={() => act.meta(r.id, { hidden: !r.hidden })}>
                          {r.hidden ? "Unhide" : "Hide"}
                        </Button>
                        <Tooltip title={removeFrom ? `Remove from ${removeFrom.name}` : "Pick a sub-job above to remove items from it"}>
                          <span>
                            <IconButton
                              size="small"
                              color="error"
                              disabled={!removeFrom}
                              aria-label="Remove from sub-job"
                              onClick={() =>
                                window.confirm(`Remove "${r.title}" from ${removeFrom.name}? It stays in its other placements.`) &&
                                act.save(`/items/${r.id}/placements`, { placements: withoutSubjob(r.placements, removeFrom.key) }, "put")
                              }
                            >
                              <Icon type="close" size="small" />
                            </IconButton>
                          </span>
                        </Tooltip>
                      </Stack>
                    </TableCell>
                  </TableRow>,
                  <TableRow key={`${r.id}-edit`}>
                    <TableCell colSpan={8} sx={{ p: open === r.id ? 1 : 0, borderBottom: open === r.id ? undefined : 0 }}>
                      <Collapse in={open === r.id} unmountOnExit>
                        <RowEditor r={r} subs={subs} docTypes={docTypes} regions={regions} act={act} />
                      </Collapse>
                    </TableCell>
                  </TableRow>,
                ];
              })}
            </TableBody>
          </Table>
        </TableContainer>
      ) : null}
      <Stack direction="row" spacing={1} alignItems="center">
        <Button size="small" disabled={page === 0} onClick={() => setPage(page - 1)}>
          Previous
        </Button>
        <Typography variant="bodySmall" lightened>
          Page {page + 1}
        </Typography>
        <Button size="small" disabled={(list.data?.items.length || 0) < 50} onClick={() => setPage(page + 1)}>
          Next
        </Button>
      </Stack>
    </StaffPage>
  );
};

export async function getServerSideProps({ locale }) {
  return { props: { ...(await serverSideTranslations(locale, ["common"])) } };
}

export default Curation;

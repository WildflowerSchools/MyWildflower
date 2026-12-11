// Staff review list: every published resource, longest unreviewed first, with reader flags, the steward
// picker and "Mark reviewed". Nothing is scheduled; staff work the list when they choose to.
import { useEffect, useState } from "react";
import { Stack, Alert, Skeleton, Button, Chip, Select, MenuItem, FormControlLabel, Checkbox, Table, TableHead, TableBody, TableRow, TableCell, TableContainer } from "@mui/material";
import { serverSideTranslations } from "next-i18next/serverSideTranslations";
import { Typography, Link } from "@ui";
import StaffPage, { ChoiceRow } from "@components/library/StaffPage";
import { useLibraryAccess } from "@components/library/LibraryPage";
import { fullDate } from "@lib/library";
import { libraryRequest } from "@lib/library";
import { age } from "@lib/libraryStaff";

const call = (p, method = "GET", b) => libraryRequest(`/admin/review${p}`, method === "GET" ? {} : { method, body: JSON.stringify(b ?? {}) });

const Review = () => {
  const { ready } = useLibraryAccess();
  const [data, setData] = useState(null);
  const [error, setError] = useState(null);
  const [mine, setMine] = useState("all");
  const [flagged, setFlagged] = useState(false);
  const [shown, setShown] = useState(100);
  const [busy, setBusy] = useState(null);
  const load = () => call("").then(setData).catch((e) => setError(e.message));
  useEffect(() => {
    if (ready) load();
  }, [ready]);
  const act = async (id, fn) => {
    setBusy(id);
    setError(null);
    try {
      await fn();
      await load();
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(null);
    }
  };
  const all = data?.items || [];
  const rows = all.filter((r) => (mine === "all" || r.mine) && (!flagged || r.flags > 0));
  return (
    <StaffPage
      section="review"
      title="Review list"
      blurb="Every published resource, the longest unreviewed first. Open one, fix what needs fixing, then mark it reviewed. Where the author has left Wildflower, choose a steward: the page then reads “Originally created by …; stewarded by …”. A reader's flag stays on a resource until it is marked reviewed."
    >
      <Stack direction="row" spacing={2} alignItems="center" flexWrap="wrap" useFlexGap>
        <ChoiceRow
          label="Whose"
          value={mine}
          onChange={setMine}
          options={[
            ["all", `All resources (${all.length})`],
            ["mine", `Mine (${all.filter((r) => r.mine).length})`],
          ]}
        />
        <FormControlLabel
          control={<Checkbox size="small" checked={flagged} onChange={(e) => setFlagged(e.target.checked)} />}
          label={<Typography variant="bodySmall">Flagged only ({all.filter((r) => r.flags > 0).length})</Typography>}
        />
      </Stack>
      {error ? <Alert severity="error">{error}</Alert> : null}
      {!data && !error ? <Skeleton variant="rounded" height={240} /> : null}
      {data ? (
        <TableContainer>
          <Table size="small">
            <TableHead>
              <TableRow>
                <TableCell>Resource</TableCell>
                <TableCell>Author</TableCell>
                <TableCell>Steward</TableCell>
                <TableCell>Updated</TableCell>
                <TableCell>Last reviewed</TableCell>
                <TableCell />
              </TableRow>
            </TableHead>
            <TableBody>
              {rows.slice(0, shown).map((r) => (
                <TableRow key={r.id}>
                  <TableCell sx={{ maxWidth: 380 }}>
                    <Link href={`/library/item/${r.id}`}>
                      <Typography variant="bodySmall">{r.title}</Typography>
                    </Link>{" "}
                    {r.flags ? <Chip size="small" color="warning" label={`Flagged${r.flags > 1 ? ` ×${r.flags}` : ""}`} /> : null}{" "}
                    {r.hidden ? <Chip size="small" label="Hidden" /> : null}
                    {r.flagNote ? (
                      <Typography variant="bodySmall" lightened sx={{ display: "block" }}>
                        “{r.flagNote}”
                      </Typography>
                    ) : null}
                    {r.place ? (
                      <Typography variant="bodySmall" lightened sx={{ display: "block" }}>
                        {r.place}
                      </Typography>
                    ) : null}
                  </TableCell>
                  <TableCell>
                    <Typography variant="bodySmall">{r.author || "—"}</Typography>
                  </TableCell>
                  <TableCell>
                    <Select
                      size="small"
                      value={r.stewardId || ""}
                      displayEmpty
                      disabled={busy === r.id}
                      onChange={(e) => act(r.id, () => call(`/${r.id}/steward`, "POST", { userId: e.target.value || null }))}
                      inputProps={{ "aria-label": `Steward for ${r.title}` }}
                      sx={{ minWidth: 140 }}
                    >
                      <MenuItem value="">None</MenuItem>
                      {data.people.map((p) => (
                        <MenuItem key={p.id} value={p.id} dense>
                          {p.name}
                        </MenuItem>
                      ))}
                    </Select>
                  </TableCell>
                  <TableCell>
                    <Typography variant="bodySmall">{r.updatedAt ? fullDate(r.updatedAt) : "—"}</Typography>
                  </TableCell>
                  <TableCell>
                    {r.reviewedAt ? (
                      <>
                        <Typography variant="bodySmall" title={fullDate(r.reviewedAt)}>
                          {age(r.reviewedAt)}
                        </Typography>
                        <Typography variant="bodySmall" lightened sx={{ display: "block" }}>
                          {r.reviewedBy?.replace(/\s*<[^>]*>$/, "")}
                        </Typography>
                      </>
                    ) : (
                      <Chip size="small" color="warning" variant="outlined" label="Never" />
                    )}
                  </TableCell>
                  <TableCell>
                    <Button size="small" disabled={busy === r.id} onClick={() => act(r.id, () => call(`/${r.id}/reviewed`, "POST"))}>
                      Mark reviewed
                    </Button>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </TableContainer>
      ) : null}
      {rows.length > shown ? (
        <Button onClick={() => setShown(shown + 200)} sx={{ alignSelf: "flex-start" }}>
          Show more ({rows.length - shown} left)
        </Button>
      ) : null}
    </StaffPage>
  );
};

export async function getServerSideProps({ locale }) {
  return { props: { ...(await serverSideTranslations(locale, ["common"])) } };
}

export default Review;

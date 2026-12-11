// Staff queue: items the classifier flagged as dated after a re-index. Nothing is hidden until a person
// decides: keep, label as dated (searchable, out of Start here and Most used), or hide from readers.
import { useEffect, useState } from "react";
import { Stack, Alert, Skeleton, Button, Chip, Table, TableHead, TableBody, TableRow, TableCell, TableContainer } from "@mui/material";
import { serverSideTranslations } from "next-i18next/serverSideTranslations";
import { Typography, Link } from "@ui";
import StaffPage, { ChoiceRow } from "@components/library/StaffPage";
import { useLibraryAccess } from "@components/library/LibraryPage";
import { fullDate, shortDate } from "@lib/library";
import { staffApi } from "@lib/libraryStaff";

const Retirement = () => {
  const { ready } = useLibraryAccess();
  const [status, setStatus] = useState("pending");
  const [data, setData] = useState(null);
  const [error, setError] = useState(null);
  const load = () => staffApi.get(`/retirement-queue?status=${status}`).then(setData).catch((e) => setError(e.message));
  useEffect(() => {
    if (!ready) return;
    setData(null);
    load();
  }, [ready, status]);
  const decide = async (id, decision) => {
    setError(null);
    try {
      await staffApi.post(`/retirement-queue/${id}`, { decision });
      await load();
    } catch (e) {
      setError(e.message);
    }
  };
  return (
    <StaffPage
      section="retirement"
      title="Dated items"
      blurb="Items the classifier flagged as dated arrive here after each re-index. Nothing is hidden until a person decides. Keep leaves it as is. Label as dated keeps it searchable with a visible year label and drops it from Start here and Most used. Hide removes it from readers' views (staff still see it)."
    >
      <ChoiceRow
        label="Status"
        value={status}
        onChange={setStatus}
        options={[
          ["pending", "Awaiting decision"],
          ["keep", "Kept"],
          ["dated", "Labeled dated"],
          ["hidden", "Hidden"],
        ]}
      />
      {error ? <Alert severity="error">{error}</Alert> : null}
      {!data && !error ? <Skeleton variant="rounded" height={160} /> : null}
      {data && !data.items.length ? (
        <Typography variant="bodyRegular" lightened>
          Nothing here.
        </Typography>
      ) : null}
      {data?.items.length ? (
        <TableContainer>
          <Table size="small">
            <TableHead>
              <TableRow>
                <TableCell>Item</TableCell>
                <TableCell>Updated</TableCell>
                <TableCell>Views</TableCell>
                <TableCell>Why flagged</TableCell>
                <TableCell>{status === "pending" ? "Decision" : "Decided by"}</TableCell>
              </TableRow>
            </TableHead>
            <TableBody>
              {data.items.map((r) => (
                <TableRow key={r.id}>
                  <TableCell>
                    <Link href={`/library/item/${r.id}`}>
                      <Typography variant="bodySmall">{r.title}</Typography>
                    </Link>{" "}
                    {r.dated ? <Chip size="small" color="warning" variant="outlined" label={r.dated} /> : null}
                  </TableCell>
                  <TableCell>
                    <Typography variant="bodySmall">{shortDate(r.updatedAt)}</Typography>
                  </TableCell>
                  <TableCell>
                    <Typography variant="bodySmall">{r.views}</Typography>
                  </TableCell>
                  <TableCell sx={{ maxWidth: 420 }}>
                    <Typography variant="bodySmall">{r.reason}</Typography>
                  </TableCell>
                  <TableCell>
                    {status === "pending" ? (
                      <Stack direction="row" spacing={0.5}>
                        <Button size="small" onClick={() => decide(r.id, "keep")}>
                          Keep
                        </Button>
                        <Button size="small" onClick={() => decide(r.id, "dated")}>
                          Label as dated
                        </Button>
                        <Button size="small" color="error" onClick={() => decide(r.id, "hidden")}>
                          Hide
                        </Button>
                      </Stack>
                    ) : (
                      <Stack>
                        <Typography variant="bodySmall" lightened>
                          {r.reviewedBy} · {fullDate(r.reviewedAt)}
                        </Typography>
                        <Button size="small" sx={{ alignSelf: "flex-start" }} onClick={() => decide(r.id, status === "keep" ? "dated" : "keep")}>
                          {status === "keep" ? "Label as dated instead" : "Keep instead"}
                        </Button>
                      </Stack>
                    )}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </TableContainer>
      ) : null}
    </StaffPage>
  );
};

export async function getServerSideProps({ locale }) {
  return { props: { ...(await serverSideTranslations(locale, ["common"])) } };
}

export default Retirement;

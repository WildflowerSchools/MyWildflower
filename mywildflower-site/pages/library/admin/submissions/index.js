// Staff log of every draft submitted for feedback: who sent it, the kind and version, verdict and cost.
import { useEffect, useState } from "react";
import { Stack, Alert, Skeleton, Button, Chip, Table, TableHead, TableBody, TableRow, TableCell, TableContainer } from "@mui/material";
import { serverSideTranslations } from "next-i18next/serverSideTranslations";
import { Typography, Link } from "@ui";
import StaffPage from "@components/library/StaffPage";
import { useLibraryAccess } from "@components/library/LibraryPage";
import { verdictColor } from "@components/library/Markdown";
import { fullDate } from "@lib/library";
import { staffApi } from "@lib/libraryStaff";

const Submissions = () => {
  const { ready } = useLibraryAccess();
  const [page, setPage] = useState(0);
  const [data, setData] = useState(null);
  const [error, setError] = useState(null);
  useEffect(() => {
    if (!ready) return;
    setData(null);
    staffApi.get(`/submissions?page=${page}`).then(setData).catch((e) => setError(e.message));
  }, [ready, page]);
  return (
    <StaffPage
      section="submissions"
      title="AI draft reviews"
      blurb="Every draft sent for AI feedback, with who sent it and the model that reviewed it. Use it to follow up with teams and to see where review prompts need tuning. Contributed drafts are ones the writer offered as examples."
    >
      {error ? <Alert severity="error">{error}</Alert> : null}
      {!data && !error ? <Skeleton variant="rounded" height={240} /> : null}
      {data ? (
        <TableContainer>
          <Table size="small">
            <TableHead>
              <TableRow>
                <TableCell>When</TableCell>
                <TableCell>Who</TableCell>
                <TableCell>Kind</TableCell>
                <TableCell>Draft</TableCell>
                <TableCell>Verdict</TableCell>
                <TableCell>Model</TableCell>
                <TableCell>Cost</TableCell>
              </TableRow>
            </TableHead>
            <TableBody>
              {data.submissions.map((r) => (
                <TableRow key={r.id}>
                  <TableCell>
                    <Typography variant="bodySmall">{fullDate(r.createdAt)}</Typography>
                  </TableCell>
                  <TableCell>
                    <Typography variant="bodySmall">{r.userName}</Typography>
                    <Typography variant="bodySmall" lightened sx={{ display: "block" }}>
                      {r.userEmail}
                    </Typography>
                  </TableCell>
                  <TableCell>
                    <Typography variant="bodySmall">
                      {r.typeName} v{r.typeVersion}
                    </Typography>{" "}
                    {r.source === "test" ? <Chip size="small" label="test" /> : null}
                  </TableCell>
                  <TableCell>
                    <Link href={`/library/admin/submissions/${r.id}`}>
                      <Typography variant="bodySmall">{r.title || "Untitled"}</Typography>
                    </Link>
                    <Typography variant="bodySmall" lightened>
                      {" "}
                      ({(r.charCount || 0).toLocaleString()} chars)
                    </Typography>{" "}
                    {r.contributed ? <Chip size="small" variant="outlined" label="contributed" /> : null}
                  </TableCell>
                  <TableCell>{r.verdict ? <Chip size="small" color={verdictColor(r.verdict)} label={r.verdict} /> : <Chip size="small" label={r.status} />}</TableCell>
                  <TableCell>
                    <Typography variant="bodySmall">{r.model || ""}</Typography>
                  </TableCell>
                  <TableCell>
                    <Typography variant="bodySmall">{r.costUsd ? `$${Number(r.costUsd).toFixed(3)}` : ""}</Typography>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </TableContainer>
      ) : null}
      <Stack direction="row" spacing={2} alignItems="center">
        <Button size="small" disabled={page === 0} onClick={() => setPage(page - 1)}>
          Previous
        </Button>
        <Typography variant="bodySmall">Page {page + 1}</Typography>
        <Button size="small" disabled={!data || data.submissions.length < 50} onClick={() => setPage(page + 1)}>
          Next
        </Button>
      </Stack>
    </StaffPage>
  );
};

export async function getServerSideProps({ locale }) {
  return { props: { ...(await serverSideTranslations(locale, ["common"])) } };
}

export default Submissions;

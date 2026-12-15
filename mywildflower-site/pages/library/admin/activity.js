// Staff activity: recent searches, Ask questions (and whether the Library covered them), staff changes,
// and the people who have used the Library.
import { Stack, Alert, Skeleton, Box, Chip, Table, TableHead, TableBody, TableRow, TableCell, TableContainer } from "@mui/material";
import { serverSideTranslations } from "next-i18next/serverSideTranslations";
import { Card, Typography } from "@ui";
import StaffPage from "@components/library/StaffPage";
import { useLibraryAccess } from "@components/library/LibraryPage";
import { useStaffGet } from "@components/library/StaffKit";
import { fullDate } from "@lib/library";

const List = ({ title, children, note }) => (
  <Card>
    <Stack spacing={1}>
      <Typography variant="h4" bold>
        {title}
      </Typography>
      <Stack component="ul" spacing={0.5} sx={{ m: 0, pl: 2.5, maxHeight: 420, overflow: "auto" }}>
        {children}
      </Stack>
      {note ? (
        <Typography variant="bodySmall" lightened>
          {note}
        </Typography>
      ) : null}
    </Stack>
  </Card>
);

const Activity = () => {
  const { ready } = useLibraryAccess();
  const q = useStaffGet(ready, "/activity");
  const users = useStaffGet(ready, "/users");
  const d = q.data;
  return (
    <StaffPage section="activity" title="Activity">
      {q.error ? <Alert severity="error">{q.error}</Alert> : null}
      {!d && !q.error ? <Skeleton variant="rounded" height={300} /> : null}
      {d ? (
        <Box sx={{ display: "grid", gap: 2, gridTemplateColumns: { xs: "1fr", md: "1fr 1fr" } }}>
          <List title="Recent searches">
            {d.searches.map((s, i) => (
              <li key={i}>
                <Typography variant="bodySmall">
                  {s.query}{" "}
                  <Typography component="span" variant="bodySmall" lightened>
                    · {s.mode} · {s.resultCount} results · {fullDate(s.createdAt)}
                  </Typography>
                </Typography>
              </li>
            ))}
          </List>
          <List title="Recent questions" note={'Questions marked "not covered" are the best signal for what the Library is missing.'}>
            {d.chats.map((c, i) => (
              <li key={i}>
                <Typography variant="bodySmall">
                  {c.question} <Chip size="small" color={c.covered === false ? "warning" : "success"} variant="outlined" label={c.covered === false ? "not covered" : "answered"} />{" "}
                  <Typography component="span" variant="bodySmall" lightened>
                    · {fullDate(c.createdAt)}
                    {c.model ? ` · ${c.model}` : ""}
                  </Typography>
                </Typography>
              </li>
            ))}
          </List>
          <List title="Staff changes">
            {d.audits.map((a, i) => (
              <li key={i}>
                <Typography variant="bodySmall">
                  {a.action}{" "}
                  <Typography component="span" variant="bodySmall" lightened>
                    {a.target} · {a.actor} · {fullDate(a.createdAt)}
                  </Typography>
                </Typography>
              </li>
            ))}
          </List>
          <Card>
            <Stack spacing={1}>
              <Typography variant="h4" bold>
                People ({users.data?.users.length ?? 0})
              </Typography>
              <TableContainer sx={{ maxHeight: 420 }}>
                <Table size="small" stickyHeader>
                  <TableHead>
                    <TableRow>
                      <TableCell>Name</TableCell>
                      <TableCell>Role</TableCell>
                      <TableCell>Stage</TableCell>
                      <TableCell>Last visit</TableCell>
                    </TableRow>
                  </TableHead>
                  <TableBody>
                    {(users.data?.users || []).map((u) => (
                      <TableRow key={u.id}>
                        <TableCell>
                          <Typography variant="bodySmall">{u.name}</Typography>
                          <Typography variant="bodySmall" lightened>
                            {u.email}
                          </Typography>
                        </TableCell>
                        <TableCell>
                          <Typography variant="bodySmall">{u.role}</Typography>
                        </TableCell>
                        <TableCell>
                          <Typography variant="bodySmall">{u.stage || ""}</Typography>
                        </TableCell>
                        <TableCell>
                          <Typography variant="bodySmall">{fullDate(u.lastLoginAt)}</Typography>
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </TableContainer>
            </Stack>
          </Card>
        </Box>
      ) : null}
    </StaffPage>
  );
};

export async function getServerSideProps({ locale }) {
  return { props: { ...(await serverSideTranslations(locale, ["common"])) } };
}

export default Activity;

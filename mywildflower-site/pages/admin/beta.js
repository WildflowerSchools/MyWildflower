// Beta access: new parts of MyWildflower ship turned off. Administrators turn each one on for named
// people (testers) and then for everyone, and can turn it off again at any time without a republish.
import { useEffect, useState, useCallback } from "react";
import {
  Card,
  Stack,
  Button,
  TextField,
  Switch,
  FormControlLabel,
  List,
  ListItem,
  ListItemText,
  IconButton,
  Alert,
  Skeleton,
  Divider,
} from "@mui/material";
import { serverSideTranslations } from "next-i18next/serverSideTranslations";
import { PageContainer, Typography, Icon } from "@ui";
import { useUserContext } from "@lib/useUserContext";
import useAuth from "@lib/utils/useAuth";
import { featuresApi } from "@lib/features";

const personName = (m) =>
  [m.firstName, m.lastName].filter(Boolean).join(" ") || m.email;

const FlagCard = ({ flag, onChange, setError }) => {
  const [email, setEmail] = useState("");
  const [busy, setBusy] = useState(false);

  const run = async (fn) => {
    setBusy(true);
    setError(null);
    try {
      onChange((await fn()).flags);
      return true;
    } catch (e) {
      setError(e.message);
      return false;
    } finally {
      setBusy(false);
    }
  };

  const toggleEveryone = (on) => {
    const msg = on
      ? `Turn "${flag.name}" on for everyone in MyWildflower?`
      : `Turn "${flag.name}" off for everyone? People on the tester list below keep it.`;
    if (window.confirm(msg)) run(() => featuresApi.setEveryone(flag.key, on));
  };

  const add = async (e) => {
    e.preventDefault();
    if (!email.trim()) return;
    if (await run(() => featuresApi.addMember(flag.key, email.trim()))) setEmail("");
  };

  return (
    <Card variant="outlined" sx={{ p: 3 }}>
      <Stack spacing={2}>
        <Stack direction={{ xs: "column", md: "row" }} justifyContent="space-between" spacing={2}>
          <Stack spacing={0.5}>
            <Typography variant="bodyLarge" bold>
              {flag.name}
            </Typography>
            {flag.description ? (
              <Typography variant="bodyRegular" lightened>
                {flag.description}
              </Typography>
            ) : null}
          </Stack>
          <FormControlLabel
            control={
              <Switch
                checked={flag.enabledForEveryone}
                disabled={busy}
                onChange={(e) => toggleEveryone(e.target.checked)}
              />
            }
            label={flag.enabledForEveryone ? "On for everyone" : "Testers only"}
          />
        </Stack>
        <Divider />
        <Typography variant="bodyRegular" bold>
          Testers ({flag.members.length})
        </Typography>
        {flag.members.length ? (
          <List dense disablePadding>
            {flag.members.map((m) => (
              <ListItem
                key={m.id}
                disableGutters
                secondaryAction={
                  <IconButton
                    edge="end"
                    aria-label={`Remove ${personName(m)}`}
                    disabled={busy}
                    onClick={() => run(() => featuresApi.removeMember(flag.key, m.id))}
                  >
                    <Icon type="close" size="small" />
                  </IconButton>
                }
              >
                <ListItemText primary={personName(m)} secondary={m.email} />
              </ListItem>
            ))}
          </List>
        ) : (
          <Typography variant="bodyRegular" lightened>
            Nobody yet.
          </Typography>
        )}
        <Stack component="form" direction="row" spacing={2} onSubmit={add}>
          <TextField
            size="small"
            type="email"
            label="Add a tester by MyWildflower email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            sx={{ flexGrow: 1, maxWidth: 420 }}
          />
          <Button type="submit" variant="contained" disabled={busy || !email.trim()}>
            Add
          </Button>
        </Stack>
      </Stack>
    </Card>
  );
};

const AdminBeta = () => {
  const { currentUser } = useUserContext();
  useAuth(!currentUser?.attributes?.isAdmin && "/network");

  const [flags, setFlags] = useState(null);
  const [error, setError] = useState(null);

  const load = useCallback(async () => {
    setError(null);
    try {
      setFlags((await featuresApi.list()).flags);
    } catch (e) {
      setError(e.message);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  return (
    <PageContainer isAdmin title="Beta access">
      <Stack spacing={4}>
        <Stack spacing={1}>
          <Typography variant="h3" bold>
            Beta access
          </Typography>
          <Typography variant="bodyRegular" lightened>
            New parts of MyWildflower arrive turned off. Turn one on for testers first, then for everyone.
            People see a change the next time they load the app.
          </Typography>
        </Stack>
        {error ? <Alert severity="error">{error}</Alert> : null}
        {flags === null && !error ? (
          <Skeleton variant="rounded" height={160} />
        ) : (
          (flags || []).map((f) => (
            <FlagCard key={f.key} flag={f} onChange={setFlags} setError={setError} />
          ))
        )}
      </Stack>
    </PageContainer>
  );
};

export async function getServerSideProps({ locale }) {
  return {
    props: {
      ...(await serverSideTranslations(locale, ["common"])),
    },
  };
}

export default AdminBeta;

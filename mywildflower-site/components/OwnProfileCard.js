// Your own demographic answers and home address, kept in Field Guide, to see and change on your own profile. Your home
// address and household income are private (only you see them); the other answers show in the directory. Field Guide
// checks that it's you (by the primary email it has for you) before it answers.
import { useCallback, useEffect, useState } from "react";
import { Alert, Box, Checkbox, Chip, FormControlLabel, MenuItem, Skeleton, TextField } from "@mui/material";
import { Card, Stack, Typography, Button } from "@ui";
import { hostRequest } from "@lib/appFeedback";

const DECLINED = "Prefer not to respond";
const api = {
  get: () => hostRequest("/api/directory/own-profile"),
  save: (body) => hostRequest("/api/directory/own-profile", { method: "PATCH", body: JSON.stringify(body) }),
};
const shown = (v) => {
  const list = Array.isArray(v) ? v : v == null || v === "" ? [] : [v];
  return list.map((x) => (x === DECLINED ? "Declined to answer" : x));
};

export default function OwnProfileCard() {
  const [data, setData] = useState(null);
  const [error, setError] = useState(null);
  const [form, setForm] = useState(null); // { homeAddress, answers: { key: string[] } }
  const [busy, setBusy] = useState(false);
  const load = useCallback(() => api.get().then(setData).catch((e) => setError(e.message)), []);
  useEffect(() => { load(); }, [load]);

  if (error && !data) return <Alert severity="warning">{error}</Alert>;
  if (!data) return <Skeleton variant="rounded" height={120} />;
  if (!data.connected || !data.found) return null;

  const edit = () => setForm({
    homeAddress: data.homeAddress || "",
    answers: Object.fromEntries(data.demographics.map((d) => [d.key, Array.isArray(d.value) ? d.value : d.value ? [d.value] : []])),
  });
  const save = async () => {
    setBusy(true); setError(null);
    try {
      const answers = {};
      for (const d of data.demographics) {
        const next = form.answers[d.key] || [];
        const before = Array.isArray(d.value) ? d.value : d.value ? [d.value] : [];
        if (!next.length || JSON.stringify([...next].sort()) === JSON.stringify([...before].sort())) continue;
        answers[d.key] = next.length === 1 && next[0] === DECLINED ? { declined: true } : { values: next.filter((x) => x !== DECLINED) };
      }
      const body = {};
      if (Object.keys(answers).length) body.answers = answers;
      if ((form.homeAddress.trim() || null) !== (data.homeAddress || null)) body.homeAddress = form.homeAddress.trim() || null;
      setData(await api.save(body)); setForm(null);
    } catch (e) { setError(e.message); } finally { setBusy(false); }
  };
  const setAnswer = (key, value) => setForm((f) => ({ ...f, answers: { ...f.answers, [key]: value } }));

  return (
    <Card>
      <Stack spacing={4}>
        <Stack spacing={1}>
          <Typography variant="bodyLarge" bold>About you</Typography>
          <Typography variant="bodySmall" lightened>
            Kept in Wildflower's records. Only you see your home address and household income. Your other answers show on your profile in the directory.
          </Typography>
        </Stack>
        {error ? <Alert severity="error">{error}</Alert> : null}
        {!form ? (
          <>
            <Stack spacing={1}>
              <Typography variant="bodySmall" lightened uppercase bold>Home address (only you see this)</Typography>
              <Typography variant="bodyRegular">{data.homeAddress || "Not given"}</Typography>
            </Stack>
            {data.demographics.map((d) => (
              <Stack spacing={1} key={d.key}>
                <Typography variant="bodySmall" lightened uppercase bold>{d.label}{d.key === "householdIncome" ? " (only you see this)" : ""}</Typography>
                {shown(d.value).length
                  ? <Box sx={{ display: "flex", flexWrap: "wrap", gap: 1 }}>{shown(d.value).map((v) => <Chip key={v} label={v} size="small" />)}</Box>
                  : <Typography variant="bodyRegular" lightened>Not answered</Typography>}
              </Stack>
            ))}
            <Box><Button small onClick={edit}>Edit</Button></Box>
          </>
        ) : (
          <>
            <TextField label="Home address" multiline minRows={2} value={form.homeAddress} onChange={(e) => setForm({ ...form, homeAddress: e.target.value })} />
            {data.demographics.map((d) => (
              d.multiple ? (
                <Stack spacing={0} key={d.key}>
                  <Typography variant="bodySmall" lightened uppercase bold>{d.label}</Typography>
                  {[...d.options, DECLINED].map((o) => {
                    const on = (form.answers[d.key] || []).includes(o);
                    return (
                      <FormControlLabel key={o} label={o === DECLINED ? "I'd rather not say" : o} control={<Checkbox size="small" checked={on} onChange={() => {
                        const cur = (form.answers[d.key] || []).filter((x) => x !== o);
                        setAnswer(d.key, on ? cur : o === DECLINED ? [DECLINED] : [...cur.filter((x) => x !== DECLINED), o]);
                      }} />} />
                    );
                  })}
                </Stack>
              ) : (
                <TextField key={d.key} select label={d.label} value={(form.answers[d.key] || [])[0] || ""} onChange={(e) => setAnswer(d.key, e.target.value ? [e.target.value] : [])}>
                  <MenuItem value="">Not answered</MenuItem>
                  {d.options.map((o) => <MenuItem key={o} value={o}>{o}</MenuItem>)}
                  <MenuItem value={DECLINED}>I'd rather not say</MenuItem>
                </TextField>
              )
            ))}
            <Typography variant="bodySmall" lightened>Clearing an answer here leaves it as it is. To take one back, choose "I'd rather not say".</Typography>
            <Stack direction="row" spacing={2}>
              <Button small disabled={busy} onClick={save}>{busy ? "Saving…" : "Save"}</Button>
              <Button small variant="text" disabled={busy} onClick={() => { setForm(null); setError(null); }}>Cancel</Button>
            </Stack>
          </>
        )}
      </Stack>
    </Card>
  );
}

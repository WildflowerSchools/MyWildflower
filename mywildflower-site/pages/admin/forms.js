// For the support team: every school's submitted forms (the Startup Journey surveys and request forms), newest first.
// Request forms also opened a Support@ request, linked from each row.
import { useEffect, useState } from "react";
import { serverSideTranslations } from "next-i18next/serverSideTranslations";
import { Alert, Box, Chip, MenuItem, Skeleton, TextField } from "@mui/material";
import { PageContainer, Card, Stack, Typography, Link } from "@ui";
import useAuth from "@lib/utils/useAuth";
import { formsApi } from "@lib/forms";

const when = (t) => (t ? new Date(t).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" }) : "");
const show = (v) => (Array.isArray(v) ? v.map((x) => (typeof x === "object" ? [x.name, x.email].filter(Boolean).join(", ") : x)).join("; ")
  : v && typeof v === "object" ? Object.entries(v).map(([k, x]) => `${k}: ${x}`).join("\n") : v === "yes" ? "Yes" : v === "no" ? "No" : String(v));

export default function TeamForms() {
  useAuth("/login");
  const [form, setForm] = useState("");
  const [d, setD] = useState(null);
  const [error, setError] = useState(null);
  const [open, setOpen] = useState(null);
  const [defs, setDefs] = useState({});
  useEffect(() => { setD(null); formsApi.team(form).then(setD, (e) => setError(e.message)); }, [form]);
  useEffect(() => { formsApi.catalog().then((r) => setDefs(Object.fromEntries(r.forms.map((f) => [f.key, f]))), () => {}); }, []);

  return (
    <PageContainer title="Forms">
      <Stack spacing={3}>
        <Stack direction="row" justifyContent="space-between" alignItems="center">
          <Typography variant="h3" bold>Forms from schools</Typography>
          <TextField select size="small" label="Form" value={form} onChange={(e) => setForm(e.target.value)} sx={{ minWidth: 280 }}>
            <MenuItem value="">All forms</MenuItem>
            {Object.values(defs).map((f) => <MenuItem key={f.key} value={f.key}>{f.title}</MenuItem>)}
          </TextField>
        </Stack>
        {error ? <Alert severity="error">{error}</Alert> : null}
        {!d ? <Skeleton height={300} /> : !d.responses.length ? <Typography variant="bodySmall" lightened>Nothing sent yet.</Typography> : d.responses.map((r) => (
          <Card key={r.id} size="small" sx={{ p: 2 }}>
            <Stack spacing={1}>
              <Stack direction="row" spacing={1} alignItems="center" flexWrap="wrap" useFlexGap sx={{ cursor: "pointer" }} onClick={() => setOpen(open === r.id ? null : r.id)}>
                <Chip size="small" variant="outlined" label={defs[r.formKey]?.title || r.formKey} />
                <Typography variant="bodyRegular" bold>{r.schoolName || r.schoolKey}</Typography>
                <Typography variant="bodySmall" lightened>{r.byName || r.byEmail} · {when(r.submittedAt)}</Typography>
                {r.supportRequestId ? <Link href={`/admin/support?id=${r.supportRequestId}`}><Typography variant="bodySmall">Support@ request</Typography></Link> : null}
                {r.formKey === "membership_request" ? <Link href={`/school/${encodeURIComponent(r.schoolKey)}/documents?from=${r.id}#agreements`} onClick={(e) => e.stopPropagation()}><Typography variant="bodySmall" bold>Send the agreement</Typography></Link> : null}
              </Stack>
              {open === r.id ? (
                <Box component="dl" sx={{ m: 0 }}>
                  {Object.entries(r.answers).map(([k, v]) => (
                    <Box key={k} sx={{ mb: 1 }}>
                      <Typography variant="bodySmall" lightened>{defs[r.formKey]?.fields?.find?.((f) => f.key === k)?.label || k}</Typography>
                      <Typography variant="bodySmall" sx={{ whiteSpace: "pre-wrap" }}>{show(v)}</Typography>
                    </Box>
                  ))}
                </Box>
              ) : null}
            </Stack>
          </Card>
        ))}
      </Stack>
    </PageContainer>
  );
}

export async function getServerSideProps({ locale }) {
  return { props: { ...(await serverSideTranslations(locale, ["common"])) } };
}

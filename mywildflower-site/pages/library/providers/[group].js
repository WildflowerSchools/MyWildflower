// A list of providers in Wisdom: /library/providers/coaches, /consultants or /vendors. Filter by service and state.
import { useEffect, useMemo, useState } from "react";
import { useRouter } from "next/router";
import { Stack, Skeleton, Alert, MenuItem, Select, TextField } from "@mui/material";
import { serverSideTranslations } from "next-i18next/serverSideTranslations";
import { Typography } from "@ui";
import LibraryPage, { useLibraryAccess } from "@components/library/LibraryPage";
import { ProviderSummary } from "@components/library/ProviderCard";
import { providersApi } from "@lib/providers";
import { rememberedState } from "@lib/stateCards";

export default function ProvidersPage() {
  const router = useRouter();
  const { ready } = useLibraryAccess();
  const group = typeof router.query.group === "string" ? router.query.group : null;
  const [data, setData] = useState(null);
  const [error, setError] = useState(null);
  const [service, setService] = useState("");
  const [state, setState] = useState("");
  const [words, setWords] = useState("");
  useEffect(() => setState(rememberedState() || ""), []);
  useEffect(() => {
    if (ready)
      providersApi
        .list()
        .then(setData)
        .catch((e) => setError(e.message));
  }, [ready]);
  const g = data?.groups?.find((x) => x.key === group);
  const inGroup = useMemo(() => (data?.providers || []).filter((p) => p.groups.includes(group)), [data, group]);
  const services = useMemo(() => {
    const seen = new Map();
    for (const p of inGroup) for (const s of p.services) if (s.current) seen.set(s.service, s.label);
    return [...seen.entries()].sort((a, b) => a[1].localeCompare(b[1]));
  }, [inGroup]);
  const states = useMemo(() => [...new Set(inGroup.flatMap((p) => p.servesStates || []))].sort(), [inGroup]);
  const shown = inGroup.filter((p) => {
    if (service && !p.services.some((s) => s.current && s.service === service)) return false;
    if (state && p.servesStates?.length && !p.servesStates.includes(state)) return false;
    if (words) {
      const text = [p.name, p.headline, p.about, p.livedExperience, ...p.services.map((s) => `${s.label} ${s.detail || ""}`)].join(" ").toLowerCase();
      if (!words.toLowerCase().split(/\s+/).filter(Boolean).every((w) => text.includes(w))) return false;
    }
    return true;
  });
  return (
    <LibraryPage heading={g?.title || "Providers"} intro={g?.description}>
      <Stack spacing={2}>
        {error ? <Alert severity="error">{error}</Alert> : null}
        {!data && !error ? <Skeleton variant="rounded" height={300} /> : null}
        {data && !g ? <Alert severity="info">There is no list by that name.</Alert> : null}
        {g ? (
          <>
            <Stack direction="row" spacing={1.5} flexWrap="wrap" useFlexGap alignItems="center">
              <TextField size="small" placeholder="Search these" value={words} onChange={(e) => setWords(e.target.value)} />
              <Select size="small" displayEmpty value={service} onChange={(e) => setService(e.target.value)}>
                <MenuItem value="">Every service</MenuItem>
                {services.map(([key, label]) => (
                  <MenuItem key={key} value={key}>
                    {label}
                  </MenuItem>
                ))}
              </Select>
              <Select size="small" displayEmpty value={state} onChange={(e) => setState(e.target.value)}>
                <MenuItem value="">Any state</MenuItem>
                {states.map((s) => (
                  <MenuItem key={s} value={s}>
                    {s}
                  </MenuItem>
                ))}
              </Select>
              <Typography variant="bodySmall" lightened>
                {shown.length} of {inGroup.length}
              </Typography>
            </Stack>
            <Typography variant="bodySmall" lightened>
              Providers who list no states work anywhere, often online. Listing is not an endorsement: check references and agree terms in writing.
            </Typography>
            <Stack spacing={1}>
              {shown.map((p) => (
                <ProviderSummary key={p.id} provider={p} />
              ))}
            </Stack>
          </>
        ) : null}
      </Stack>
    </LibraryPage>
  );
}

export async function getServerSideProps({ locale }) {
  return { props: { ...(await serverSideTranslations(locale, ["common"])) } };
}

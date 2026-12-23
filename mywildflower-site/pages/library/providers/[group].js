// A list of providers in Wisdom: /library/providers/coaches, /consultants or /vendors. Filter by service and state.
import { useEffect, useMemo, useState } from "react";
import { useRouter } from "next/router";
import { Stack, Box, Skeleton, Alert, MenuItem, Select, TextField } from "@mui/material";
import { serverSideTranslations } from "next-i18next/serverSideTranslations";
import { Typography } from "@ui";
import LibraryPage, { useLibraryAccess } from "@components/library/LibraryPage";
import { ProviderSummary, checkedDay } from "@components/library/ProviderCard";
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
  const [sort, setSort] = useState("name");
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
  // The state remembered from elsewhere in Wisdom stays in the menu even when nobody here lists it, so the
  // menu always shows the filter that is on.
  const states = useMemo(
    () => [...new Set([...inGroup.flatMap((p) => p.servesStates || []), ...(state ? [state] : [])])].sort(),
    [inGroup, state]
  );
  const shown = inGroup.filter((p) => {
    if (service && !p.services.some((s) => s.current && s.service === service)) return false;
    if (state && p.servesStates?.length && !p.servesStates.includes(state)) return false;
    if (words) {
      const text = [p.name, p.headline, p.about, p.livedExperience, ...p.services.map((s) => `${s.label} ${s.detail || ""}`)].join(" ").toLowerCase();
      if (!words.toLowerCase().split(/\s+/).filter(Boolean).every((w) => text.includes(w))) return false;
    }
    return true;
  });
  // Name A to Z, or the most recently checked first (cards never checked go last).
  shown.sort((a, b) =>
    sort === "checked" ? (checkedDay(b) || "").localeCompare(checkedDay(a) || "") || a.name.localeCompare(b.name) : a.name.localeCompare(b.name)
  );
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
              <Select size="small" value={sort} onChange={(e) => setSort(e.target.value)} aria-label="Sort">
                <MenuItem value="name">Sort by name</MenuItem>
                <MenuItem value="checked">Most recently checked</MenuItem>
              </Select>
              <Typography variant="bodySmall" lightened>
                {shown.length} of {inGroup.length}
              </Typography>
            </Stack>
            <Typography variant="bodySmall" lightened>
              Providers who list no states work anywhere, often online. Listing is not an endorsement: check references and agree terms in writing.
            </Typography>
            <Box sx={{ display: "grid", gap: 2, gridTemplateColumns: { xs: "1fr", sm: "repeat(2, minmax(0, 1fr))", lg: "repeat(3, minmax(0, 1fr))" } }}>
              {shown.map((p) => (
                <ProviderSummary key={p.id} provider={p} />
              ))}
            </Box>
          </>
        ) : null}
      </Stack>
    </LibraryPage>
  );
}

export async function getServerSideProps({ locale }) {
  return { props: { ...(await serverSideTranslations(locale, ["common"])) } };
}

// Frame for every Library page: MyWildflower's page layout, sign-in, and the "library" beta switch
// (anyone it is off for is sent to Network). Includes the Library search box.
import { useEffect, useState } from "react";
import { useRouter } from "next/router";
import { Stack, TextField, InputAdornment, Breadcrumbs } from "@mui/material";
import { PageContainer, Typography, Icon, Link } from "@ui";
import { useUserContext } from "@lib/useUserContext";
import useAuth from "@lib/utils/useAuth";
import { hasFeature } from "@lib/features";

export function useLibraryAccess() {
  const { currentUser } = useUserContext();
  const router = useRouter();
  useAuth("/login");
  const allowed = hasFeature(currentUser, "library");
  useEffect(() => {
    if (currentUser && !allowed) router.replace("/network");
  }, [currentUser, allowed]);
  return { ready: Boolean(currentUser && allowed) };
}

export function LibrarySearchBox({ initial = "", autoFocus = false }) {
  const router = useRouter();
  const [q, setQ] = useState(initial);
  useEffect(() => setQ(initial), [initial]);
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        if (q.trim().length >= 2) router.push({ pathname: "/library/search", query: { q: q.trim() } });
      }}
    >
      <TextField
        fullWidth
        size="small"
        autoFocus={autoFocus}
        placeholder="Search the Library"
        value={q}
        onChange={(e) => setQ(e.target.value)}
        InputProps={{
          startAdornment: (
            <InputAdornment position="start">
              <Icon type="search" size="small" />
            </InputAdornment>
          ),
        }}
        inputProps={{ "aria-label": "Search the Library" }}
      />
    </form>
  );
}

/** crumbs: [{ label, href }] after "Library". */
export default function LibraryPage({ title, crumbs = [], search = true, searchInitial = "", children }) {
  const { ready } = useLibraryAccess();
  return (
    <PageContainer title={title ? `${title} · Library` : "Library"} isLoading={!ready}>
      <Stack spacing={4}>
        {crumbs.length ? (
          <Breadcrumbs aria-label="Where you are">
            <Link href="/library">
              <Typography variant="bodySmall" lightened>
                Library
              </Typography>
            </Link>
            {crumbs.map((c) =>
              c.href ? (
                <Link key={c.label} href={c.href}>
                  <Typography variant="bodySmall" lightened>
                    {c.label}
                  </Typography>
                </Link>
              ) : (
                <Typography key={c.label} variant="bodySmall">
                  {c.label}
                </Typography>
              )
            )}
          </Breadcrumbs>
        ) : null}
        {search ? <LibrarySearchBox initial={searchInitial} /> : null}
        {ready ? children : null}
      </Stack>
    </PageContainer>
  );
}

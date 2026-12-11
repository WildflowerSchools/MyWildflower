// Frame for every Library page: MyWildflower's page layout, sign-in, and the "library" beta switch
// (anyone it is off for is sent to Network). Includes the Library search box.
import { useEffect, useState } from "react";
import { useRouter } from "next/router";
import { Stack, TextField, InputAdornment, Breadcrumbs, Tabs, Tab } from "@mui/material";
import NextLink from "next/link";
import { PageContainer, Typography, Icon, Link } from "@ui";
import { useUserContext } from "@lib/useUserContext";
import useAuth from "@lib/utils/useAuth";
import { hasFeature } from "@lib/features";
import { useLibraryFilters } from "@lib/libraryFilters";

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

const TABS = [
  { key: "home", label: "Start here", href: "/library" },
  { key: "map", label: "Map", href: "/library/map" },
  { key: "ask", label: "Ask", href: "/library/ask" },
  { key: "materials", label: "Get feedback on a draft", href: "/library/materials" },
  { key: "share", label: "Share your materials", href: "/library/share" },
];

/** The Library's own sections, under the page title. Staff also see their tools. */
export function LibraryTabs({ tab, staff }) {
  const tabs = staff ? [...TABS, { key: "staff", label: "Staff", href: "/library/admin" }] : TABS;
  return (
    <Tabs
      value={tabs.some((t) => t.key === tab) ? tab : false}
      variant="scrollable"
      scrollButtons="auto"
      aria-label="Library sections"
      sx={{ borderBottom: 1, borderColor: "divider", minHeight: 40, "& .MuiTab-root": { minHeight: 40, textTransform: "none" } }}
    >
      {tabs.map((t) => (
        <Tab key={t.key} value={t.key} label={t.label} component={NextLink} href={t.href} />
      ))}
    </Tabs>
  );
}

/** crumbs: [{ label, href }] after "Library". tab: which Library section is highlighted. */
export default function LibraryPage({ title, crumbs = [], search = true, searchInitial = "", tab, children }) {
  const { ready } = useLibraryAccess();
  const filters = useLibraryFilters(ready);
  return (
    <PageContainer title="Library" isLoading={!ready}>
      <Stack spacing={3}>
        <LibraryTabs tab={tab} staff={filters.user?.role === "staff"} />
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

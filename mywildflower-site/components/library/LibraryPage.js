// Frame for every Wisdom page (the Library, shown as "Wisdom" in the menu): MyWildflower's page layout,
// sign-in, and the "library" beta switch (anyone it is off for is sent to Network). The page title sits
// above the tabs; each section's own heading sits below them, with the search box beside it as on Network.
import { useEffect, useState } from "react";
import { useRouter } from "next/router";
import { Stack, Box, Breadcrumbs, Tabs, Tab } from "@mui/material";
import NextLink from "next/link";
import { PageContainer, Typography, Icon, IconButton, Link, TextField } from "@ui";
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

/** The Library search box, as on Network: a plain outlined box with the search icon at its end. */
export function LibrarySearchBox({ initial = "", autoFocus = false }) {
  const router = useRouter();
  const [q, setQ] = useState(initial);
  useEffect(() => setQ(initial), [initial]);
  const go = () => {
    if (q.trim().length >= 2) router.push({ pathname: "/library/search", query: { q: q.trim() } });
  };
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        go();
      }}
    >
      <TextField
        name="search"
        fullWidth
        autoFocus={autoFocus}
        placeholder="Search Wisdom..."
        value={q}
        onChange={(e) => setQ(e.target.value)}
        endAdornment={
          <IconButton aria-label="Search" onClick={go} size="small" sx={{ p: 0.5 }}>
            <Icon type="search" variant="lightened" />
          </IconButton>
        }
        inputProps={{ "aria-label": "Search Wisdom" }}
      />
    </form>
  );
}

export const WISDOM_TITLE = "Explore the Wildflower Community's Wisdom";

const TABS = [
  { key: "map", label: "Documents", href: "/library/map" },
  { key: "ask", label: "Questions", href: "/library/ask" },
  { key: "experts", label: "Experts", href: "/library/experts" },
  { key: "materials", label: "Get feedback on a draft", href: "/library/materials" },
  { key: "share", label: "Share your materials", href: "/library/share" },
];

/** Wisdom's sections, under the page title. Staff also see their tools. */
export function LibraryTabs({ tab, staff }) {
  const tabs = staff ? [...TABS, { key: "staff", label: "Staff", href: "/library/admin" }] : TABS;
  return (
    <Tabs
      value={tabs.some((t) => t.key === tab) ? tab : false}
      variant="scrollable"
      scrollButtons="auto"
      aria-label="Wisdom sections"
      sx={{ borderBottom: 1, borderColor: "divider", minHeight: 40, "& .MuiTab-root": { minHeight: 40, textTransform: "none" } }}
    >
      {tabs.map((t) => (
        <Tab key={t.key} value={t.key} label={t.label} component={NextLink} href={t.href} />
      ))}
    </Tabs>
  );
}

/**
 * heading: the page's one title, beside the search box as on Network. intro: an optional short line
 * under it. actions: buttons on the right when there is no search box. crumbs: [{ label, href }] after
 * "Wisdom", only for pages below a section (a resource, a sub-job, a type). tab: the section shown.
 */
export default function LibraryPage({ heading, intro, actions, crumbs = [], search = true, searchInitial = "", tab, children }) {
  const { ready } = useLibraryAccess();
  const filters = useLibraryFilters(ready);
  return (
    <PageContainer title="Wisdom" isLoading={!ready}>
      <Stack spacing={3} sx={{ "& .MuiButton-root": { textTransform: "none" } }}>
        <Stack spacing={1.5}>
          <Typography variant="h3" bold>
            {WISDOM_TITLE}
          </Typography>
          <LibraryTabs tab={tab} staff={filters.user?.role === "staff"} />
        </Stack>
        {crumbs.length ? (
          <Breadcrumbs aria-label="Where you are">
            <Link href="/library/map">
              <Typography variant="bodySmall" lightened>
                Wisdom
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
        {heading || search ? (
          <Stack direction={{ xs: "column", md: "row" }} spacing={2} justifyContent="space-between" alignItems={{ md: "center" }}>
            <Stack spacing={0.5} sx={{ minWidth: 0, flex: 1 }}>
              {heading ? (
                <Typography variant="h4" bold>
                  {heading}
                </Typography>
              ) : null}
              {intro ? (
                <Typography variant="bodyRegular" lightened>
                  {intro}
                </Typography>
              ) : null}
            </Stack>
            {search ? (
              <Box sx={{ width: { xs: "100%", md: 360 }, flexShrink: 0 }}>
                <LibrarySearchBox initial={searchInitial} />
              </Box>
            ) : actions ? (
              <Stack direction="row" spacing={1} flexShrink={0}>
                {actions}
              </Stack>
            ) : null}
          </Stack>
        ) : null}
        {ready ? children : null}
      </Stack>
    </PageContainer>
  );
}

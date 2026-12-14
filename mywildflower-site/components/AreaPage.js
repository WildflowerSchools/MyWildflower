// The one look for an area page (Families, Staff, Finance, Annual plan and the rest): a thin header (the page's
// name, an optional line under it, page actions on the right), then one row of tabs with Settings always last on
// the right. Pages put their own content below. There is no title bar across the top of the page: the page's own
// heading is the first thing on it. The board and facilities pages (client/src) draw the same header and tabs.
import NextLink from "next/link";
import { Box } from "@mui/material";
import { PageContainer, Stack, Typography } from "@ui";

export const TAB_COLORS = { on: "#007E77", line: "#00A69C", off: "#6B6B6B" };

const tabSx = (on) => ({
  pb: 1.25,
  pt: 0.5,
  px: 0.25,
  whiteSpace: "nowrap",
  fontWeight: 600,
  fontSize: 15,
  lineHeight: "20px",
  textDecoration: "none",
  background: "none",
  border: "none",
  borderBottom: "2px solid",
  borderColor: on ? TAB_COLORS.line : "transparent",
  color: on ? TAB_COLORS.on : TAB_COLORS.off,
  cursor: "pointer",
  fontFamily: "inherit",
  "&:hover": { color: on ? TAB_COLORS.on : "#1A1A1A" },
});

/**
 * One row of tabs. Each tab is [key, label, href]: with an href it is a link (pages that are their own route),
 * without one it calls onChange(key) (tabs kept in ?tab= on one page). The tab whose key is `value` is on.
 */
export function AreaTabs({ tabs, value, onChange, label = "Sections" }) {
  return (
    <Box component="nav" aria-label={label} sx={{ display: "flex", gap: 3, borderBottom: "1px solid #E5E5E5", overflowX: "auto" }}>
      {tabs.map(([key, text, href]) => {
        const on = key === value;
        return href ? (
          <Box key={key} component={NextLink} href={href} aria-current={on ? "page" : undefined} sx={tabSx(on)}>{text}</Box>
        ) : (
          <Box key={key} component="button" type="button" onClick={() => onChange?.(key)} aria-current={on ? "page" : undefined} sx={tabSx(on)}>{text}</Box>
        );
      })}
    </Box>
  );
}

/** The thin header: the page's name, an optional line under it, and page actions on the right. */
export function AreaHeader({ title, intro, actions, back }) {
  return (
    <Stack spacing={0.75}>
      {back}
      <Stack direction="row" justifyContent="space-between" alignItems="center" spacing={2} flexWrap="wrap" useFlexGap>
        <Typography variant="h3" bold>{title}</Typography>
        {actions ? <Stack direction="row" spacing={1} alignItems="center" flexWrap="wrap" useFlexGap>{actions}</Stack> : null}
      </Stack>
      {intro ? <Typography variant="bodyRegular" lightened sx={{ maxWidth: 880 }}>{intro}</Typography> : null}
    </Stack>
  );
}

/** A whole area page: the header, the tabs (if any), then the page. */
export default function AreaPage({ title, intro, actions, back, tabs, tab, onTab, children, pageTitle }) {
  return (
    <PageContainer title={pageTitle || title}>
      <Stack spacing={3}>
        <AreaHeader title={title} intro={intro} actions={actions} back={back} />
        {tabs ? <AreaTabs tabs={tabs} value={tab} onChange={onTab} /> : null}
        {children}
      </Stack>
    </PageContainer>
  );
}

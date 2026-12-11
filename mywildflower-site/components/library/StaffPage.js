// Frame for the Library's staff pages: the Library frame with the Staff tab, a section menu, and a
// refusal for anyone who is not Library staff (MyWildflower admins).
import { useRouter } from "next/router";
import { useEffect, useState } from "react";
import { Stack, Alert, Tabs, Tab, Chip, Select, MenuItem } from "@mui/material";
import NextLink from "next/link";
import { Typography } from "@ui";
import LibraryPage, { useLibraryAccess } from "@components/library/LibraryPage";
import { useLibraryFilters } from "@lib/libraryFilters";
import { libraryApi } from "@lib/library";

export const STAFF_SECTIONS = [
  { key: "overview", label: "Overview", href: "/library/admin/overview" },
  { key: "curation", label: "Curation", href: "/library/admin/curation" },
  { key: "organize", label: "Organize the map", href: "/library/admin/organize" },
  { key: "add", label: "Add a resource", href: "/library/admin/resources/new" },
  { key: "contributions", label: "Shared materials", href: "/library/admin/contributions" },
  { key: "review", label: "Review list", href: "/library/admin/review" },
  { key: "retirement", label: "Dated items", href: "/library/admin/retirement" },
  { key: "questions", label: "Questions", href: "/library/admin/questions" },
  { key: "types", label: "Material types", href: "/library/admin/types" },
  { key: "submissions", label: "Draft log", href: "/library/admin/submissions" },
  { key: "activity", label: "Activity", href: "/library/admin/activity" },
  { key: "settings", label: "Settings", href: "/library/admin/settings" },
];

export function useIsStaff(ready) {
  const f = useLibraryFilters(ready);
  return { loaded: f.loaded, staff: f.user?.role === "staff" };
}

export default function StaffPage({ section, title, blurb, crumbs = [], children }) {
  const { ready } = useLibraryAccess();
  const { loaded, staff } = useIsStaff(ready);
  const router = useRouter();
  const current = section || STAFF_SECTIONS.find((s) => router.pathname.startsWith(s.href))?.key || false;
  return (
    <LibraryPage tab="staff" search={false} crumbs={crumbs.length ? [{ label: "Staff", href: "/library/admin" }, ...crumbs] : []}>
      {!loaded ? null : !staff ? (
        <Alert severity="info">These pages are for Wildflower Foundation staff (MyWildflower administrators).</Alert>
      ) : (
        <>
          <Tabs
            value={STAFF_SECTIONS.some((s) => s.key === current) ? current : false}
            variant="scrollable"
            scrollButtons="auto"
            aria-label="Staff sections"
            sx={{ minHeight: 36, "& .MuiTab-root": { minHeight: 36, textTransform: "none" } }}
          >
            {STAFF_SECTIONS.map((s) => (
              <Tab key={s.key} value={s.key} label={s.label} component={NextLink} href={s.href} />
            ))}
          </Tabs>
          {title ? (
            <Stack spacing={0.5}>
              <Typography variant="h4" bold>
                {title}
              </Typography>
              {blurb ? (
                <Typography variant="bodyRegular" lightened>
                  {blurb}
                </Typography>
              ) : null}
            </Stack>
          ) : null}
          {children}
        </>
      )}
    </LibraryPage>
  );
}

/** A row of choice chips for a status filter. */
export function ChoiceRow({ options, value, onChange, label }) {
  return (
    <Stack direction="row" spacing={1} flexWrap="wrap" useFlexGap role="group" aria-label={label}>
      {options.map(([k, l]) => (
        <Chip key={k} label={l} color={value === k ? "primary" : "default"} variant={value === k ? "filled" : "outlined"} onClick={() => onChange(k)} />
      ))}
    </Stack>
  );
}

/** Map places (first is primary) and stages, shared by approval and resource editing. */
export function PlacementPicker({ subs, chosen, setChosen, stages, stageKeys, setStageKeys }) {
  return (
    <>
      <Stack spacing={0.75}>
        <Typography variant="bodySmall" bold>
          Where it lives on the map (first pick is primary)
        </Typography>
        <Stack direction="row" spacing={1} flexWrap="wrap" useFlexGap alignItems="center">
          {chosen.map((k) => (
            <Chip key={k} size="small" label={subs.find((s) => s.key === k)?.name || k} onDelete={() => setChosen(chosen.filter((x) => x !== k))} />
          ))}
          <Select size="small" value="" displayEmpty renderValue={() => "Add to…"} onChange={(e) => e.target.value && setChosen([...chosen, e.target.value])} sx={{ minWidth: 160 }}>
            {subs
              .filter((s) => !chosen.includes(s.key))
              .map((s) => (
                <MenuItem key={s.key} value={s.key} dense>
                  {s.jobName} › {s.name}
                </MenuItem>
              ))}
          </Select>
        </Stack>
      </Stack>
      <Stack spacing={0.75}>
        <Typography variant="bodySmall" bold>
          Stages
        </Typography>
        <Stack direction="row" spacing={1} flexWrap="wrap" useFlexGap>
          {stages.map((s) => {
            const on = stageKeys.includes(s.key);
            return (
              <Chip
                key={s.key}
                size="small"
                label={s.name}
                color={on ? "primary" : "default"}
                variant={on ? "filled" : "outlined"}
                onClick={() => setStageKeys(on ? stageKeys.filter((x) => x !== s.key) : [...stageKeys, s.key])}
              />
            );
          })}
        </Stack>
      </Stack>
    </>
  );
}

/** Every sub-job with its job, and the stages, for pickers. */
export function useMapChoices(ready) {
  const [map, setMap] = useState(null);
  useEffect(() => {
    if (ready) libraryApi.map({ language: "all", regions: [], types: [] }).then(setMap).catch(() => {});
  }, [ready]);
  return {
    subs: (map?.jobs || []).flatMap((j) => j.subjobs.map((s) => ({ key: s.key, name: s.name, jobKey: j.key, jobName: j.name }))),
    stages: map?.stages || [],
    jobs: map?.jobs || [],
  };
}


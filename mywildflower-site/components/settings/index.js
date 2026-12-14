// Every area's settings, built once. An area page shows its own in a Settings tab at the far right (AreaSettings);
// School settings (/school/:id/settings) shows all of them, one tab per area, from this same list. To give another
// area settings, add it here and give its page a Settings tab.
import { Stack, Typography, Link } from "@ui";
import FamiliesSettings from "./FamiliesSettings";
import StaffSettings from "./StaffSettings";
import FinanceSettings from "./FinanceSettings";
import BoardSettings from "./BoardSettings";
import CalendarSettings from "./CalendarSettings";

export const AREA_SETTINGS = [
  { key: "families", label: "Families", Panel: FamiliesSettings, page: (s) => `/school/${s}/families?tab=settings` },
  { key: "staff", label: "Staff", Panel: StaffSettings, page: (s) => `/school/${s}/staff?tab=settings` },
  { key: "finance", label: "Finance", Panel: FinanceSettings, page: (s) => `/school/${s}/finance/settings` },
  { key: "board", label: "Board", Panel: BoardSettings, page: null },
  { key: "calendar", label: "Calendar", Panel: CalendarSettings, page: null },
];

/** School settings' old tab names, so old links still open the right tab. */
export const OLD_TAB = { applications: "families", forms: "families", tuition: "finance" };

/** An area's Settings tab: its settings, and a line saying they are also in School settings. */
export function AreaSettings({ area, schoolId }) {
  const a = AREA_SETTINGS.find((x) => x.key === area);
  if (!a || !schoolId) return null;
  return (
    <Stack spacing={2}>
      <Typography variant="bodySmall" lightened>
        These are also in <Link href={`/school/${schoolId}/settings?tab=${a.key}`}>School settings</Link>, with every other area's settings.
      </Typography>
      <a.Panel schoolId={schoolId} />
    </Stack>
  );
}

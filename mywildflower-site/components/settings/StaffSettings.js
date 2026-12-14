// Staff settings: the school's payroll system (and, with Gusto, the read-only connection). Shown in Staff > Settings
// and School settings > Staff.
import { Box } from "@mui/material";
import PayrollSettings from "@components/staff/PayrollSettings";

export default function StaffSettings({ schoolId }) {
  return <Box sx={{ maxWidth: 880 }}><PayrollSettings schoolId={schoolId} /></Box>;
}

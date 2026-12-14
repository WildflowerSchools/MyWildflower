// Calendar: your own calendar feed of checklist due dates and board meetings. Shown in School settings.
import { Card, Stack, Typography, Icon } from "@ui";
import CalendarConnect from "@components/CalendarConnect";

export default function CalendarSettings() {
  return (
    <Card>
      <Stack spacing={2}>
        <Stack direction="row" spacing={2} alignItems="center">
          <Icon type="calendar" variant="primary" />
          <Typography variant="h4" bold>Calendar</Typography>
        </Stack>
        <Typography variant="bodyRegular" lightened>Put checklist due dates and board meetings in your own calendar.</Typography>
        <CalendarConnect />
      </Stack>
    </Card>
  );
}

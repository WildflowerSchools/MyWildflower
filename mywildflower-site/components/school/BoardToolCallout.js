import { Card, Stack, Typography, Button, Icon } from "@ui";

/** Whether a checklist item is board work: its title, description or categories mention the board. */
export const isBoardWork = (milestone) => {
  const a = milestone?.attributes || {};
  const text = [a.title, a.description, ...(a.categories || [])].join(" ").toLowerCase();
  return /\bboard\b|\bgovernance\b|\bbylaws\b|\bresolution/.test(text);
};

/**
 * Points board work at the board tool, where the school plans its board year, sends agendas,
 * keeps minutes and records votes. The board tool is part of the same app (at /board), so the
 * link is an ordinary one rather than a page of this site.
 */
const BoardToolCallout = ({ compact = false }) => (
  <Card variant="lightened" size={compact ? "small" : undefined}>
    <Stack
      direction={compact ? "row" : "column"}
      spacing={compact ? 4 : 3}
      alignItems={compact ? "center" : "flex-start"}
      justifyContent="space-between"
    >
      <Stack direction="row" spacing={3} alignItems="center">
        <Icon type="group" variant="primary" />
        <Stack spacing={1}>
          <Typography variant="bodyRegular" bold>
            Do this in your board tool
          </Typography>
          <Typography variant="bodySmall" lightened>
            Plan the board year, send agendas, take minutes and record votes in one place.
          </Typography>
        </Stack>
      </Stack>
      <a href="/board" style={{ textDecoration: "none" }}>
        <Button small={compact}>
          <Typography variant="bodyRegular" bold light>
            Open the board tool
          </Typography>
        </Button>
      </a>
    </Stack>
  </Card>
);

export default BoardToolCallout;

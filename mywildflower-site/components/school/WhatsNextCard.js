import { useMemo } from "react";
import { useTranslation } from "next-i18next";
import {
  Card,
  Typography,
  Stack,
  Button,
  Icon,
  Link,
  Spinner,
  Box,
} from "../ui";
import useAssignedStepsCount from "@hooks/useAssignedStepsCount";
import useMilestones from "@hooks/useMilestones";
import { theme } from "../../styles/theme";

const PHASE_ORDER = ["visioning", "planning", "startup"];
const SHOW = 3;

// What's next on a school's Startup Journey: the next few milestones that aren't done, in journey
// order (phase, then position), each with its step count and a link into it, and a line naming what
// comes after. Steps assigned to you show on top with a link to your to-do list.
const WhatsNextCard = ({ workflows = [], selectedWorkflow, schoolId }) => {
  const { t } = useTranslation("common");
  const { assignedSteps } = useAssignedStepsCount(workflows, {
    current_user: true,
  });
  const { milestones, isLoading } = useMilestones(selectedWorkflow?.id, {
    omit_include: true,
  });

  const upcoming = useMemo(() => {
    const rows = milestones?.data?.data || [];
    const rank = (m) => {
      const i = PHASE_ORDER.indexOf(m.attributes.phase);
      return i === -1 ? PHASE_ORDER.length : i;
    };
    return rows
      .filter((m) => m.attributes.status !== "done")
      .sort(
        (a, b) =>
          rank(a) - rank(b) ||
          (a.attributes.position ?? 0) - (b.attributes.position ?? 0)
      );
  }, [milestones]);

  if (isLoading) {
    return (
      <Card>
        <Stack alignItems="center">
          <Spinner />
        </Stack>
      </Card>
    );
  }

  const next = upcoming.slice(0, SHOW);
  const lastPhase = next[next.length - 1]?.attributes.phase;
  const after = upcoming
    .slice(SHOW)
    .find((m) => m.attributes.phase !== lastPhase);
  const link = (m) =>
    `/school/${schoolId}/ssj/${m.relationships.workflow.data.id}/${m.attributes.phase}/${m.id}`;
  const phaseName = (p) => (p ? t(`ssj_phases.${p.toLowerCase()}`) : "");

  return (
    <Card>
      <Stack spacing={4}>
        <Stack
          direction="row"
          justifyContent="space-between"
          alignItems="center"
        >
          <Typography variant="h3" bold>
            What&apos;s next
          </Typography>
          {assignedSteps > 0 ? (
            <Link href={`/school/${schoolId}/to-do-list`}>
              <Button small>
                <Stack direction="row" spacing={2} alignItems="center">
                  <Typography variant="bodyRegular" bold light>
                    {assignedSteps} step{assignedSteps > 1 ? "s" : ""} on your
                    to-do list
                  </Typography>
                  <Icon type="rightArrow" variant="light" size="small" />
                </Stack>
              </Button>
            </Link>
          ) : null}
        </Stack>

        {next.length === 0 ? (
          <Typography variant="bodyRegular" lightened>
            Every milestone on the journey is done.
          </Typography>
        ) : (
          <Stack spacing={2}>
            {next.map((m) => {
              const total = m.attributes.stepsCount ?? 0;
              const done = m.attributes.completedStepsCount ?? 0;
              const assigned = m.attributes.stepsAssignedCount ?? 0;
              return (
                <Link href={link(m)} key={m.id}>
                  <Card variant="lightened" size="small" hoverable>
                    <Stack
                      direction="row"
                      alignItems="center"
                      justifyContent="space-between"
                      spacing={4}
                    >
                      <Stack spacing={1}>
                        <Typography variant="bodyRegular" bold>
                          {m.attributes.title}
                        </Typography>
                        <Typography variant="bodySmall" lightened>
                          {[
                            phaseName(m.attributes.phase),
                            total
                              ? done
                                ? `${done} of ${total} steps done`
                                : `${total} step${total > 1 ? "s" : ""}`
                              : null,
                            assigned
                              ? `${assigned} assigned`
                              : "no one assigned yet",
                          ]
                            .filter(Boolean)
                            .join(" · ")}
                        </Typography>
                      </Stack>
                      <Typography variant="bodyRegular" bold highlight>
                        {m.attributes.status === "in progress"
                          ? "Continue"
                          : t("ssj_ui_content.start_here")}
                      </Typography>
                    </Stack>
                  </Card>
                </Link>
              );
            })}
          </Stack>
        )}

        {after ? (
          <Box>
            <Link href={link(after)}>
              <Typography variant="bodyRegular" lightened hoverable>
                Then {phaseName(after.attributes.phase)}:{" "}
                {after.attributes.title}
              </Typography>
            </Link>
          </Box>
        ) : null}
      </Stack>
    </Card>
  );
};

export default WhatsNextCard;

import { Grid, Typography, Stack, Card, Link, Box } from "../ui";
import { useTranslation } from "next-i18next";
import { useState } from "react";
import CategoryChip from "../CategoryChip";
import { styled, css } from "@mui/material/styles";

const ProgressBar = ({ processes }) => {
  const numberOfProcesses = processes?.length;
  const StyledProcessIndicator = styled(Box)`
    width: calc(100% / ${numberOfProcesses});
    height: ${({ theme }) => theme.util.buffer}px;
    background: ${({ theme }) => theme.color.neutral.main};
    border-radius: ${({ theme }) => theme.radius.full}px;
    /* done */
    ${(props) =>
      props.variant === "done" &&
      css`
        background: ${props.theme.color.primary.main};
      `}
    /* inProgress */
    ${(props) =>
      props.variant === "in progress" &&
      css`
        background: ${props.theme.color.neutral.main};
      `}
      /* toDo */
      ${(props) =>
      props.variant === "to do" &&
      css`
        background: ${props.theme.color.neutral.main};
      `}
        /* upNext */
        ${(props) =>
      props.variant === "up next" &&
      css`
        background: ${props.theme.color.neutral.main};
      `}
  `;
  let p = processes;
  let reverseProcesses = [...p].reverse();

  const { t } = useTranslation("common");

  return (
    <Stack spacing={3}>
      <Typography variant="bodyMini" bold lightened uppercase>
        {processes.filter((p) => p === "done").length} {t("ssj_ui_content.of")}{" "}
        {processes.length} {t("ssj_ui_content.milestones_completed")}
      </Typography>
      <Stack spacing={1} direction="row">
        {reverseProcesses?.map((p, i) => (
          <StyledProcessIndicator key={i} variant={p} />
        ))}
      </Stack>
    </Stack>
  );
};

const PHASE_IMAGES = {
  visioning: "/assets/images/ssj/visioning.jpg",
  planning: "/assets/images/ssj/planning.jpg",
  startup: "/assets/images/ssj/startup.jpg",
};

// The Startup Journey as one strip of the three phase pictures. Each picture carries its phase's name,
// how many milestones are done and a bar along its foot; the phase the school is in is wider and marked
// "You are here". A click opens that phase's milestones.
const PhaseStrip = ({ phases, currentPhase, schoolId, workflow }) => {
  const { t } = useTranslation("common");
  const current =
    (currentPhase || "").toLowerCase() ||
    phases.find((p) => p.statuses.some((s) => s !== "done"))?.name;
  return (
    <Stack direction={{ xs: "column", sm: "row" }} spacing={2}>
      {phases.map((phase) => {
        const total = phase.statuses.length;
        const done = phase.statuses.filter((s) => s === "done").length;
        const isCurrent = phase.name === current;
        return (
          <Box key={phase.name} sx={{ flex: isCurrent ? 1.6 : 1, minWidth: 0 }}>
            <Link href={`/school/${schoolId}/ssj/${workflow}/${phase.name}`}>
              <Box
                sx={{
                  position: "relative",
                  height: 160,
                  borderRadius: "12px",
                  overflow: "hidden",
                  cursor: "pointer",
                  outline: isCurrent ? "3px solid #00A69C" : "none",
                  outlineOffset: "2px",
                  "&:hover img": { transform: "scale(1.03)" },
                }}
              >
                <img
                  src={PHASE_IMAGES[phase.name]}
                  alt=""
                  style={{
                    width: "100%",
                    height: "100%",
                    objectFit: "cover",
                    transition: "transform .3s",
                    filter: isCurrent || done < total ? "none" : "saturate(.6)",
                  }}
                />
                <Box
                  sx={{
                    position: "absolute",
                    inset: 0,
                    background:
                      "linear-gradient(180deg, rgba(0,0,0,0) 30%, rgba(0,0,0,.65) 100%)",
                  }}
                />
                {isCurrent ? (
                  <Box
                    sx={{
                      position: "absolute",
                      top: 12,
                      left: 12,
                      background: "#00A69C",
                      color: "white",
                      borderRadius: "999px",
                      px: 1.5,
                      py: 0.25,
                      fontSize: 12,
                      fontWeight: 700,
                    }}
                  >
                    You are here
                  </Box>
                ) : null}
                <Box
                  sx={{ position: "absolute", left: 16, right: 16, bottom: 14 }}
                >
                  <Typography variant="bodyLarge" bold light capitalize>
                    {t(`ssj_phases.${phase.name.toLowerCase()}`)}
                  </Typography>
                  <Typography variant="bodySmall" light>
                    {done === total && total > 0
                      ? "All milestones done"
                      : `${done} of ${total} milestones done`}
                  </Typography>
                  <Box
                    sx={{
                      mt: 1,
                      height: 6,
                      borderRadius: "3px",
                      background: "rgba(255,255,255,.35)",
                      overflow: "hidden",
                    }}
                  >
                    <Box
                      sx={{
                        width: total ? `${(done / total) * 100}%` : 0,
                        height: "100%",
                        background: "white",
                      }}
                    />
                  </Box>
                </Box>
              </Box>
            </Link>
          </Box>
        );
      })}
    </Stack>
  );
};

const SchoolProgress = ({
  progress,
  workflow,
  isOpen,
  schoolId,
  currentPhase,
}) => {
  const { t } = useTranslation("common");
  const [viewSummaryProgress, setViewSummaryProgress] = useState(true);

  const currentMonthProgress = progress?.by_due_month?.find((month) => {
    // Parse the month name (e.g. "January 2024") into a Date object
    const monthDate = new Date(month.name);
    const currentDate = new Date();

    // Check if the month and year match current month and year
    return (
      monthDate.getMonth() === currentDate.getMonth() &&
      monthDate.getFullYear() === currentDate.getFullYear()
    );
  });

  const currentMonth = new Date().toLocaleString("en-US", { month: "long" });

  return (
    <Stack spacing={6}>
      <Stack
        direction="row"
        justifyContent="space-between"
        alignItems="baseline"
      >
        <Typography variant="h3" bold>
          {isOpen ? `It's ${currentMonth}!` : t("ssj_ui_content.progress")}
        </Typography>
        {/* The menu no longer lists the journey's parts, so the full milestone list is reached from here. */}
        {!isOpen && workflow ? (
          <Link href={`/school/${schoolId}/ssj/${workflow}/milestones`}>
            <Typography variant="bodyRegular" bold hoverable>
              {t("ssj_ui_content.milestones")} →
            </Typography>
          </Link>
        ) : null}
      </Stack>

      <Stack direction="row" spacing={6}>
        <Typography
          variant="bodyLarge"
          bold
          hoverable
          lightened={!viewSummaryProgress}
          onClick={() => setViewSummaryProgress(true)}
        >
          Summary
        </Typography>
        <Typography
          variant="bodyLarge"
          bold
          hoverable
          lightened={viewSummaryProgress}
          onClick={() => setViewSummaryProgress(false)}
        >
          {t("ssj_ui_content.categories")}
        </Typography>
      </Stack>

      {viewSummaryProgress ? (
        isOpen ? (
          <Grid container>
            <Grid item xs={12}>
              <Card variant="lightened">
                <Stack spacing={6} direction="row" alignItems="center">
                  <img
                    src="/assets/images/school-calendar.jpg"
                    style={{
                      width: "64px",
                      borderRadius: "12px",
                      aspectRatio: "1/1",
                      objectFit: "cover",
                    }}
                  />
                  <Box sx={{ width: "100%" }}>
                    <ProgressBar processes={currentMonthProgress.statuses} />
                  </Box>
                </Stack>
              </Card>
            </Grid>
          </Grid>
        ) : (
          <PhaseStrip
            phases={progress?.by_phase || []}
            currentPhase={currentPhase}
            schoolId={schoolId}
            workflow={workflow}
          />
        )
      ) : (
        <Grid container spacing={3} alignItems="stretch">
          {progress?.by_category
            ?.filter(
              (category) => category.statuses && category.statuses.length > 0
            )
            ?.map((category, index) => (
              <Grid item xs={12} sm={4} key={index}>
                {/* <Link href={`/school/${schoolId}/ssj/${workflow}/milestones`}> */}
                <Card variant="lightened" sx={{ height: "100%" }}>
                  <Stack spacing={6}>
                    <Grid container>
                      <Grid item>
                        <CategoryChip category={category.name} size="small" />
                      </Grid>
                    </Grid>
                    <ProgressBar processes={category.statuses} />
                  </Stack>
                </Card>
                {/* </Link> */}
              </Grid>
            ))}
        </Grid>
      )}
    </Stack>
  );
};

export default SchoolProgress;

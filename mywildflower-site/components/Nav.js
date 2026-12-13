import { useState, useEffect } from "react";
import { useRouter } from "next/router";
import { styled } from "@mui/material/styles";
import {
  Drawer,
  List,
  ListItem,
  ListItemIcon,
  ListItemText,
  ListItemAvatar,
  ListItemButton,
  ListItemSecondaryAction,
  Divider,
  Popover,
  Collapse,
} from "@mui/material";
import Skeleton from "@mui/material/Skeleton";
import { useTranslation } from "next-i18next";

import { clearLoggedInState } from "../lib/handleLogout";
import { getScreenSize } from "../hooks/react-responsive";
import { useUserContext } from "../lib/useUserContext";
import { useRoadmapAccess } from "../lib/roadmap";
import { useSupportMe } from "../lib/support";
import { user } from "../lib/utils/fake-data";
import { theme } from "../styles/theme";
import registrationsApi from "@api/registrations";
import {
  Select,
  Card,
  Typography,
  Stack,
  Grid,
  Link,
  Box,
  NavLink,
  Icon,
  Snackbar,
  Chip,
  Avatar,
} from "./ui/index";
import Header from "./Header";
import useWorkflows from "@hooks/useWorkflows";
import { useFeedbackDialog } from "./FeedbackDialog";
import { hasFeature } from "../lib/features";

// import AdviceProcessNavigation from "./page-content/advice/AdviceProcessNavigation";

const StyledNav = styled(Box)`
  display: flex;
  position: fixed;
  height: 100%;
  z-index: ${({ theme }) => theme.zIndex.drawer};
`;

const CustomDrawer = styled(Drawer)`
  margin: 0;
  flex-shrink: 0;
  width: ${({ theme }) => theme.util.drawerWidth}px;
  z-index: 1;
  .MuiDrawer-paper {
    width: ${({ theme }) => theme.util.drawerWidth}px;
    outline: 1px solid ${({ theme }) => theme.color.neutral.main};
    border: none;
    margin-top: 0;
    padding: ${({ theme }) => theme.spacing(2, 2)};
  }
`;

const NavList = styled(List)`
  padding: ${({ theme }) => theme.spacing(2, 2)};
`;

const NavListItemButton = styled(ListItemButton)`
  padding: ${({ theme }) => theme.spacing(2, 2)};
  margin-bottom: ${({ theme }) => theme.spacing(1)};
  border-radius: ${({ theme }) => theme.radius.md}px;
  &:hover {
    background-color: ${({ theme }) => theme.color.neutral.lightened};
  }
  &.Mui-selected {
    background-color: ${({ theme }) => theme.color.neutral.lightened};
    .MuiTypography-root {
      color: ${({ theme }) => theme.color.primary.main};
    }
    .MuiListItemIcon-root svg {
      color: ${({ theme }) => theme.color.primary.main};
    }
    &:hover {
      background-color: ${({ theme }) => theme.color.neutral.lightened};
    }
  }
`;

const NavListItemText = ({ primary, secondary, bold, ...props }) => (
  <ListItemText
    primary={
      <Typography
        variant="bodyRegular"
        bold={bold}
        sx={{
          overflow: "hidden",
          textOverflow: "ellipsis",
          whiteSpace: "nowrap",
        }}
      >
        {primary}
      </Typography>
    }
    secondary={
      secondary && (
        <Typography
          variant="bodyRegular"
          sx={{
            overflow: "hidden",
            textOverflow: "ellipsis",
            whiteSpace: "nowrap",
          }}
        >
          {secondary}
        </Typography>
      )
    }
    {...props}
  />
);

const NavPopover = styled(Popover)`
  .MuiPaper-root {
    width: ${({ theme }) => theme.util.drawerWidth - theme.util.buffer * 8}px;
    margin-top: ${({ theme }) => theme.spacing(1)};
    box-shadow: ${({ theme }) => theme.shadow.small.lightened};
    border-radius: ${({ theme }) => theme.radius.lg}px;
    border: ${({ theme }) => theme.util.borderWidth} solid
      ${({ theme }) => theme.color.neutral.main};
    background: ${({ theme }) => theme.color.neutral.light};
  }
`;

const NavListItemIcon = styled(ListItemIcon)`
  min-width: 56px;
  display: flex;
  justify-content: left;
  padding-left: 8px;
`;

// The menu is built around one school at a time. A switcher at the top picks the school (your own
// first), and that school's part of the menu follows its stage: an open school gets its everyday
// areas, a school on its Startup Journey gets the journey. The wider network comes next, and the
// person (profile, settings, sign out) sits at the bottom left.

const SectionLabel = ({ children }) => (
  <Typography
    variant="bodySmall"
    lightened
    bold
    sx={{ px: 4, pt: 3, pb: 1, textTransform: "uppercase", letterSpacing: "0.06em" }}
  >
    {children}
  </Typography>
);

const NavItem = ({ icon, label, onClick, href, selected, indent = false, small = false, outside = false, ...props }) => {
  const router = useRouter();
  const go = () => {
    if (onClick) return onClick();
    if (outside) window.location.assign(href);
    else router.push(href);
  };
  return (
    <NavListItemButton onClick={go} selected={!!selected} sx={indent ? { pl: 8 } : undefined} {...props}>
      <NavListItemIcon>{icon ? <Icon type={icon} variant={small ? "lightened" : undefined} /> : null}</NavListItemIcon>
      {small ? <NavListItemText secondary={label} /> : <NavListItemText primary={label} bold />}
    </NavListItemButton>
  );
};

const isTeacherLeaderSchool = (school) =>
  school.role_list?.some((role) => role === "Teacher Leader" || role === "Emerging Teacher Leader") &&
  !school.end_date;

const REMEMBERED = "mwCurrentSchoolId";

/** The school the menu is about: the one in the address, else the last one picked, else your own. */
function useCurrentSchool(schools) {
  const router = useRouter();
  const fromPath = router.asPath.match(/^\/school\/([^/?#]+)/)?.[1] ?? null;
  const [remembered, setRemembered] = useState(null);
  useEffect(() => {
    setRemembered(localStorage.getItem(REMEMBERED));
  }, []);
  useEffect(() => {
    if (fromPath && schools.some((s) => s.id === fromPath)) {
      localStorage.setItem(REMEMBERED, fromPath);
      setRemembered(fromPath);
    }
  }, [fromPath, schools.length]); // eslint-disable-line react-hooks/exhaustive-deps
  const id = [fromPath, remembered].find((x) => x && schools.some((s) => s.id === x));
  return schools.find((s) => s.id === id) || schools.find(isTeacherLeaderSchool) || schools[0] || null;
}

const SchoolSwitcher = ({ schools, current }) => {
  const router = useRouter();
  if (!current) return null;
  if (schools.length < 2) {
    return (
      <Stack px={4} pt={2} pb={1} spacing={0.5}>
        <Typography variant="bodySmall" lightened bold sx={{ textTransform: "uppercase", letterSpacing: "0.06em" }}>
          Your school
        </Typography>
        <Typography variant="bodyLarge" bold sx={{ overflow: "hidden", textOverflow: "ellipsis" }}>
          {current.name}
        </Typography>
      </Stack>
    );
  }
  const own = schools.filter(isTeacherLeaderSchool);
  const other = schools.filter((s) => !isTeacherLeaderSchool(s));
  const label = (s) => (own.length && !isTeacherLeaderSchool(s) ? `${s.name} (other school)` : s.name);
  return (
    <Box px={2} pt={2} pb={1} data-cy="school-switcher">
      <Typography variant="bodySmall" lightened bold sx={{ px: 2, pb: 1, textTransform: "uppercase", letterSpacing: "0.06em" }}>
        School
      </Typography>
      <Select
        value={current.id}
        onChange={(e) => router.push(`/school/${e.target.value}`)}
        options={[...own, ...other].map((s) => ({ value: s.id, label: label(s) }))}
      />
    </Box>
  );
};

/** One school's part of the menu, following its stage. */
const SchoolMenu = ({ school }) => {
  const router = useRouter();
  const { t } = useTranslation("common");
  const { workflows } = useWorkflows(school.workflowIds || []);
  const list = workflows.map((w) => w?.data?.data).filter(Boolean);
  const checklist = list.find((w) => w.attributes?.recurring === true);
  const journey = list.find((w) => w.attributes?.recurring === false);
  const base = `/school/${school.id}`;
  const path = router.asPath.split(/[?#]/)[0];
  const now = new Date();
  const [journeyOpen, setJourneyOpen] = useState(false);
  useEffect(() => {
    if (journey && path.startsWith(`${base}/ssj/`)) setJourneyOpen(true);
  }, [path, journey?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  const journeyItems = journey
    ? [
        ["visioning", t("ssj_phases.visioning")],
        ["planning", t("ssj_phases.planning")],
        ["startup", t("ssj_phases.startup")],
        ["milestones", t("ssj_ui_content.milestones")],
        ["resources", t("ssj_ui_content.resources")],
      ]
    : [];
  const JourneyItems = ({ indent }) =>
    journeyItems.map(([k, l]) => (
      <NavItem
        key={k}
        label={l}
        small
        indent={indent}
        href={`${base}/ssj/${journey.id}/${k}`}
        selected={path === `${base}/ssj/${journey.id}/${k}`}
      />
    ));

  if (checklist) {
    const osc = `${base}/open-school/${checklist.id}`;
    return (
      <NavList sx={{ py: 0 }} data-cy="school-menu">
        <NavItem icon="home" label="Home" href={base} selected={path === base || path === osc} />
        <NavItem
          icon="calendarCheck"
          label="Checklist"
          href={`${osc}/checklist/${now.getFullYear()}/${now.getMonth() + 1}`}
          selected={path.startsWith(`${osc}/checklist`)}
        />
        <NavItem icon="group" label="Board" href="/board" outside />
        <NavItem icon="fileBlank" label="Documents" href={`${base}/documents`} selected={path.startsWith(`${base}/documents`)} />
        <NavItem icon="homeHeart" label="Support@" href={`${base}/support`} selected={path.startsWith(`${base}/support`)} />
        <NavItem icon="inbox" label="Your to-dos" href={`${base}/to-do-list`} selected={path === `${base}/to-do-list`} />
        <SectionLabel>When you need it</SectionLabel>
        <NavItem icon="buildingHouse" label="Facilities" href="/facilities" outside />
        {journey ? (
          <>
            <NavItem
              icon="map"
              label="Startup Journey"
              onClick={() => setJourneyOpen(!journeyOpen)}
              selected={false}
            />
            <Collapse in={journeyOpen} timeout="auto" unmountOnExit>
              <JourneyItems indent />
            </Collapse>
          </>
        ) : null}
      </NavList>
    );
  }

  return (
    <NavList sx={{ py: 0 }} data-cy="school-menu">
      <NavItem icon="home" label="Home" href={base} selected={path === base} />
      <NavItem icon="inbox" label="Your to-dos" href={`${base}/to-do-list`} selected={path === `${base}/to-do-list`} />
      {journey ? (
        <>
          <SectionLabel>{t("ssj_ui_content.school_startup_journey")}</SectionLabel>
          <JourneyItems indent={false} />
        </>
      ) : null}
      <SectionLabel>Also for your school</SectionLabel>
      <NavItem icon="buildingHouse" label="Facilities" href="/facilities" outside />
      <NavItem icon="group" label="Board" href="/board" outside />
      <NavItem icon="fileBlank" label="Documents" href={`${base}/documents`} selected={path.startsWith(`${base}/documents`)} />
      <NavItem icon="homeHeart" label="Support@" href={`${base}/support`} selected={path.startsWith(`${base}/support`)} />
    </NavList>
  );
};

const Nav = ({ toggleNavOpen, navOpen }) => {
  const router = useRouter();
  const { screenSize } = getScreenSize();
  const [anchorEl, setAnchorEl] = useState(null);
  const { currentUser, isLoggedIn, setCurrentUser, isAdmin } = useUserContext();
  // Program staff and administrators see the roadmap and the feedback queue.
  const { access: roadmapAccess } = useRoadmapAccess();
  // Wildflower's support team works the Support@ queue.
  const supportMe = useSupportMe();
  const schools = (currentUser?.attributes?.schools || []).filter((s) => !s.end_date && s.id);
  const current = useCurrentSchool(schools);

  // Close the navigation drawer when the page changes (on phones).
  useEffect(() => {
    if (screenSize.isSm && navOpen) toggleNavOpen(false);
  }, [router.asPath]); // eslint-disable-line react-hooks/exhaustive-deps

  const [startFeedback, feedbackDialog, capturingFeedback] = useFeedbackDialog({
    source: "mywildflower",
  });

  if (!isLoggedIn) return null;

  const inAdmin = router.asPath.includes("/admin") && isAdmin;
  const path = router.asPath.split(/[?#]/)[0];
  const handleFeedbackClick = () => {
    if (screenSize.isSm && navOpen) toggleNavOpen();
    startFeedback();
  };

  async function handleLogOut() {
    try {
      await registrationsApi.logout();
    } catch (err) {
      if (err?.response?.status !== 401) console.error("Error logging out:", err);
    } finally {
      router.push("/logged-out", "/logged-out", { locale: "en" }).then(() => {
        clearLoggedInState({});
        setCurrentUser(null);
      });
    }
  }
  const logo = "/assets/images/wildflower-logo.png";
  const ownSchool = schools.find(isTeacherLeaderSchool);
  const homeHref = current ? `/school/${current.id}` : "/network";

  return (
    <StyledNav sx={{ display: "flex" }}>
      {feedbackDialog}
      <CustomDrawer
        variant={screenSize.isSm ? "temporary" : "permanent"}
        anchor="left"
        open={navOpen}
        onClose={toggleNavOpen}
        sx={{ p: 2, zIndex: 10 }}
      >
        <Stack justifyContent="space-between" direction="column" sx={{ height: "100%" }}>
          <Box sx={{ overflowY: "auto", minHeight: 0 }}>
            <Box px={4} pt={3} pb={2}>
              <Link href={homeHref}>
                <img src={logo} style={{ height: "28px" }} alt="Wildflower" />
              </Link>
            </Box>

            {inAdmin ? (
              <NavList>
                <SectionLabel>Admin</SectionLabel>
                <NavItem icon="home" label="Dashboard" href="/admin" selected={path === "/admin"} />
                <NavItem
                  icon="layer"
                  label="Workflows"
                  onClick={() => {
                    localStorage.removeItem("workflowId");
                    router.push("/admin/workflows");
                  }}
                  selected={path === "/admin/workflows"}
                />
                <NavItem icon="buildingHouse" label="Schools" href="/admin/schools" selected={path === "/admin/schools"} />
                <NavItem icon="userCircle" label="People" href="/admin/people" selected={path === "/admin/people"} />
                <NavItem icon="inbox" label="Feedback" href="/admin/feedback" selected={path === "/admin/feedback"} />
                <NavItem icon="homeHeart" label="Support@ queue" href="/admin/support" selected={path === "/admin/support"} />
                <NavItem icon="fileBlank" label="Document templates" href="/admin/document-templates" selected={path === "/admin/document-templates"} />
                <NavItem icon="toggle" label="Beta access" href="/admin/beta" selected={path === "/admin/beta"} />
              </NavList>
            ) : (
              <>
                {current ? (
                  <>
                    <SchoolSwitcher schools={schools} current={current} />
                    <SchoolMenu key={current.id} school={current} />
                    <Divider sx={{ my: 2, borderColor: theme.color.neutral.lightened }} />
                  </>
                ) : null}
                <NavList sx={{ py: 0 }}>
                  <SectionLabel>Wildflower</SectionLabel>
                  {hasFeature(currentUser, "library") ? (
                    <NavItem icon="bookOpen" label="Library" href="/library" selected={path.startsWith("/library")} />
                  ) : null}
                  <NavItem icon="bookReader" label="Network" href="/network" selected={path.startsWith("/network")} />
                  {currentUser?.personRoleList?.includes("Ops Guide") ? (
                    <NavItem icon="buildingHouse" label="Your Schools" href="/your-schools" selected={path.startsWith("/your-schools")} />
                  ) : null}
                  {supportMe?.isTeam ? (
                    <NavItem icon="homeHeart" label="Support@ queue" href="/admin/support" selected={path === "/admin/support"} />
                  ) : null}
                  {roadmapAccess?.canView ? (
                    <>
                      <NavItem icon="flag" label="Roadmap" href="/roadmap" selected={path === "/roadmap"} />
                      {!isAdmin ? (
                        <NavItem icon="inbox" label="Feedback" href="/admin/feedback" selected={path === "/admin/feedback"} />
                      ) : null}
                    </>
                  ) : null}
                </NavList>
              </>
            )}
          </Box>

          <Box>
            <Divider sx={{ my: 1, borderColor: theme.color.neutral.lightened }} />
            <NavList sx={{ pb: 1 }}>
              <NavItem
                icon="commentError"
                label={capturingFeedback ? "Taking screenshot…" : "App feedback"}
                onClick={handleFeedbackClick}
                disabled={capturingFeedback}
                data-cy="app-feedback-button"
              />
              <NavListItemButton
                onClick={(e) => setAnchorEl(e.currentTarget)}
                sx={{ cursor: "pointer" }}
                data-cy="user-profile-button"
              >
                <ListItemAvatar>
                  <Avatar sx={{ height: 36, width: 36 }} src={currentUser?.attributes.imageUrl} />
                </ListItemAvatar>
                <NavListItemText
                  primary={`${currentUser?.attributes?.firstName} ${currentUser?.attributes?.lastName}`}
                  secondary={currentUser?.personRoleList?.length ? currentUser.personRoleList.join(", ") : ""}
                  bold
                />
                <Box sx={{ ml: 1, display: "flex", alignItems: "center", flexShrink: 0 }}>
                  <Icon type="dotsVertical" variant="lightened" />
                </Box>
              </NavListItemButton>
            </NavList>
            <NavPopover
              open={Boolean(anchorEl)}
              anchorEl={anchorEl}
              onClose={() => setAnchorEl(null)}
              anchorOrigin={{ vertical: "top", horizontal: "left" }}
              transformOrigin={{ vertical: "bottom", horizontal: "left" }}
            >
              <NavList>
                <NavItem icon="user" small label="Your profile" href={`/network/people/${currentUser?.id}`} />
                <NavItem icon="cog" small label="Settings" href="/settings" />
                {isAdmin ? (
                  <NavItem
                    icon={inAdmin ? "buildingHouse" : "data"}
                    small
                    label={inAdmin ? "Switch to Platform" : "Switch to Admin"}
                    onClick={() => {
                      setAnchorEl(null);
                      if (inAdmin) router.push(ownSchool ? `/school/${ownSchool.id}` : "/network");
                      else router.push("/admin");
                    }}
                    data-cy="switch-to-admin-button"
                  />
                ) : null}
                <NavItem icon="message" small label="Write to support@" href="mailto:support@wildflowerschools.org?subject=My Wildflower Feedback" outside />
                <Divider sx={{ my: 2, borderColor: theme.color.neutral.lightened }} />
                <NavItem icon="logOut" small label="Log out" onClick={handleLogOut} />
              </NavList>
            </NavPopover>
          </Box>
        </Stack>
      </CustomDrawer>
    </StyledNav>
  );
};

export default Nav;

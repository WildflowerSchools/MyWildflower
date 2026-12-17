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
import { useMenu, currentSchoolOf, rememberSchool, isSelected, relationLabel } from "../lib/menu";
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
import { useFeedbackDialog } from "./FeedbackDialog";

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

const FIND_SCHOOL = "__find";

/** The school picker at the top of the menu: every school you're connected to (your own first). */
const SchoolSwitcher = ({ schools, current }) => {
  const router = useRouter();
  if (!current) return null;
  const label = (s) => (relationLabel[s.relation] ? `${s.name} (${relationLabel[s.relation]})` : s.name);
  return (
    <Box px={2} pt={2} pb={1} data-cy="school-switcher">
      <Typography variant="bodySmall" lightened bold sx={{ px: 2, pb: 1, textTransform: "uppercase", letterSpacing: "0.06em" }}>
        Your school
      </Typography>
      <Select
        value={current.key}
        onChange={(e) => {
          const v = e.target.value;
          if (v === FIND_SCHOOL) return router.push("/network");
          const next = schools.find((x) => x.key === v);
          if (!next) return;
          rememberSchool(next.key);
          if (next.home.startsWith("/board")) window.location.assign(next.home);
          else router.push(next.home);
        }}
        options={[
          ...schools.map((x) => ({ value: x.key, label: label(x) })),
          { value: FIND_SCHOOL, label: "Find another school…" },
        ]}
      />
    </Box>
  );
};

/** Draw sections of the shared menu (lib/menu.js). */
const MenuSections = ({ sections, path }) => {
  const { t } = useTranslation("common");
  const [open, setOpen] = useState({});
  const tr = (x) => (x.i18n ? t(x.i18n, { defaultValue: x.label }) : x.label);
  return (
    <NavList sx={{ py: 0 }} data-cy="school-menu">
      {sections.map((sec, i) => (
        <Box key={i}>
          {sec.label ? <SectionLabel>{tr(sec)}</SectionLabel> : null}
          {sec.items.map((item) =>
            item.children?.length ? (
              <Box key={item.key}>
                <NavItem
                  icon={item.icon || undefined}
                  label={tr(item)}
                  onClick={() => setOpen({ ...open, [item.key]: !(open[item.key] ?? isSelected(item, path)) })}
                  selected={false}
                />
                <Collapse in={open[item.key] ?? isSelected(item, path)} timeout="auto" unmountOnExit>
                  {item.children.map((c) => (
                    <NavItem key={c.key} label={tr(c)} small indent href={c.href} selected={isSelected(c, path)} outside={c.outside} />
                  ))}
                </Collapse>
              </Box>
            ) : (
              <NavItem
                key={item.key}
                icon={item.icon || undefined}
                label={tr(item)}
                small={!item.icon}
                href={item.href}
                outside={item.outside}
                selected={isSelected(item, path)}
              />
            )
          )}
        </Box>
      ))}
    </NavList>
  );
};

const Nav = ({ toggleNavOpen, navOpen }) => {
  const router = useRouter();
  const { screenSize } = getScreenSize();
  const [anchorEl, setAnchorEl] = useState(null);
  const { currentUser, isLoggedIn, setCurrentUser, isAdmin } = useUserContext();
  const menu = useMenu(!!isLoggedIn);
  const path = router.asPath.split(/[?#]/)[0];
  const schools = menu?.schools || [];
  const current = currentSchoolOf(menu, path);
  useEffect(() => {
    if (current && path.startsWith(`/school/${current.key}`)) rememberSchool(current.key);
  }, [current?.key, path]); // eslint-disable-line react-hooks/exhaustive-deps

  // Close the navigation drawer when the page changes (on phones).
  useEffect(() => {
    if (screenSize.isSm && navOpen) toggleNavOpen(false);
  }, [router.asPath]); // eslint-disable-line react-hooks/exhaustive-deps

  const [startFeedback, feedbackDialog, capturingFeedback] = useFeedbackDialog({
    source: "mywildflower",
  });

  if (!isLoggedIn) return null;

  const inAdmin = router.asPath.startsWith("/admin") && isAdmin;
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
  const ownSchool = schools[0];
  const homeHref = current ? current.home : "/network";

  return (
    <StyledNav sx={{ display: "flex" }}>
      {feedbackDialog}
      <CustomDrawer
        variant={screenSize.isSm ? "temporary" : "permanent"}
        anchor="left"
        open={navOpen}
        onClose={toggleNavOpen}
        sx={{ p: 2, zIndex: 10 }}
        PaperProps={{ id: "main-navigation", "aria-label": "Main navigation" }}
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
                <NavItem icon="homeHeart" label="Support@ queue" href="/admin/support" selected={path === "/admin/support"} />
                <NavItem icon="listUl" label="Forms from schools" href="/admin/forms" selected={path === "/admin/forms"} />
                <NavItem icon="fileBlank" label="Document templates" href="/admin/document-templates" selected={path === "/admin/document-templates"} />
                <NavItem icon="pencil" label="Signing templates" href="/admin/signing-templates" selected={path === "/admin/signing-templates"} />
                <NavItem icon="checkDouble" label="Filing links" href="/admin/filing-links" selected={path === "/admin/filing-links"} />
                <NavItem icon="link" label="Transparent Classroom" href="/admin/transparent-classroom" selected={path === "/admin/transparent-classroom"} />
                <SectionLabel>New tools (beta)</SectionLabel>
                <NavItem icon="bookOpen" label="Wisdom" href="/library" indent selected={path.startsWith("/library")} />
                <NavItem icon="buildingHouse" label="Facilities" href="/facilities" indent outside />
                <NavItem icon="toggle" label="Beta access" href="/admin/beta" indent selected={path === "/admin/beta"} />
                <NavItem icon="flag" label="Roadmap" href="/roadmap" indent selected={path === "/roadmap"} />
                <NavItem icon="inbox" label="App feedback queue" href="/admin/feedback" indent selected={path === "/admin/feedback"} />
              </NavList>
            ) : (
              <>
                {current ? (
                  <>
                    <SchoolSwitcher schools={schools} current={current} />
                    <MenuSections key={current.key} sections={current.sections} path={path} />
                    <Divider sx={{ my: 2, borderColor: theme.color.neutral.lightened }} />
                  </>
                ) : !menu ? (
                  <Box px={4}>
                    <Skeleton height={36} />
                    <Skeleton height={36} />
                    <Skeleton height={36} />
                  </Box>
                ) : null}
                {menu ? (
                  <MenuSections sections={[{ label: "Wildflower", items: menu.wildflower }]} path={path} />
                ) : null}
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
                      if (inAdmin) router.push(ownSchool ? ownSchool.home : "/network");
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

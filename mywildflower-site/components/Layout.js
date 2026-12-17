import { useState } from "react";
import { Box } from "@mui/material";
import { styled } from "@mui/material/styles";
import { useUserContext } from "../lib/useUserContext";
import { getCookie } from "cookies-next";
import { getScreenSize } from "../hooks/react-responsive";
import Nav from "./Nav";
import AppBar from "./AppBar";
import { Icon, Stack } from "@components/ui";
import { useRouter } from "next/router";
import { theme } from "../styles/theme";

const MainContent = styled(Box, {
  shouldForwardProp: (prop) => prop !== "hasNav",
})(({ theme, hasNav }) => ({
  flexGrow: 1,
  // The room left for the side menu follows the window's width in CSS, the same rule the bars use (AppBar.js), so the
  // page and its bars can never disagree about which layout is showing.
  marginLeft: hasNav ? `${theme.util.drawerWidth}px` : 0,
  [`@media (max-width: ${theme.breakpoints.values.sm}px)`]: { marginLeft: 0 },
  minHeight: "100vh",
  width: "100%",
  // Lets wide content (scrollable tab rows) scroll inside the page instead of widening it.
  minWidth: 0,
}));

// The small-screen bar with the menu button. Always there for a signed-in person and shown by CSS, not by a width
// measured in JavaScript after the page has drawn (which left a moment, and some widths, where the bar and the page
// below it were laid out for different screens and the bar covered the page's top controls).
const SmallScreenBar = styled(Box)(({ theme }) => ({
  display: "none",
  [`@media (max-width: ${theme.breakpoints.values.sm}px)`]: { display: "block" },
}));

// A real button, so the menu opens from the keyboard (Enter or Space) and screen readers announce it.
const MenuButton = styled("button")(({ theme }) => ({
  display: "inline-flex",
  alignItems: "center",
  justifyContent: "center",
  width: 40,
  height: 40,
  margin: 0,
  padding: 0,
  border: "none",
  borderRadius: theme.radius.md,
  background: "transparent",
  cursor: "pointer",
  "&:focus-visible": { outline: `2px solid ${theme.color.primary.text}`, outlineOffset: 2 },
}));

const Layout = ({ children }) => {
  const router = useRouter();
  const { isLoggedIn } = useUserContext();
  const { screenSize } = getScreenSize();

  const routesWithNoNav = [
    "/welcome",
    "/login",
    "/logged-out",
    "/reset-password",
    "/privacy",
    "/terms-of-use",
  ];
  const showNav = !routesWithNoNav.some((route) =>
    router.pathname.startsWith(route)
  );

  const [navOpen, setNavOpen] = useState(false);
  // Only hide nav if there's definitely no token

  const logo = "/assets/images/wildflower-logo.png";

  // console.log({ showNav });
  // console.log({ navOpen });

  return (
    <Box sx={{ display: "flex" }}>
      {isLoggedIn ? (
        <SmallScreenBar>
          <AppBar>
            <Stack direction="row" alignItems="center" spacing={4}>
              <MenuButton
                type="button"
                aria-label={navOpen ? "Close navigation" : "Open navigation"}
                aria-expanded={navOpen}
                aria-controls="main-navigation"
                onClick={() => setNavOpen(!navOpen)}
              >
                <Icon type="menu" />
              </MenuButton>
              <img src={logo} alt="Wildflower Logo" style={{ height: "32px" }} />
            </Stack>
          </AppBar>
        </SmallScreenBar>
      ) : null}

      {isLoggedIn && showNav && (
        <Nav toggleNavOpen={() => setNavOpen(!navOpen)} navOpen={navOpen} />
      )}
      <MainContent hasNav={isLoggedIn && showNav}>
        {children}
      </MainContent>
    </Box>
  );
};

export default Layout;

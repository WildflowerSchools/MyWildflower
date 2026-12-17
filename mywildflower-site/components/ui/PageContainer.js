import { useState } from "react";
import { styled, css } from "@mui/material/styles";

import { user } from "../../lib/utils/fake-data";
import { theme } from "../../styles/theme";
import { getScreenSize } from "../../hooks/react-responsive";

import { Box, Grid, Card, Stack, Icon, Typography, Spinner } from "./index";
import Nav from "../Nav";
import Header from "../Header";

// NOTE: This is not included in storybook

const PageWrapper = styled(Box)`
  display: flex;
`;
const PageContent = styled(Box)`
  flex-grow: 1;
  padding: ${({ theme }) => theme.util.buffer * 6}px;
  overflow-y: hidden;
`;

const PageContainer = ({
  children,
  isLoading,
  hideNav,
  title,
  isAdmin,
  ...props
}) => {
  const { screenSize } = getScreenSize();
  //TODO: Get this data from the backend
  const SSJAbandonProcessStarted = false;

  return (
    <>
      <PageWrapper>
        {SSJAbandonProcessStarted ? (
          <>
            <Header />
            <PageContent
              sx={{
                // One bar above the page on a wide screen, two on a small one. Decided by the window's width in CSS,
                // the same rule the bars themselves follow, so the page always starts below them.
                marginTop: `${theme.util.appBarHeight}px`,
                [`@media (max-width: ${theme.breakpoints.values.sm}px)`]: { marginTop: `${theme.util.appBarHeight * 2}px` },
              }}
            >
              <Grid container alignItems="center" justifyContent="center">
                <Grid item xs={12} sm={6} md={5} lg={4}>
                  <Card>
                    <Stack spacing={6}>
                      <Icon type="windowClose" variant="primary" size="large" />
                      <Typography variant="h4" bold>
                        You abandoned your School Startup Journey
                      </Typography>
                      <Typography variant="bodyLarge" lightened>
                        We're sorry to see you go. If it looks like you may
                        start a different Montessori school in the future, we
                        hope you choose Wildflower Schools.
                      </Typography>
                      <Card variant="primaryLightened" size="small">
                        <Typography variant="bodySmall">
                          Email rengage@wildflowerschools.org to talk to someone
                          about working with Wildflowers again.
                        </Typography>
                      </Card>
                    </Stack>
                  </Card>
                </Grid>
              </Grid>
            </PageContent>
          </>
        ) : (
          <>
            {/* No title bar across the top: every page already names itself in its own heading.
                On a phone the menu bar (Layout) still sits at the top, so the page starts below it. */}
            <PageContent
              sx={{
                // No bar above the page on a wide screen, the menu bar on a small one. Decided by the window's width
                // in CSS, the same rule the bar itself follows (Layout.js), so the page always starts below it.
                marginTop: 0,
                [`@media (max-width: ${theme.breakpoints.values.sm}px)`]: { marginTop: `${theme.util.appBarHeight}px` },
              }}
              {...props}
            >
              {isLoading ? (
                <Box
                  sx={{
                    flexGrow: "1",
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "center",
                    height: `calc(100vh - ${theme.util.appBarHeight}px)`,
                  }}
                >
                  <Spinner />
                </Box>
              ) : (
                children
              )}
            </PageContent>
          </>
        )}
      </PageWrapper>
    </>
  );
};

export default PageContainer;

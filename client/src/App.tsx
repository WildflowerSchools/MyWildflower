import { Switch, Route, useLocation } from "wouter";
import { queryClient } from "./lib/queryClient";
import { QueryClientProvider } from "@tanstack/react-query";
import { Toaster } from "@/components/ui/toaster";
import { TooltipProvider } from "@/components/ui/tooltip";
import { useAuth } from "@/hooks/useAuth";
import { Component, lazy, Suspense, useEffect, type ComponentType, type ReactNode } from "react";
import "./lib/i18n"; // Initialize i18n

import Landing from "@/pages/landing";
import NotFound from "@/pages/not-found";

// Each tool's pages are fetched when someone opens that tool, not all at once. Before, everything here was one file of
// about 1.3 MB: a teacher opening the Facilities Toolkit also downloaded the board tool and every page of the older
// school app (families, billing, classrooms, messages), and the other way round.
//
// A page that fails to arrive is nearly always a chunk from before a publish that is no longer on the server. The page
// is then loaded afresh once, which fetches the new list of files; a second failure is shown rather than looped on.
const RELOADED = "mw-chunk-reload";
function page<T extends ComponentType<any>>(load: () => Promise<T>) {
  return lazy(() =>
    load().then(
      (component) => { try { sessionStorage.removeItem(RELOADED); } catch { /* private mode */ } return { default: component }; },
      (err) => {
        let again = false;
        try { again = !sessionStorage.getItem(RELOADED); if (again) sessionStorage.setItem(RELOADED, "1"); } catch { /* private mode */ }
        if (again) { window.location.reload(); return new Promise<{ default: T }>(() => {}); }
        throw err;
      },
    ),
  );
}

const Dashboard = page(() => import("@/pages/dashboard").then((m) => m.default));
const FamiliesPage = page(() => import("@/pages/families").then((m) => m.default));
const FamilyDetailsPage = page(() => import("@/pages/family-details").then((m) => m.default));
const FamilyBillingPage = page(() => import("@/pages/family-billing").then((m) => m.default));
const ChildDetailsPage = page(() => import("@/pages/child-details").then((m) => m.default));
const ClassroomsPage = page(() => import("@/pages/classrooms").then((m) => m.default));
const ClassroomDetailPage = page(() => import("@/pages/classroom-detail").then((m) => m.default));
const SchoolSettingsPage = page(() => import("@/pages/school-settings").then((m) => m.default));
const UserSettingsPage = page(() => import("@/pages/user-settings").then((m) => m.default));
const StaffRolesPage = page(() => import("@/pages/staff-roles").then((m) => m.default));
const MessagesPage = page(() => import("@/pages/messages").then((m) => m.default));
const TasksPage = page(() => import("@/pages/tasks").then((m) => m.default));
const AcceptInvitationPage = page(() => import("@/pages/accept-invitation").then((m) => m.default));
const SignInPage = page(() => import("@/facilities/pages").then((m) => m.SignInPage));
const ProjectsPage = page(() => import("@/facilities/pages").then((m) => m.ProjectsPage));
const ProjectPage = page(() => import("@/facilities/pages").then((m) => m.ProjectPage));
const GuidancePage = page(() => import("@/facilities/pages").then((m) => m.GuidancePage));
const BoardConfirmEmailPage = page(() => import("@/board/pages").then((m) => m.BoardConfirmEmailPage));
const BoardSignInPage = page(() => import("@/board/pages").then((m) => m.BoardSignInPage));
const BoardsPage = page(() => import("@/board/pages").then((m) => m.BoardsPage));
const PublicBoardPage = page(() => import("@/board/pages").then((m) => m.PublicBoardPage));
const BoardPage = page(() => import("@/board/board").then((m) => m.BoardPage));
const MemberPage = page(() => import("@/board/board").then((m) => m.MemberPage));
const PrepareFinancialUpdate = page(() => import("@/board/PrepareFinancialUpdate").then((m) => m.PrepareFinancialUpdate));
const FinancialDeskPage = page(() => import("@/board/FinancialDesk").then((m) => m.FinancialDeskPage));
const MeetingPage = page(() => import("@/board/meeting").then((m) => m.MeetingPage));

/** Shown for the moment a tool's pages are on their way. */
function PageLoading() {
  return <div role="status" aria-live="polite" style={{ padding: 32, textAlign: "center", color: "#566c66" }}>Loading the page…</div>;
}

/** A page that could not be fetched even after one fresh load: say so, with a way to try again. */
class PageLoadBoundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() { return { failed: true }; }
  render() {
    if (!this.state.failed) return this.props.children;
    return (
      <div role="alert" style={{ padding: 32, textAlign: "center" }}>
        <p>This page could not be loaded. Check your connection, then try again.</p>
        <button type="button" onClick={() => window.location.reload()} style={{ marginTop: 12, padding: "8px 16px", borderRadius: 8, border: "1px solid #294844", background: "#fff", cursor: "pointer" }}>Try again</button>
      </div>
    );
  }
}

function RedirectTo({ to }: { to: string }) {
  const [, setLocation] = useLocation();
  useEffect(() => {
    setLocation(to, { replace: true });
  }, [setLocation, to]);
  return null;
}

function RequireFacilitiesAuth({ component: Page }: { component: ComponentType }) {
  const { isAuthenticated, isLoading } = useAuth();
  const [location] = useLocation();
  if (isLoading) return null;
  if (!isAuthenticated) {
    const nextPath = `${location}${window.location.search}`;
    return <RedirectTo to={`/facilities?next=${encodeURIComponent(nextPath)}`} />;
  }
  return <Page />;
}

function RequireBoardAuth({ component: Page }: { component: ComponentType }) {
  const { isAuthenticated, isLoading } = useAuth();
  const [location] = useLocation();
  if (isLoading) return null;
  if (!isAuthenticated) {
    const nextPath = `${location}${window.location.search}`;
    return <RedirectTo to={`/board/sign-in?next=${encodeURIComponent(nextPath)}`} />;
  }
  return <Page />;
}

function Router() {
  const { isAuthenticated, isLoading } = useAuth();

  return (
    <Switch>
      {/* Public routes */}
      <Route path="/fullapp/accept-invitation" component={AcceptInvitationPage} />
      <Route path="/" component={Landing} />
      <Route path="/fullapp" component={Landing} />

      {/* Facilities Toolkit routes */}
      <Route path="/facilities">
        {() => (isLoading ? null : isAuthenticated ? <ProjectsPage /> : <SignInPage />)}
      </Route>
      <Route path="/facilities/guidance">
        {() => <RequireFacilitiesAuth component={GuidancePage} />}
      </Route>
      <Route path="/facilities/:id">
        {() => <RequireFacilitiesAuth component={ProjectPage} />}
      </Route>

      {/* Board tool routes */}
      <Route path="/board/sign-in" component={BoardSignInPage} />
      <Route path="/board/confirm-email" component={BoardConfirmEmailPage} />
      <Route path="/board/public/:slug" component={PublicBoardPage} />
      <Route path="/board">
        {() => (isLoading ? null : isAuthenticated ? <BoardsPage /> : <BoardSignInPage />)}
      </Route>
      <Route path="/board/financial-update">
        {() => <RequireBoardAuth component={PrepareFinancialUpdate} />}
      </Route>
      <Route path="/board/:id/financial-updates">
        {() => <RequireBoardAuth component={FinancialDeskPage} />}
      </Route>
      <Route path="/board/:id/meetings/:mid">
        {() => <RequireBoardAuth component={MeetingPage} />}
      </Route>
      <Route path="/board/:id/people/:mid">
        {() => <RequireBoardAuth component={MemberPage} />}
      </Route>
      <Route path="/board/:id">
        {() => <RequireBoardAuth component={BoardPage} />}
      </Route>

      {isLoading || !isAuthenticated ? null : (
        <>
          <Route path="/fullapp/dashboard" component={Dashboard} />
          <Route path="/fullapp/families" component={FamiliesPage} />
          <Route path="/fullapp/families/:familyId" component={FamilyDetailsPage} />
          <Route path="/fullapp/families/:familyId/billing" component={FamilyBillingPage} />
          <Route path="/fullapp/children/:childId" component={ChildDetailsPage} />
          <Route path="/fullapp/classrooms" component={ClassroomsPage} />
          <Route path="/fullapp/classrooms/:classroomId" component={ClassroomDetailPage} />
          <Route path="/fullapp/messages" component={MessagesPage} />
          <Route path="/fullapp/tasks" component={TasksPage} />
          <Route path="/fullapp/staff-roles" component={StaffRolesPage} />
          <Route path="/fullapp/settings" component={UserSettingsPage} />
          <Route path="/fullapp/school-settings" component={SchoolSettingsPage} />
          {/* Add more authenticated routes here */}
        </>
      )}
      <Route component={NotFound} />
    </Switch>
  );
}

function App() {
  const [location] = useLocation();
  const isLightOnlyRoute =
    location.startsWith("/facilities") ||
    location.startsWith("/board") ||
    location.startsWith("/oauth");

  useEffect(() => {
    if (isLightOnlyRoute) {
      document.documentElement.classList.remove('dark');
      return;
    }

    // Enable dark mode for mobile and tablet devices automatically
    const isMobileOrTablet = window.innerWidth <= 1024;
    if (isMobileOrTablet) {
      document.documentElement.classList.add('dark');
    } else {
      document.documentElement.classList.remove('dark');
    }
    
    // Listen for window resize to toggle dark mode based on screen size
    const handleResize = () => {
      const isMobileOrTablet = window.innerWidth <= 1024;
      if (isMobileOrTablet) {
        document.documentElement.classList.add('dark');
      } else {
        document.documentElement.classList.remove('dark');
      }
    };
    
    window.addEventListener('resize', handleResize);
    return () => window.removeEventListener('resize', handleResize);
  }, [isLightOnlyRoute]);

  return (
    <QueryClientProvider client={queryClient}>
      <TooltipProvider>
        <Toaster />
        <PageLoadBoundary>
          <Suspense fallback={<PageLoading />}>
            <Router />
          </Suspense>
        </PageLoadBoundary>
      </TooltipProvider>
    </QueryClientProvider>
  );
}

export default App;

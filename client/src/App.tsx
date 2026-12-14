import { Switch, Route, useLocation } from "wouter";
import { queryClient } from "./lib/queryClient";
import { QueryClientProvider } from "@tanstack/react-query";
import { Toaster } from "@/components/ui/toaster";
import { TooltipProvider } from "@/components/ui/tooltip";
import { useAuth } from "@/hooks/useAuth";
import { useEffect } from "react";
import "./lib/i18n"; // Initialize i18n

import Dashboard from "@/pages/dashboard";
import Landing from "@/pages/landing";
import NotFound from "@/pages/not-found";
import FamiliesPage from "@/pages/families";
import FamilyDetailsPage from "@/pages/family-details";
import FamilyBillingPage from "@/pages/family-billing";
import ChildDetailsPage from "@/pages/child-details";
import ClassroomsPage from "@/pages/classrooms";
import ClassroomDetailPage from "@/pages/classroom-detail";
import SchoolSettingsPage from "@/pages/school-settings";
import UserSettingsPage from "@/pages/user-settings";
import StaffRolesPage from "@/pages/staff-roles";
import MessagesPage from "@/pages/messages";
import TasksPage from "@/pages/tasks";
import AcceptInvitationPage from "@/pages/accept-invitation";
import { SignInPage, ProjectsPage, ProjectPage, GuidancePage } from "@/facilities/pages";
import { BoardConfirmEmailPage, BoardSignInPage, BoardsPage, PublicBoardPage } from "@/board/pages";
import { BoardPage, MemberPage } from "@/board/board";
import { MeetingPage } from "@/board/meeting";

function RedirectTo({ to }: { to: string }) {
  const [, setLocation] = useLocation();
  useEffect(() => {
    setLocation(to, { replace: true });
  }, [setLocation, to]);
  return null;
}

function RequireFacilitiesAuth({ component: Component }: { component: () => JSX.Element }) {
  const { isAuthenticated, isLoading } = useAuth();
  const [location] = useLocation();
  if (isLoading) return null;
  if (!isAuthenticated) {
    const nextPath = `${location}${window.location.search}`;
    return <RedirectTo to={`/facilities?next=${encodeURIComponent(nextPath)}`} />;
  }
  return <Component />;
}

function RequireBoardAuth({ component: Component }: { component: () => JSX.Element }) {
  const { isAuthenticated, isLoading } = useAuth();
  const [location] = useLocation();
  if (isLoading) return null;
  if (!isAuthenticated) {
    const nextPath = `${location}${window.location.search}`;
    return <RedirectTo to={`/board/sign-in?next=${encodeURIComponent(nextPath)}`} />;
  }
  return <Component />;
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
        <Router />
      </TooltipProvider>
    </QueryClientProvider>
  );
}

export default App;

import { useAuth } from "@/hooks/useAuth";
import { useCurrentRole } from "@/hooks/useCurrentRole";
import { useViewModeClasses } from "@/hooks/useViewMode";
import TopNavigation from "@/components/layout/TopNavigation";
import Sidebar from "@/components/layout/Sidebar";
import MobileBottomNav from "@/components/layout/MobileBottomNav";
import { LoadingState } from "@/components/shared/LoadingState";
import SystemAdminView from "./SystemAdminView";
import SchoolAdminView from "./SchoolAdminView";

export default function SchoolSettingsPage() {
  const { user } = useAuth();
  const { currentRole, isLoading } = useCurrentRole();
  const { pageContainer, contentArea } = useViewModeClasses();

  if (!user || isLoading) {
    return <LoadingState type="spinner" message="Loading settings..." />;
  }

  const isSystemAdmin = currentRole?.roleName?.startsWith('sysadmin') || false;
  const isSchoolAdmin = currentRole?.roleName === 'educator_admin';

  const renderSettingsView = () => {
    // Debug: Add explicit check
    if (!currentRole) {
      return (
        <div className="p-8 text-center">
          <h2 className="text-lg font-semibold mb-2 wf-text-primary">No Role Found</h2>
          <p className="wf-text-secondary">
            Unable to determine your current role.
          </p>
        </div>
      );
    }

    if (isSystemAdmin) {
      return <SystemAdminView />;
    }
    
    if (isSchoolAdmin) {
      return <SchoolAdminView schoolId={currentRole.schoolId!} />;
    }

    return (
      <div className="p-8 text-center">
        <h2 className="text-lg font-semibold mb-2 wf-text-primary">Access Restricted</h2>
        <p className="wf-text-secondary">
          You don't have permission to access these settings.
        </p>
        <p className="text-sm wf-text-muted mt-2">
          Current role: {currentRole.roleName || 'Unknown'}
        </p>
      </div>
    );
  };

  // Get current school context (first school for now)
  const currentSchool = (user as any)?.schools?.[0];

  return (
    <div className={pageContainer + " h-full flex flex-col"}>
      <TopNavigation user={user} currentSchool={currentSchool} currentRole={currentRole} />
      
      <div className="flex-1 flex pt-16">
        <Sidebar currentRole={currentRole} />
        
        <main className="flex-1 overflow-y-auto wf-content-area">
          <div className={contentArea + " pb-20"}>
            <div className="max-w-7xl mx-auto">
              {renderSettingsView()}
            </div>
          </div>
        </main>
      </div>
      
      <MobileBottomNav currentRole={currentRole} />
    </div>
  );
}
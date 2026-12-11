import TopNavigation from "@/components/layout/TopNavigation";
import Sidebar from "@/components/layout/Sidebar";
import MobileBottomNav from "@/components/layout/MobileBottomNav";

interface AppLayoutProps {
  children: React.ReactNode;
  user: any;
  currentSchool?: any;
  currentRole?: any;
  disableRoleSelector?: boolean;
  fullBleed?: boolean;
}

export default function AppLayout({ children, user, currentSchool, currentRole, disableRoleSelector = false, fullBleed = false }: AppLayoutProps) {
  return (
    <div className="h-screen flex flex-col bg-white dark:bg-gray-900">
      <div className="h-16 flex-shrink-0">
        <TopNavigation user={user} currentSchool={currentSchool} currentRole={currentRole} disableRoleSelector={disableRoleSelector} />
      </div>
      
      <div className="flex-1 flex overflow-hidden">
        <Sidebar currentRole={currentRole} />
        
        <main className={`flex-1 lg:ml-64 ${fullBleed ? 'overflow-hidden' : 'overflow-y-auto bg-gray-50 dark:bg-gray-900'}`}>
          {fullBleed ? (
            children
          ) : (
            <div className="p-4 lg:p-6 pb-20">
              {children}
            </div>
          )}
        </main>
      </div>
      
      <MobileBottomNav currentRole={currentRole} />
    </div>
  );
}
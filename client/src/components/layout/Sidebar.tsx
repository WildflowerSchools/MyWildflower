import { cn } from "@/lib/utils";
import { Link, useLocation } from "wouter";
import { useTranslation } from "react-i18next";
import { useViewModeClasses } from "@/hooks/useViewMode";

interface SidebarProps {
  currentRole?: any;
}

export default function Sidebar({ currentRole }: SidebarProps) {
  const [location] = useLocation();
  const { t } = useTranslation();
  const { navLink, navLinkActive } = useViewModeClasses();
  
  const menuItems = [
    { icon: "fas fa-home", label: t("dashboard"), href: "/fullapp/dashboard" },
    { icon: "fas fa-users", label: t("families"), href: "/fullapp/families" },
    { icon: "fas fa-chalkboard-teacher", label: t("classrooms"), href: "/fullapp/classrooms" },
    { icon: "fas fa-user-plus", label: t("enrollment"), href: "/fullapp/enrollment" },
    { icon: "fas fa-comments", label: t("messages"), href: "/fullapp/messages" },
    { icon: "fas fa-credit-card", label: t("billing"), href: "/fullapp/billing" },
    { icon: "fas fa-user-tie", label: "Staff and Roles", href: "/fullapp/staff-roles" },
    { icon: "fas fa-tasks", label: t("tasks"), href: "/fullapp/tasks" },
    { icon: "fas fa-book", label: t("knowledge"), href: "/fullapp/knowledge" },
  ];

  // Show settings for all roles - no need to hide based on role type
  const showSchoolSettings = true;

  return (
    <aside className="w-64 wf-sidebar shadow-sm flex-shrink-0 hidden lg:block">
      <nav className="mt-8">
        {menuItems.map((item, index) => {
          const isActive = location === item.href || (location.startsWith(item.href) && item.href !== '/');
          return (
            <Link
              key={index}
              href={item.href}
              className={cn(
                "flex items-center px-6 py-3 wf-nav-link",
                isActive && "wf-nav-link-active"
              )}
            >
              <i className={`${item.icon} mr-3`}></i>
              <span>{item.label}</span>
            </Link>
          );
        })}
        
        {showSchoolSettings && (
          <div className="mt-4 pt-4 border-t border-gray-200">
            <Link
              href="/fullapp/settings"
              className={cn(
                "flex items-center px-6 py-3 wf-nav-link",
                (location === "/fullapp/settings" || location.startsWith("/fullapp/settings")) && "wf-nav-link-active"
              )}
            >
              <i className="fas fa-cog mr-3"></i>
              <span>{t("settings")}</span>
            </Link>
          </div>
        )}
      </nav>
    </aside>
  );
}

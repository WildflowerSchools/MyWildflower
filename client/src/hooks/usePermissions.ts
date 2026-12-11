import { useMemo } from "react";
import { useCurrentRole } from "@/hooks/useCurrentRole";
import { useAuth } from "@/hooks/useAuth";

// Define permission levels
export const PERMISSIONS = {
  // System admin permissions
  MANAGE_NETWORK: 'manage_network',
  MANAGE_ALL_SCHOOLS: 'manage_all_schools',
  MANAGE_SUBSIDY_DATA: 'manage_subsidy_data',
  VIEW_ALL_DATA: 'view_all_data',
  
  // School admin permissions
  MANAGE_SCHOOL: 'manage_school',
  MANAGE_STAFF: 'manage_staff',
  MANAGE_FAMILIES: 'manage_families',
  MANAGE_BILLING: 'manage_billing',
  MANAGE_CURRICULUM: 'manage_curriculum',
  
  // Teacher permissions
  VIEW_CLASSROOM: 'view_classroom',
  MANAGE_CLASSROOM: 'manage_classroom',
  CREATE_OBSERVATIONS: 'create_observations',
  VIEW_CHILDREN: 'view_children',
  
  // Parent permissions
  VIEW_OWN_CHILDREN: 'view_own_children',
  VIEW_OWN_BILLING: 'view_own_billing',
  MESSAGE_TEACHERS: 'message_teachers',
} as const;

type Permission = typeof PERMISSIONS[keyof typeof PERMISSIONS];

// Role to permissions mapping
const ROLE_PERMISSIONS: Record<string, Permission[]> = {
  // System admin roles
  sysadmin_administrator: Object.values(PERMISSIONS),
  sysadmin_finance: [
    PERMISSIONS.VIEW_ALL_DATA,
    PERMISSIONS.MANAGE_SUBSIDY_DATA,
  ],
  
  // School admin roles
  educator_admin: [
    PERMISSIONS.MANAGE_SCHOOL,
    PERMISSIONS.MANAGE_STAFF,
    PERMISSIONS.MANAGE_FAMILIES,
    PERMISSIONS.MANAGE_BILLING,
    PERMISSIONS.MANAGE_CURRICULUM,
    PERMISSIONS.VIEW_CLASSROOM,
    PERMISSIONS.VIEW_CHILDREN,
  ],
  
  // Teacher roles
  educator_lead_teacher: [
    PERMISSIONS.MANAGE_CLASSROOM,
    PERMISSIONS.CREATE_OBSERVATIONS,
    PERMISSIONS.VIEW_CHILDREN,
    PERMISSIONS.MESSAGE_TEACHERS,
  ],
  educator_assistant_teacher: [
    PERMISSIONS.VIEW_CLASSROOM,
    PERMISSIONS.CREATE_OBSERVATIONS,
    PERMISSIONS.VIEW_CHILDREN,
    PERMISSIONS.MESSAGE_TEACHERS,
  ],
  
  // Parent role
  parent_guardian: [
    PERMISSIONS.VIEW_OWN_CHILDREN,
    PERMISSIONS.VIEW_OWN_BILLING,
    PERMISSIONS.MESSAGE_TEACHERS,
  ],
};

export function usePermissions() {
  const { currentRole } = useCurrentRole();
  const { user } = useAuth();

  const permissions = useMemo(() => {
    if (!currentRole?.roleName) return [];
    
    // Get base permissions for the role
    const basePermissions = ROLE_PERMISSIONS[currentRole.roleName] || [];
    
    // Add any role-specific overrides here
    // For example, a teacher might only have permissions for their assigned classroom
    
    return basePermissions;
  }, [currentRole]);

  const hasPermission = (permission: Permission): boolean => {
    return permissions.includes(permission);
  };

  const hasAnyPermission = (...checkPermissions: Permission[]): boolean => {
    return checkPermissions.some((permission) => permissions.includes(permission));
  };

  const hasAllPermissions = (...checkPermissions: Permission[]): boolean => {
    return checkPermissions.every((permission) => permissions.includes(permission));
  };

  // Convenience checks
  const isSystemAdmin = currentRole?.roleName?.startsWith('sysadmin') || false;
  const isSchoolAdmin = currentRole?.roleName === 'educator_admin';
  const isTeacher = currentRole?.roleName?.includes('teacher') || false;
  const isParent = currentRole?.roleName === 'parent_guardian';

  // Check if user has access to a specific school
  const hasSchoolAccess = (schoolId: string): boolean => {
    if (isSystemAdmin) return true; // System admins can access all schools
    return currentRole?.schoolId === schoolId;
  };

  // Check if user has access to a specific classroom
  const hasClassroomAccess = (classroomId: string): boolean => {
    if (isSystemAdmin || isSchoolAdmin) return true;
    if (isTeacher) return currentRole?.classroomId === classroomId;
    // Parents would need additional logic to check their children's classrooms
    return false;
  };

  return {
    permissions,
    hasPermission,
    hasAnyPermission,
    hasAllPermissions,
    isSystemAdmin,
    isSchoolAdmin,
    isTeacher,
    isParent,
    hasSchoolAccess,
    hasClassroomAccess,
    currentRole,
    user,
  };
}
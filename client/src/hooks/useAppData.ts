import { useQuery } from "@tanstack/react-query";
import { useAuth } from "@/hooks/useAuth";

interface AppData {
  // Core entities
  schools: any[];
  classrooms: any[];
  enrollments: any[];
  families: any[];
  children: any[];
  
  // Staff and users
  users: any[];
  userRoles: any[];
  roleDefinitions: any[];
  
  // Academic data
  schoolYears: any[];
  schedules: any[];
  lessons: any[];
  observations: any[];
  
  // Communication
  tasks: any[];
  messages: any[];
  
  // System data
  userInvitations: any[];
  networkUsers: any[];
  
  // Loading states
  isLoading: boolean;
  error: any;
}

/**
 * Central hook for loading all application data upfront
 * This eliminates the need for multiple API calls throughout the app
 * and enables efficient client-side filtering
 */
export function useAppData(): AppData {
  const { user } = useAuth();
  
  // Get current role to determine data scope
  const { data: currentRole } = useQuery({
    queryKey: ["/api/user/current-role"],
    enabled: !!user,
  });

  const isSystemAdmin = (currentRole as any)?.roleName?.startsWith('sysadmin');
  const schoolId = (currentRole as any)?.schoolId;
  
  // Load all schools (for system admin) or current school data
  const { data: schools = [], isLoading: schoolsLoading } = useQuery<any[]>({
    queryKey: ["/api/schools"],
    enabled: !!user,
  });

  // Load all classrooms across schools for system admin, or school-specific
  const { data: classrooms = [], isLoading: classroomsLoading } = useQuery<any[]>({
    queryKey: isSystemAdmin ? ["/api/classrooms"] : ["/api/schools", schoolId, "classrooms"],
    enabled: !!user && (isSystemAdmin || !!schoolId),
  });

  // Load all enrollments
  const { data: enrollments = [], isLoading: enrollmentsLoading } = useQuery<any[]>({
    queryKey: isSystemAdmin ? ["/api/enrollments"] : ["/api/schools", schoolId, "enrollments"],
    enabled: !!user && (isSystemAdmin || !!schoolId),
  });

  // Load all families
  const { data: families = [], isLoading: familiesLoading } = useQuery<any[]>({
    queryKey: isSystemAdmin ? ["/api/families"] : ["/api/schools", schoolId, "families"],
    enabled: !!user && (isSystemAdmin || !!schoolId),
  });

  // Load all children
  const { data: children = [], isLoading: childrenLoading } = useQuery<any[]>({
    queryKey: isSystemAdmin ? ["/api/children"] : ["/api/schools", schoolId, "children"],
    enabled: !!user && (isSystemAdmin || !!schoolId),
  });

  // Load user and role data
  const { data: users = [], isLoading: usersLoading } = useQuery<any[]>({
    queryKey: isSystemAdmin ? ["/api/users/network"] : ["/api/schools", schoolId, "users"],
    enabled: !!user && (isSystemAdmin || !!schoolId),
  });

  const { data: userRoles = [], isLoading: userRolesLoading } = useQuery<any[]>({
    queryKey: ["/api/user/roles"],
    enabled: !!user,
  });

  const { data: roleDefinitions = [], isLoading: roleDefinitionsLoading } = useQuery<any[]>({
    queryKey: ["/api/role-definitions"],
    enabled: !!user,
  });

  // Load academic data
  const { data: schoolYears = [], isLoading: schoolYearsLoading } = useQuery<any[]>({
    queryKey: isSystemAdmin ? ["/api/school-years"] : ["/api/schools", schoolId, "school-years"],
    enabled: !!user && (isSystemAdmin || !!schoolId),
  });

  const { data: schedules = [], isLoading: schedulesLoading } = useQuery<any[]>({
    queryKey: isSystemAdmin ? ["/api/schedules"] : ["/api/schools", schoolId, "schedules"],
    enabled: !!user && (isSystemAdmin || !!schoolId),
  });

  const { data: lessons = [], isLoading: lessonsLoading } = useQuery<any[]>({
    queryKey: ["/api/lessons"],
    enabled: !!user,
  });

  const { data: observations = [], isLoading: observationsLoading } = useQuery<any[]>({
    queryKey: isSystemAdmin ? ["/api/observations"] : ["/api/schools", schoolId, "observations"],
    enabled: !!user && (isSystemAdmin || !!schoolId),
  });

  // Load communication data
  const { data: tasks = [], isLoading: tasksLoading } = useQuery<any[]>({
    queryKey: ["/api/tasks/my"],
    enabled: !!user,
  });

  const { data: messages = [], isLoading: messagesLoading } = useQuery<any[]>({
    queryKey: ["/api/messages"],
    enabled: !!user,
  });

  // Load system admin data
  const { data: userInvitations = [], isLoading: invitationsLoading } = useQuery<any[]>({
    queryKey: ["/api/user-invitations"],
    enabled: isSystemAdmin,
  });

  const { data: networkUsers = [], isLoading: networkUsersLoading } = useQuery<any[]>({
    queryKey: ["/api/users/network"],
    enabled: isSystemAdmin,
  });

  // Combine all loading states
  const isLoading = 
    schoolsLoading ||
    classroomsLoading ||
    enrollmentsLoading ||
    familiesLoading ||
    childrenLoading ||
    usersLoading ||
    userRolesLoading ||
    roleDefinitionsLoading ||
    schoolYearsLoading ||
    schedulesLoading ||
    lessonsLoading ||
    observationsLoading ||
    tasksLoading ||
    messagesLoading ||
    (isSystemAdmin && (invitationsLoading || networkUsersLoading));

  return {
    // Core entities
    schools,
    classrooms,
    enrollments,
    families,
    children,
    
    // Staff and users
    users,
    userRoles,
    roleDefinitions,
    
    // Academic data
    schoolYears,
    schedules,
    lessons,
    observations,
    
    // Communication
    tasks,
    messages,
    
    // System data
    userInvitations,
    networkUsers,
    
    // Loading states
    isLoading,
    error: null, // We could collect all errors here if needed
  };
}
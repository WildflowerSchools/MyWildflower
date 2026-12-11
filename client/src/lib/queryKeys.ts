// Centralized query key management for React Query
// This ensures consistent cache invalidation and prevents typos

export const QUERY_KEYS = {
  // Auth
  currentUser: ['auth', 'user'] as const,
  userRoles: ['user', 'roles'] as const,
  currentRole: ['user', 'current-role'] as const,
  
  // Users
  users: {
    all: ['users'] as const,
    detail: (id: string) => ['users', id] as const,
    network: ['users', 'network'] as const,
    invitations: ['user-invitations'] as const,
  },
  
  // Schools
  schools: {
    all: ['schools'] as const,
    detail: (id: string) => ['schools', id] as const,
    years: (schoolId: string) => ['schools', schoolId, 'years'] as const,
  },
  
  // School Years
  schoolYears: {
    all: ['school-years'] as const,
    detail: (id: string) => ['school-years', id] as const,
    closures: (yearId: string) => ['school-years', yearId, 'closures'] as const,
  },
  
  // Calendar Closures
  closures: {
    all: ['calendar-closures'] as const,
    byYear: (yearId: string) => ['calendar-closures', 'year', yearId] as const,
  },
  
  // Classrooms
  classrooms: {
    all: ['classrooms'] as const,
    bySchool: (schoolId: string) => ['classrooms', 'school', schoolId] as const,
    detail: (id: string) => ['classrooms', id] as const,
    schedules: (classroomId: string) => ['classrooms', classroomId, 'schedules'] as const,
    children: (classroomId: string) => ['classrooms', classroomId, 'children'] as const,
  },
  
  // Families
  families: {
    all: ['families'] as const,
    bySchool: (schoolId: string) => ['families', 'school', schoolId] as const,
    detail: (id: string) => ['families', id] as const,
    children: (familyId: string) => ['families', familyId, 'children'] as const,
    guardians: (familyId: string) => ['families', familyId, 'guardians'] as const,
    billing: (familyId: string) => ['families', familyId, 'billing'] as const,
  },
  
  // Children
  children: {
    all: ['children'] as const,
    detail: (id: string) => ['children', id] as const,
    enrollments: (childId: string) => ['children', childId, 'enrollments'] as const,
    attendance: (childId: string) => ['children', childId, 'attendance'] as const,
    observations: (childId: string) => ['children', childId, 'observations'] as const,
  },
  
  // Billing
  billing: {
    setup: (schoolId: string) => ['billing', 'setup', schoolId] as const,
    invoices: {
      all: ['invoices'] as const,
      byFamily: (familyId: string) => ['invoices', 'family', familyId] as const,
    },
    payments: {
      all: ['payments'] as const,
      byFamily: (familyId: string) => ['payments', 'family', familyId] as const,
    },
    subsidies: {
      programs: ['subsidy-programs'] as const,
      rates: ['subsidy-rates'] as const,
      assignments: (childId: string) => ['subsidy-assignments', childId] as const,
    },
  },
  
  // Messaging
  channels: {
    all: ['channels'] as const,
    my: ['channels', 'my'] as const,
    detail: (id: string) => ['channels', id] as const,
    messages: (channelId: string) => ['channels', channelId, 'messages'] as const,
  },
  
  // Tasks
  tasks: {
    all: ['tasks'] as const,
    my: ['tasks', 'my'] as const,
    detail: (id: string) => ['tasks', id] as const,
  },
  
  // Settings
  settings: {
    roleDefinitions: ['role-definitions'] as const,
    genders: ['genders'] as const,
    languages: ['languages'] as const,
    raceEthnicities: ['race-ethnicities'] as const,
  },
  
  // Observations & Lessons
  lessons: {
    all: ['lessons'] as const,
    byChild: (childId: string) => ['lessons', 'child', childId] as const,
    observations: (lessonId: string) => ['lessons', lessonId, 'observations'] as const,
  },
} as const;

// Helper function to invalidate related queries
export function getRelatedQueryKeys(entity: string, id?: string): readonly (readonly string[])[] {
  switch (entity) {
    case 'user':
      return [
        QUERY_KEYS.users.all,
        ...(id ? [QUERY_KEYS.users.detail(id)] : []),
        QUERY_KEYS.users.network,
      ];
    
    case 'school':
      return [
        QUERY_KEYS.schools.all,
        ...(id ? [
          QUERY_KEYS.schools.detail(id),
          QUERY_KEYS.schools.years(id),
          QUERY_KEYS.classrooms.bySchool(id),
          QUERY_KEYS.families.bySchool(id),
        ] : []),
      ];
    
    case 'classroom':
      return [
        QUERY_KEYS.classrooms.all,
        ...(id ? [
          QUERY_KEYS.classrooms.detail(id),
          QUERY_KEYS.classrooms.schedules(id),
          QUERY_KEYS.classrooms.children(id),
        ] : []),
      ];
    
    case 'family':
      return [
        QUERY_KEYS.families.all,
        ...(id ? [
          QUERY_KEYS.families.detail(id),
          QUERY_KEYS.families.children(id),
          QUERY_KEYS.families.guardians(id),
          QUERY_KEYS.families.billing(id),
          QUERY_KEYS.billing.invoices.byFamily(id),
        ] : []),
      ];
    
    case 'child':
      return [
        QUERY_KEYS.children.all,
        ...(id ? [
          QUERY_KEYS.children.detail(id),
          QUERY_KEYS.children.enrollments(id),
          QUERY_KEYS.children.attendance(id),
          QUERY_KEYS.children.observations(id),
        ] : []),
      ];
    
    default:
      return [];
  }
}
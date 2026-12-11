import { apiRequest } from "./queryClient";

// Centralized API endpoints
export const API_ENDPOINTS = {
  // Auth
  AUTH_USER: '/api/auth/user',
  USER_ROLES: '/api/user/roles',
  CURRENT_ROLE: '/api/user/current-role',
  
  // Users
  USERS: '/api/users',
  USER_INVITATIONS: '/api/user-invitations',
  NETWORK_USERS: '/api/users/network',
  
  // Schools
  SCHOOLS: '/api/schools',
  SCHOOL_YEARS: '/api/school-years',
  CALENDAR_CLOSURES: '/api/calendar-closures',
  
  // Classrooms
  CLASSROOMS: '/api/classrooms',
  CLASSROOM_SCHEDULES: '/api/classroom-schedules',
  
  // Families & Children (spec v2.1)
  FAMILIES: '/api/families',
  CHILDREN: '/api/children',
  ADULT_FAMILY_MEMBERS: '/api/adult-family-members',
  GUARDIANS: '/api/guardians', // legacy alias — prefer ADULT_FAMILY_MEMBERS
  ADULT_SCHOOL_AFFILIATIONS: '/api/adult-school-affiliations',
  PEOPLE: '/api/people',
  DOCUMENTS: '/api/documents',
  ENROLLMENTS: '/api/enrollments',
  ATTENDANCE: '/api/attendance',
  
  // Billing & Subsidies
  BILLING_SETUPS: '/api/billing-setups',
  INVOICES: '/api/invoices',
  PAYMENTS: '/api/payments',
  SUBSIDY_PROGRAMS: '/api/subsidy-programs',
  SUBSIDY_RATES: '/api/subsidy-rates',
  
  // Messaging
  CHANNELS: '/api/channels',
  MESSAGES: '/api/messages',
  
  // Tasks
  TASKS: '/api/tasks',
  MY_TASKS: '/api/tasks/my',
  
  // Settings
  ROLE_DEFINITIONS: '/api/role-definitions',
  GENDERS: '/api/genders',
  LANGUAGES: '/api/languages',
  RACE_ETHNICITIES: '/api/race-ethnicities',
} as const;

// Type-safe API service
export const apiService = {
  // Auth methods
  auth: {
    getCurrentUser: () => apiRequest(API_ENDPOINTS.AUTH_USER),
    getUserRoles: () => apiRequest(API_ENDPOINTS.USER_ROLES),
    getCurrentRole: () => apiRequest(API_ENDPOINTS.CURRENT_ROLE),
    setCurrentRole: (roleId: string) => 
      apiRequest('/api/user/set-role', { method: 'POST', body: JSON.stringify({ roleId }) }),
  },

  // User methods
  users: {
    list: () => apiRequest(API_ENDPOINTS.USERS),
    get: (id: string) => apiRequest(`${API_ENDPOINTS.USERS}/${id}`),
    create: (data: any) => apiRequest(API_ENDPOINTS.USERS, { method: 'POST', body: JSON.stringify(data) }),
    update: (id: string, data: any) => 
      apiRequest(`${API_ENDPOINTS.USERS}/${id}`, { method: 'PATCH', body: JSON.stringify(data) }),
    delete: (id: string) => 
      apiRequest(`${API_ENDPOINTS.USERS}/${id}`, { method: 'DELETE' }),
    getNetworkUsers: () => apiRequest(API_ENDPOINTS.NETWORK_USERS),
  },

  // User invitations
  invitations: {
    list: () => apiRequest(API_ENDPOINTS.USER_INVITATIONS),
    create: (data: any) => 
      apiRequest(API_ENDPOINTS.USER_INVITATIONS, { method: 'POST', body: JSON.stringify(data) }),
    resend: (id: string) => 
      apiRequest(`${API_ENDPOINTS.USER_INVITATIONS}/${id}/resend`, { method: 'POST' }),
    revoke: (id: string) => 
      apiRequest(`${API_ENDPOINTS.USER_INVITATIONS}/${id}/cancel`, { method: 'PATCH' }),
  },



  // Role methods
  roles: {
    list: (schoolId?: string) => {
      const url = schoolId 
        ? `${API_ENDPOINTS.ROLE_DEFINITIONS}?schoolId=${schoolId}`
        : API_ENDPOINTS.ROLE_DEFINITIONS;
      return apiRequest(url);
    },
    getStaffAssignments: (schoolId: string) => 
      apiRequest(`/api/schools/${schoolId}/staff-assignments`),
  },

  // School methods
  schools: {
    list: () => apiRequest(API_ENDPOINTS.SCHOOLS),
    get: (id: string) => apiRequest(`${API_ENDPOINTS.SCHOOLS}/${id}`),
    create: (data: any) => apiRequest(API_ENDPOINTS.SCHOOLS, { method: 'POST', body: JSON.stringify(data) }),
    update: (id: string, data: any) => 
      apiRequest(`${API_ENDPOINTS.SCHOOLS}/${id}`, { method: 'PATCH', body: JSON.stringify(data) }),
    getYears: (schoolId: string) => 
      apiRequest(`${API_ENDPOINTS.SCHOOLS}/${schoolId}/school-years`),
  },

  // School year methods
  schoolYears: {
    list: () => apiRequest(API_ENDPOINTS.SCHOOL_YEARS),
    get: (id: string) => apiRequest(`${API_ENDPOINTS.SCHOOL_YEARS}/${id}`),
    create: (data: any) => 
      apiRequest(API_ENDPOINTS.SCHOOL_YEARS, { method: 'POST', body: JSON.stringify(data) }),
    update: (id: string, data: any) => 
      apiRequest(`${API_ENDPOINTS.SCHOOL_YEARS}/${id}`, { method: 'PATCH', body: JSON.stringify(data) }),
    getClosures: (yearId: string) => 
      apiRequest(`${API_ENDPOINTS.SCHOOL_YEARS}/${yearId}/closures`),
  },

  // Calendar closure methods
  closures: {
    list: () => apiRequest(API_ENDPOINTS.CALENDAR_CLOSURES),
    create: (data: any) => 
      apiRequest(API_ENDPOINTS.CALENDAR_CLOSURES, { method: 'POST', body: JSON.stringify(data) }),
    update: (id: string, data: any) => 
      apiRequest(`${API_ENDPOINTS.CALENDAR_CLOSURES}/${id}`, { method: 'PATCH', body: JSON.stringify(data) }),
    delete: (id: string) => 
      apiRequest(`${API_ENDPOINTS.CALENDAR_CLOSURES}/${id}`, { method: 'DELETE' }),
  },

  // Classroom methods
  classrooms: {
    list: (schoolId?: string) => {
      const url = schoolId 
        ? `${API_ENDPOINTS.CLASSROOMS}?schoolId=${schoolId}`
        : API_ENDPOINTS.CLASSROOMS;
      return apiRequest(url);
    },
    get: (id: string) => apiRequest(`${API_ENDPOINTS.CLASSROOMS}/${id}`),
    create: (data: any) => 
      apiRequest(API_ENDPOINTS.CLASSROOMS, { method: 'POST', body: JSON.stringify(data) }),
    update: (id: string, data: any) => 
      apiRequest(`${API_ENDPOINTS.CLASSROOMS}/${id}`, { method: 'PATCH', body: JSON.stringify(data) }),
    getSchedules: (classroomId: string) => 
      apiRequest(`${API_ENDPOINTS.CLASSROOMS}/${classroomId}/schedules`),
  },

  // Family methods
  families: {
    list: (schoolId?: string) => {
      const url = schoolId 
        ? `${API_ENDPOINTS.FAMILIES}?schoolId=${schoolId}`
        : API_ENDPOINTS.FAMILIES;
      return apiRequest(url);
    },
    get: (id: string) => apiRequest(`${API_ENDPOINTS.FAMILIES}/${id}`),
    create: (data: any) => 
      apiRequest(API_ENDPOINTS.FAMILIES, { method: 'POST', body: JSON.stringify(data) }),
    update: (id: string, data: any) => 
      apiRequest(`${API_ENDPOINTS.FAMILIES}/${id}`, { method: 'PATCH', body: JSON.stringify(data) }),
    getChildren: (familyId: string) =>
      apiRequest(`${API_ENDPOINTS.FAMILIES}/${familyId}/children`),
    getAdultFamilyMembers: (familyId: string) =>
      apiRequest(`${API_ENDPOINTS.FAMILIES}/${familyId}/adult-family-members`),
    /** @deprecated Use getAdultFamilyMembers — kept for transitional callers. */
    getGuardians: (familyId: string) =>
      apiRequest(`${API_ENDPOINTS.FAMILIES}/${familyId}/adult-family-members`),
    addAdultFamilyMember: (familyId: string, data: any) =>
      apiRequest(`${API_ENDPOINTS.FAMILIES}/${familyId}/adult-family-members`, {
        method: 'POST', body: JSON.stringify(data),
      }),
    updateAdultFamilyMember: (id: string, data: any) =>
      apiRequest(`${API_ENDPOINTS.ADULT_FAMILY_MEMBERS}/${id}`, {
        method: 'PATCH', body: JSON.stringify(data),
      }),
    removeAdultFamilyMember: (id: string) =>
      apiRequest(`${API_ENDPOINTS.ADULT_FAMILY_MEMBERS}/${id}`, { method: 'DELETE' }),
  },

  // Adult School Affiliations
  adultSchoolAffiliations: {
    list: (params: { schoolId?: string; personId?: string; activeOnly?: boolean } = {}) => {
      const qs = new URLSearchParams();
      if (params.schoolId) qs.set('schoolId', params.schoolId);
      if (params.personId) qs.set('personId', params.personId);
      if (params.activeOnly) qs.set('activeOnly', 'true');
      const q = qs.toString();
      return apiRequest(`${API_ENDPOINTS.ADULT_SCHOOL_AFFILIATIONS}${q ? `?${q}` : ''}`);
    },
    create: (data: any) =>
      apiRequest(API_ENDPOINTS.ADULT_SCHOOL_AFFILIATIONS, {
        method: 'POST', body: JSON.stringify(data),
      }),
    update: (id: string, data: any) =>
      apiRequest(`${API_ENDPOINTS.ADULT_SCHOOL_AFFILIATIONS}/${id}`, {
        method: 'PATCH', body: JSON.stringify(data),
      }),
    delete: (id: string) =>
      apiRequest(`${API_ENDPOINTS.ADULT_SCHOOL_AFFILIATIONS}/${id}`, { method: 'DELETE' }),
  },

  // Documents (polymorphic)
  documents: {
    list: (params: { ownerType?: string; ownerId?: string } = {}) => {
      const qs = new URLSearchParams();
      if (params.ownerType) qs.set('ownerType', params.ownerType);
      if (params.ownerId) qs.set('ownerId', params.ownerId);
      const q = qs.toString();
      return apiRequest(`${API_ENDPOINTS.DOCUMENTS}${q ? `?${q}` : ''}`);
    },
    create: (data: any) =>
      apiRequest(API_ENDPOINTS.DOCUMENTS, { method: 'POST', body: JSON.stringify(data) }),
    delete: (id: string) =>
      apiRequest(`${API_ENDPOINTS.DOCUMENTS}/${id}`, { method: 'DELETE' }),
  },

  // Billing methods
  billing: {
    getSetup: (schoolId: string) => 
      apiRequest(`${API_ENDPOINTS.BILLING_SETUPS}?schoolId=${schoolId}`),
    createSetup: (data: any) => 
      apiRequest(API_ENDPOINTS.BILLING_SETUPS, { method: 'POST', body: JSON.stringify(data) }),
    updateSetup: (id: string, data: any) => 
      apiRequest(`${API_ENDPOINTS.BILLING_SETUPS}/${id}`, { method: 'PATCH', body: JSON.stringify(data) }),
    getInvoices: (familyId?: string) => {
      const url = familyId 
        ? `${API_ENDPOINTS.INVOICES}?familyId=${familyId}`
        : API_ENDPOINTS.INVOICES;
      return apiRequest(url);
    },
    getTuitionPlans: (schoolId: string) => 
      apiRequest(`/api/schools/${schoolId}/tuition-plans`),
    createTuitionPlan: (schoolId: string, data: any) => 
      apiRequest(`/api/schools/${schoolId}/tuition-plans`, { method: 'POST', body: JSON.stringify(data) }),
    updateTuitionPlan: (schoolId: string, planId: string, data: any) => 
      apiRequest(`/api/schools/${schoolId}/tuition-plans/${planId}`, { method: 'PATCH', body: JSON.stringify(data) }),
    getSlidingScalePolicies: (schoolId: string) => 
      apiRequest(`/api/schools/${schoolId}/sliding-scale-policies`),
    createSlidingScalePolicy: (schoolId: string, data: any) => 
      apiRequest(`/api/schools/${schoolId}/sliding-scale-policies`, { method: 'POST', body: JSON.stringify(data) }),
    updateSlidingScalePolicy: (schoolId: string, policyId: string, data: any) => 
      apiRequest(`/api/schools/${schoolId}/sliding-scale-policies/${policyId}`, { method: 'PATCH', body: JSON.stringify(data) }),
    getSubsidyPrograms: (schoolId: string) => 
      apiRequest(`/api/schools/${schoolId}/subsidy-programs`),
  },

  // Channel methods
  channels: {
    list: () => apiRequest(API_ENDPOINTS.CHANNELS),
    getMy: () => apiRequest(`${API_ENDPOINTS.CHANNELS}/my`),
    get: (id: string) => apiRequest(`${API_ENDPOINTS.CHANNELS}/${id}`),
    create: (data: any) => 
      apiRequest(API_ENDPOINTS.CHANNELS, { method: 'POST', body: JSON.stringify(data) }),
    update: (id: string, data: any) => 
      apiRequest(`${API_ENDPOINTS.CHANNELS}/${id}`, { method: 'PATCH', body: JSON.stringify(data) }),
    getMessages: (channelId: string) => 
      apiRequest(`${API_ENDPOINTS.CHANNELS}/${channelId}/messages`),
  },

  // Message methods
  messages: {
    create: (data: any) => 
      apiRequest(API_ENDPOINTS.MESSAGES, { method: 'POST', body: JSON.stringify(data) }),
    update: (id: string, data: any) => 
      apiRequest(`${API_ENDPOINTS.MESSAGES}/${id}`, { method: 'PATCH', body: JSON.stringify(data) }),
    delete: (id: string) => 
      apiRequest(`${API_ENDPOINTS.MESSAGES}/${id}`, { method: 'DELETE' }),
  },

  // Task methods
  tasks: {
    list: () => apiRequest(API_ENDPOINTS.TASKS),
    getMy: () => apiRequest(API_ENDPOINTS.MY_TASKS),
    get: (id: string) => apiRequest(`${API_ENDPOINTS.TASKS}/${id}`),
    create: (data: any) => 
      apiRequest(API_ENDPOINTS.TASKS, { method: 'POST', body: JSON.stringify(data) }),
    update: (id: string, data: any) => 
      apiRequest(`${API_ENDPOINTS.TASKS}/${id}`, { method: 'PATCH', body: JSON.stringify(data) }),
    complete: (id: string) => 
      apiRequest(`${API_ENDPOINTS.TASKS}/${id}/complete`, { method: 'POST' }),
  },

  // Settings methods
  settings: {
    getRoleDefinitions: () => apiRequest(API_ENDPOINTS.ROLE_DEFINITIONS),
    getGenders: () => apiRequest(API_ENDPOINTS.GENDERS),
    getLanguages: () => apiRequest(API_ENDPOINTS.LANGUAGES),
    getRaceEthnicities: () => apiRequest(API_ENDPOINTS.RACE_ETHNICITIES),
  },

  // Schedule methods
  schedules: {
    getClassroomSchedules: (schoolId: string) => 
      apiRequest(`/api/schools/${schoolId}/classroom-schedules`),
    createClassroomSchedule: (schoolId: string, data: any) => 
      apiRequest(`/api/schools/${schoolId}/classroom-schedules`, { method: 'POST', body: JSON.stringify(data) }),
    updateClassroomSchedule: (schoolId: string, scheduleId: string, data: any) => 
      apiRequest(`/api/schools/${schoolId}/classroom-schedules/${scheduleId}`, { method: 'PATCH', body: JSON.stringify(data) }),
    getProgramOfferings: (schoolId: string) => 
      apiRequest(`/api/schools/${schoolId}/program-offerings`),
    createProgramOffering: (schoolId: string, data: any) => 
      apiRequest(`/api/schools/${schoolId}/program-offerings`, { method: 'POST', body: JSON.stringify(data) }),
    updateProgramOffering: (schoolId: string, programId: string, data: any) => 
      apiRequest(`/api/schools/${schoolId}/program-offerings/${programId}`, { method: 'PATCH', body: JSON.stringify(data) }),
    getOperationalHours: (schoolId: string) => 
      apiRequest(`/api/schools/${schoolId}/operational-hours`),
  },

};
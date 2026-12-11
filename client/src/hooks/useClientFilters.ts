import { useMemo } from "react";

/**
 * Client-side filtering utilities for application data
 * Provides optimized filtering functions to work with the centralized data from useAppData
 */

export interface FilterOptions {
  searchTerm?: string;
  statusFilter?: string;
  classroomFilter?: string;
  levelFilter?: string;
  schoolFilter?: string;
  dateRange?: { start: Date; end: Date };
  roleFilter?: string;
}

export function useClientFilters(data: any[], filterOptions: FilterOptions = {}) {
  const {
    searchTerm = "",
    statusFilter = "all",
    classroomFilter = "all",
    levelFilter = "all",
    schoolFilter = "all",
    roleFilter = "all"
  } = filterOptions;

  const filteredData = useMemo(() => {
    return data.filter((item: any) => {
      // Search term filtering (works across multiple fields)
      if (searchTerm) {
        const searchLower = searchTerm.toLowerCase();
        const searchableFields = [
          item.name,
          item.title,
          item.firstName,
          item.lastName,
          item.email,
          item.description,
          item.family?.name,
          item.child?.firstName,
          item.child?.lastName,
          item.classroom?.name,
          item.school?.name
        ].filter(Boolean);
        
        const matchesSearch = searchableFields.some(field => 
          field?.toString().toLowerCase().includes(searchLower)
        );
        
        if (!matchesSearch) return false;
      }

      // Status filtering
      if (statusFilter !== "all" && item.status !== statusFilter) {
        return false;
      }

      // Classroom filtering
      if (classroomFilter !== "all") {
        const itemClassroomId = item.classroomId || item.classroom?.id;
        if (itemClassroomId !== classroomFilter) {
          return false;
        }
      }

      // Level filtering (for classrooms)
      if (levelFilter !== "all" && item.level !== levelFilter) {
        return false;
      }

      // School filtering
      if (schoolFilter !== "all") {
        const itemSchoolId = item.schoolId || item.school?.id;
        if (itemSchoolId !== schoolFilter) {
          return false;
        }
      }

      // Role filtering
      if (roleFilter !== "all") {
        const itemRole = item.roleName || item.role?.name;
        if (itemRole !== roleFilter) {
          return false;
        }
      }

      return true;
    });
  }, [data, searchTerm, statusFilter, classroomFilter, levelFilter, schoolFilter, roleFilter]);

  return filteredData;
}

/**
 * Specialized filter for families (groups enrollments by family)
 */
export function useFamilyFilters(enrollments: any[], filterOptions: FilterOptions = {}) {
  const familyGroups = useMemo(() => {
    return enrollments.reduce((acc: any, enrollment: any) => {
      const familyId = enrollment.family?.id;
      if (!familyId) return acc;
      
      if (!acc[familyId]) {
        acc[familyId] = {
          family: enrollment.family,
          children: [],
        };
      }
      acc[familyId].children.push({
        ...enrollment.child,
        classroom: enrollment.classroom,
        status: enrollment.status,
        enrollment: enrollment,
      });
      return acc;
    }, {});
  }, [enrollments]);

  const families = useMemo(() => Object.values(familyGroups), [familyGroups]);

  const filteredFamilies = useClientFilters(families, {
    ...filterOptions,
    // Custom family filtering logic
    searchTerm: filterOptions.searchTerm,
  });

  return filteredFamilies;
}

/**
 * Specialized filter for classroom statistics
 */
export function useClassroomStats(classrooms: any[], enrollments: any[]) {
  return useMemo(() => {
    return classrooms.map(classroom => {
      const classroomEnrollments = enrollments.filter(
        (e: any) => e.classroom?.id === classroom.id && e.status === "enrolled"
      );
      
      return {
        ...classroom,
        totalStudents: classroomEnrollments.length,
        enrollments: classroomEnrollments,
        ageRange: getAgeRange(classroom.level),
      };
    });
  }, [classrooms, enrollments]);
}

/**
 * Helper function to get age range for classroom levels
 */
function getAgeRange(level: string): string {
  switch (level) {
    case "infant": return "0-18 months";
    case "toddler": return "18 months - 3 years";
    case "primary": return "3-6 years";
    case "lower_elem": return "6-9 years";
    case "upper_elem": return "9-12 years";
    case "junior_high": return "12-15 years";
    case "high_school": return "15-18 years";
    default: return "Various";
  }
}

/**
 * Get unique filter options from data
 */
export function useFilterOptions(data: any[]) {
  return useMemo(() => {
    const statuses = Array.from(new Set(data.map(item => item.status).filter(Boolean)));
    const classrooms = Array.from(new Set(data.map(item => item.classroom?.name || item.classroomName).filter(Boolean)));
    const levels = Array.from(new Set(data.map(item => item.level).filter(Boolean)));
    const schools = Array.from(new Set(data.map(item => item.school?.name || item.schoolName).filter(Boolean)));
    const roles = Array.from(new Set(data.map(item => item.roleName || item.role?.name).filter(Boolean)));
    
    return {
      statuses,
      classrooms,
      levels,
      schools,
      roles,
    };
  }, [data]);
}
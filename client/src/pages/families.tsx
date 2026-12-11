import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { 
  Select, 
  SelectContent, 
  SelectItem, 
  SelectTrigger, 
  SelectValue 
} from "@/components/ui/select";
import { 
  Users, 
  Plus, 
  Search, 
  Mail, 
  Phone, 
  MapPin,
  Calendar,
  DollarSign,
  MessageCircle,
  GraduationCap
} from "lucide-react";
import { Link } from "wouter";
import { useAuth } from "@/hooks/useAuth";
import { useAppData } from "@/hooks/useAppData";
import { useFamilyFilters, useFilterOptions } from "@/hooks/useClientFilters";
import { useViewModeClasses, useConditionalStyles } from "@/hooks/useViewMode";
import TopNavigation from "@/components/layout/TopNavigation";
import Sidebar from "@/components/layout/Sidebar";
import MobileBottomNav from "@/components/layout/MobileBottomNav";

export default function FamiliesPage() {
  const { user } = useAuth();
  const { t } = useTranslation();
  const { 
    pageContainer, 
    contentArea, 
    cardClass, 
    buttonPrimary, 
    inputClass, 
    gridCols,
    statusEnrolled,
    statusProspective,

    isMobile 
  } = useViewModeClasses();
  
  // Load all application data centrally
  const { enrollments, classrooms, isLoading } = useAppData();

  // Get current role from API (keeping this for sidebar compatibility)
  const { data: currentRole } = useQuery({
    queryKey: ["/api/user/current-role"],
    enabled: !!user,
  });

  const [searchTerm, setSearchTerm] = useState("");
  const [statusFilter, setStatusFilter] = useState("all");
  const [classroomFilter, setClassroomFilter] = useState("all");

  // Apply client-side filtering
  // Note: enrollment shape now includes classroomYear info (schoolId, classroomId via join)
  const filteredFamilies = useFamilyFilters(enrollments, {
    searchTerm,
    statusFilter,
    classroomFilter,
  });

  // Get filter options from data
  const filterOptions = useFilterOptions(enrollments);

  const getStatusColor = (status: string) => {
    switch (status) {
      case "enrolled": return statusEnrolled;
      case "prospective": return statusProspective;
      case "withdrawn": return "wf-status-withdrawn";
      case "graduated": return "wf-status-graduated";
      default: return "wf-status-withdrawn";
    }
  };

  const getClassroomColor = (level: string) => {
    switch (level) {
      case "primary": return "bg-blue-100 text-blue-800 dark:bg-blue-900/20 dark:text-blue-400";
      case "toddler": return "bg-green-100 text-green-800 dark:bg-green-900/20 dark:text-green-400";
      case "lower_elem": return "bg-purple-100 text-purple-800 dark:bg-purple-900/20 dark:text-purple-400";
      case "upper_elem": return "bg-orange-100 text-orange-800 dark:bg-orange-900/20 dark:text-orange-400";
      default: return "bg-gray-100 text-gray-800 dark:bg-gray-800 dark:text-gray-300";
    }
  };

  const getFamilyInitials = (familyName: string) => {
    return familyName
      ?.split(" ")
      .map(word => word[0])
      .join("")
      .toUpperCase()
      .slice(0, 2) || "?";
  };

  if (isLoading) {
    return (
      <div className={pageContainer + " flex items-center justify-center"}>
        <div className="text-center">
          <div className="animate-spin rounded-full h-12 w-12 border-b-2 border-primary mx-auto"></div>
          <p className="mt-4 wf-text-secondary">{t("loading")}</p>
        </div>
      </div>
    );
  }

  return (
    <div className={pageContainer + " h-full flex flex-col"}>
      <TopNavigation user={user} currentSchool={null} currentRole={currentRole} />
      
      <div className="flex-1 flex pt-16">
        <Sidebar currentRole={currentRole} />
        
        <main className="flex-1 overflow-y-auto wf-content-area">
          <div className={contentArea + " pb-20"}>
            <div className="max-w-6xl mx-auto">
              {/* Page Header */}
              <div className="mb-6 sm:mb-8">
                <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between space-y-4 sm:space-y-0">
                  <div>
                    <h1 className="text-2xl sm:text-3xl font-bold wf-text-primary flex items-center">
                      <Users className="mr-2 sm:mr-3 h-6 w-6 sm:h-8 sm:w-8 text-primary" />
                      {t("families")}
                    </h1>
                    <p className="mt-1 sm:mt-2 text-sm sm:text-base wf-text-secondary">
                      {t("family_management")}
                    </p>
                  </div>
                  <Button className={buttonPrimary + " flex items-center w-full sm:w-auto justify-center sm:justify-start"}>
                    <Plus className="mr-2 h-4 w-4" />
                    <span className="sm:inline">{t("add")} {t("families")}</span>
                  </Button>
                </div>
              </div>

              {/* Filters and Search */}
              <Card className={cardClass + " mb-4 sm:mb-6"}>
                <CardContent className="p-4 sm:p-6">
                  <div className="space-y-4 sm:space-y-0 sm:grid sm:grid-cols-2 lg:grid-cols-4 sm:gap-4">
                    <div className="relative col-span-full sm:col-span-1">
                      <Search className="absolute left-3 top-3 h-4 w-4 text-gray-400" />
                      <Input
                        placeholder={t("search_families")}
                        value={searchTerm}
                        onChange={(e) => setSearchTerm(e.target.value)}
                        className="pl-10"
                      />
                    </div>
                    <Select value={statusFilter} onValueChange={setStatusFilter}>
                      <SelectTrigger>
                        <SelectValue placeholder={t("all_statuses")} />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="all">{t("all_statuses")}</SelectItem>
                        {filterOptions.statuses.map(status => (
                          <SelectItem key={status} value={status}>
                            {status.charAt(0).toUpperCase() + status.slice(1)}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                    <Select value={classroomFilter} onValueChange={setClassroomFilter}>
                      <SelectTrigger>
                        <SelectValue placeholder={t("all_classrooms")} />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="all">{t("all_classrooms")}</SelectItem>
                        {classrooms.map((classroom: any) => (
                          <SelectItem key={classroom.id} value={classroom.id}>
                            {classroom.name}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                    <div className="text-sm text-gray-600 dark:text-gray-400 flex items-center justify-center sm:justify-start bg-gray-50 dark:bg-gray-800 rounded p-2 sm:bg-transparent sm:p-0">
                      <span className="font-medium">{filteredFamilies.length}</span>
                      <span className="ml-1">{t("families_found")}</span>
                    </div>
                  </div>
                </CardContent>
              </Card>

              {/* Family List */}
              <div className="space-y-4">
                {filteredFamilies.map((familyGroup: any) => (
                  <Card key={familyGroup.family.id} className="hover:shadow-md transition-shadow">
                    <CardContent className="p-4 sm:p-6">
                      <div className="flex flex-col sm:flex-row sm:items-start space-y-4 sm:space-y-0 sm:space-x-4">
                        {/* Family Header - Mobile Optimized */}
                        <div className="flex items-center space-x-4 sm:flex-col sm:space-x-0 sm:space-y-2 sm:flex-shrink-0">
                          {/* Family Avatar */}
                          <div className="h-12 w-12 sm:h-16 sm:w-16 rounded-full bg-primary text-white dark:text-gray-200 flex items-center justify-center flex-shrink-0">
                            <span className="text-lg sm:text-xl font-medium">
                              {getFamilyInitials(familyGroup.family.name)}
                            </span>
                          </div>
                          
                          {/* Mobile: Family Name and Count inline with avatar */}
                          <div className="flex-1 sm:hidden">
                            <Link href={`/fullapp/families/${familyGroup.family.id}`}>
                              <h3 className="text-lg font-semibold text-gray-900 dark:text-gray-100 hover:text-blue-600 dark:hover:text-blue-400 cursor-pointer transition-colors">
                                {familyGroup.family.name || "Unnamed Family"}
                              </h3>
                            </Link>
                            <Badge className="bg-blue-100 text-blue-800 text-xs">
                              {familyGroup.children.length} {familyGroup.children.length === 1 ? "child" : "children"}
                            </Badge>
                          </div>
                        </div>

                        {/* Family Info */}
                        <div className="flex-1 min-w-0">
                          {/* Desktop: Family Name and Count */}
                          <div className="hidden sm:flex sm:items-center sm:space-x-3 sm:mb-3">
                            <Link href={`/fullapp/families/${familyGroup.family.id}`}>
                              <h3 className="text-lg font-semibold text-gray-900 dark:text-gray-100 hover:text-blue-600 dark:hover:text-blue-400 cursor-pointer transition-colors">
                                {familyGroup.family.name || "Unnamed Family"}
                              </h3>
                            </Link>
                            <Badge className="bg-blue-100 text-blue-800">
                              {familyGroup.children.length} {familyGroup.children.length === 1 ? "child" : "children"}
                            </Badge>
                          </div>

                          {/* Contact Info - Stack on mobile, grid on larger screens */}
                          <div className="space-y-2 sm:space-y-0 sm:grid sm:grid-cols-1 lg:grid-cols-3 sm:gap-4 text-sm text-gray-600 dark:text-gray-400 mb-4">
                            {familyGroup.family.email && (
                              <div className="flex items-center">
                                <Mail className="mr-2 h-4 w-4 flex-shrink-0" />
                                <span className="truncate">{familyGroup.family.email}</span>
                              </div>
                            )}
                            {familyGroup.family.phone && (
                              <div className="flex items-center">
                                <Phone className="mr-2 h-4 w-4 flex-shrink-0" />
                                {familyGroup.family.phone}
                              </div>
                            )}
                            {familyGroup.family.address && (
                              <div className="flex items-center">
                                <MapPin className="mr-2 h-4 w-4 flex-shrink-0" />
                                <span className="truncate">{familyGroup.family.address}</span>
                              </div>
                            )}
                          </div>

                          {/* Children */}
                          <div>
                            <h4 className="text-sm font-medium text-gray-900 dark:text-gray-100 mb-2">Children:</h4>
                            <div className="space-y-2 sm:grid sm:grid-cols-1 lg:grid-cols-2 sm:gap-3">
                              {familyGroup.children.map((child: any) => (
                                <Link key={child.id} href={`/fullapp/children/${child.id}`}>
                                  <div className="flex items-center justify-between p-3 bg-gray-50 dark:bg-gray-800 rounded-lg hover:bg-gray-100 dark:hover:bg-gray-700 cursor-pointer transition-colors">
                                    <div className="flex items-center space-x-3 min-w-0 flex-1">
                                      <GraduationCap className="h-4 w-4 text-gray-400 dark:text-gray-500 flex-shrink-0" />
                                      <span className="font-medium text-gray-900 dark:text-gray-100 truncate">
                                        {child.firstName} {child.lastName}
                                      </span>
                                      {child.classroom && (
                                        <Badge className={`${getClassroomColor(child.classroom.level)} flex-shrink-0 hidden sm:inline-flex`}>
                                          {child.classroom.name}
                                        </Badge>
                                      )}
                                    </div>
                                    <div className="flex items-center space-x-2 flex-shrink-0">
                                      {child.classroom && (
                                        <Badge className={`${getClassroomColor(child.classroom.level)} text-xs sm:hidden`}>
                                          {child.classroom.name}
                                        </Badge>
                                      )}
                                      <Badge className={`${getStatusColor(child.status)} text-xs`}>
                                        {child.status.replace('_', ' ').replace(/\b\w/g, (l: string) => l.toUpperCase())}
                                      </Badge>
                                    </div>
                                  </div>
                                </Link>
                              ))}
                            </div>
                          </div>
                        </div>

                        {/* Action Buttons - Mobile: horizontal, Desktop: vertical */}
                        <div className="flex flex-row sm:flex-col space-x-2 sm:space-x-0 sm:space-y-2 flex-shrink-0">
                          <Link href={`/fullapp/families/${familyGroup.family.id}`} className="flex-1 sm:flex-none">
                            <Button variant="outline" size="sm" className="w-full text-xs sm:text-sm">
                              <span className="sm:hidden">Details</span>
                              <span className="hidden sm:inline">View Details</span>
                            </Button>
                          </Link>
                          <Link href={`/fullapp/families/${familyGroup.family.id}/billing`} className="flex-1 sm:flex-none">
                            <Button variant="outline" size="sm" className="w-full text-xs sm:text-sm">
                              <DollarSign className="mr-1 sm:mr-2 h-3 w-3 sm:h-4 sm:w-4" />
                              Billing
                            </Button>
                          </Link>
                          <Button variant="outline" size="sm" className="flex-1 sm:flex-none w-full text-xs sm:text-sm">
                            <MessageCircle className="mr-1 sm:mr-2 h-3 w-3 sm:h-4 sm:w-4" />
                            <span className="sm:hidden">Msg</span>
                            <span className="hidden sm:inline">Message</span>
                          </Button>
                        </div>
                      </div>
                    </CardContent>
                  </Card>
                ))}

                {filteredFamilies.length === 0 && (
                  <Card>
                    <CardContent className="p-12 text-center">
                      <Users className="mx-auto h-12 w-12 text-gray-400 mb-4" />
                      <h3 className="text-lg font-medium text-gray-900 dark:text-gray-100 mb-2">No families found</h3>
                      <p className="text-gray-600 dark:text-gray-400 mb-4">
                        {searchTerm || statusFilter !== "all" || classroomFilter !== "all" 
                          ? "Try adjusting your search criteria" 
                          : "Get started by adding your first family"}
                      </p>
                      <Button>
                        <Plus className="mr-2 h-4 w-4" />
                        Add Family
                      </Button>
                    </CardContent>
                  </Card>
                )}
              </div>
            </div>
          </div>
        </main>
      </div>

      <MobileBottomNav currentRole={currentRole} />
    </div>
  );
}
import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { School, Calendar, Users, DollarSign, Clock } from "lucide-react";
import { apiService } from "@/lib/apiService";
import { QUERY_KEYS } from "@/lib/queryKeys";
import { LoadingState } from "@/components/shared/LoadingState";
import { useViewModeClasses } from "@/hooks/useViewMode";
import SchoolDetailsTab from "./tabs/SchoolDetailsTab";
import SchoolYearTab from "./tabs/SchoolYearTab";
import RolesTab from "./tabs/RolesTab";
import BillingTab from "./tabs/BillingTab";
import SchedulesTab from "./tabs/SchedulesTab";

interface SchoolAdminViewProps {
  schoolId: string;
}

export default function SchoolAdminView({ schoolId }: SchoolAdminViewProps) {
  const [activeTab, setActiveTab] = useState("school-details");
  const { pageContainer, contentArea, cardClass } = useViewModeClasses();

  // Fetch school data
  const { data: school, isLoading } = useQuery({
    queryKey: QUERY_KEYS.schools.detail(schoolId),
    queryFn: () => apiService.schools.get(schoolId),
  });

  if (isLoading) {
    return <LoadingState type="spinner" message="Loading school settings..." />;
  }

  if (!school) {
    return (
      <div className="p-8 text-center">
        <h2 className="text-lg font-semibold mb-2 wf-text-primary">School Not Found</h2>
        <p className="wf-text-secondary">
          Unable to load school settings.
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* School Admin Header */}
      <div className="border-b border-border pb-5">
        <h3 className="text-lg leading-6 font-medium wf-text-primary">
          School Settings - {school.name}
        </h3>
        <p className="mt-2 max-w-4xl text-sm wf-text-secondary">
          Manage your school's configuration, staff, and operational settings.
        </p>
      </div>

      {/* School Admin Tabs */}
      <Tabs value={activeTab} onValueChange={setActiveTab} className="w-full">
        <TabsList className="grid w-full grid-cols-5">
          <TabsTrigger value="school-details" className="flex items-center">
            <School className="mr-2 h-4 w-4" />
            School Details
          </TabsTrigger>
          <TabsTrigger value="school-year" className="flex items-center">
            <Calendar className="mr-2 h-4 w-4" />
            School Year
          </TabsTrigger>
          <TabsTrigger value="roles" className="flex items-center">
            <Users className="mr-2 h-4 w-4" />
            Roles
          </TabsTrigger>
          <TabsTrigger value="billing" className="flex items-center">
            <DollarSign className="mr-2 h-4 w-4" />
            Billing
          </TabsTrigger>
          <TabsTrigger value="schedules" className="flex items-center">
            <Clock className="mr-2 h-4 w-4" />
            Schedules
          </TabsTrigger>
        </TabsList>

        <TabsContent value="school-details" className="space-y-6">
          <SchoolDetailsTab school={school} />
        </TabsContent>

        <TabsContent value="school-year" className="space-y-6">
          <SchoolYearTab schoolId={schoolId} />
        </TabsContent>

        <TabsContent value="roles" className="space-y-6">
          <RolesTab schoolId={schoolId} />
        </TabsContent>

        <TabsContent value="billing" className="space-y-6">
          <BillingTab schoolId={schoolId} />
        </TabsContent>

        <TabsContent value="schedules" className="space-y-6">
          <SchedulesTab schoolId={schoolId} />
        </TabsContent>
      </Tabs>
    </div>
  );
}
import { useState } from "react";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Users, Home, Settings, DollarSign, MessageCircle } from "lucide-react";
import NonSchoolUsersTab from "./tabs/NonSchoolUsersTab";
import SchoolsManagementTab from "./tabs/SchoolsManagementTab";
import SensibleDefaultsTab from "./tabs/SensibleDefaultsTab";
import SubsidyDataTab from "./tabs/SubsidyDataTab";
import MessagingChannelsTab from "./tabs/MessagingChannelsTab";

export default function SystemAdminView() {
  const [activeTab, setActiveTab] = useState("non-school-users");

  return (
    <div className="space-y-6">
      {/* System Admin Header */}
      <div className="border-b border-gray-200 pb-5">
        <h3 className="text-lg leading-6 font-medium text-gray-900">
          System Administration
        </h3>
        <p className="mt-2 max-w-4xl text-sm text-gray-500">
          Manage network-wide settings, user accounts, and school configurations.
        </p>
      </div>

      {/* System Admin Tabs */}
      <Tabs value={activeTab} onValueChange={setActiveTab} className="w-full">
        <TabsList className="grid w-full grid-cols-5">
          <TabsTrigger value="non-school-users" className="flex items-center">
            <Users className="mr-2 h-4 w-4" />
            Non-School Users
          </TabsTrigger>
          <TabsTrigger value="schools" className="flex items-center">
            <Home className="mr-2 h-4 w-4" />
            Schools
          </TabsTrigger>
          <TabsTrigger value="messaging-channels" className="flex items-center">
            <MessageCircle className="mr-2 h-4 w-4" />
            Messaging Channels
          </TabsTrigger>
          <TabsTrigger value="sensible-defaults" className="flex items-center">
            <Settings className="mr-2 h-4 w-4" />
            Sensible Defaults
          </TabsTrigger>
          <TabsTrigger value="new-subsidy-data" className="flex items-center">
            <DollarSign className="mr-2 h-4 w-4" />
            New Subsidy Data Set
          </TabsTrigger>
        </TabsList>

        <TabsContent value="non-school-users" className="space-y-6">
          <NonSchoolUsersTab />
        </TabsContent>

        <TabsContent value="schools" className="space-y-6">
          <SchoolsManagementTab />
        </TabsContent>

        <TabsContent value="messaging-channels" className="space-y-6">
          <MessagingChannelsTab />
        </TabsContent>

        <TabsContent value="sensible-defaults" className="space-y-6">
          <SensibleDefaultsTab />
        </TabsContent>

        <TabsContent value="new-subsidy-data" className="space-y-6">
          <SubsidyDataTab />
        </TabsContent>
      </Tabs>
    </div>
  );
}
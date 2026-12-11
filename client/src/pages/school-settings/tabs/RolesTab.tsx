import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Plus, Users, ClipboardList, Clock, Target } from "lucide-react";
import { apiService } from "@/lib/apiService";
import { QUERY_KEYS } from "@/lib/queryKeys";
import { LoadingState } from "@/components/shared/LoadingState";
import { EmptyState } from "@/components/shared/EmptyState";
import { DataTable } from "@/components/shared/DataTable";

interface RolesTabProps {
  schoolId: string;
}

interface RoleWithResponsibilities {
  id: string;
  name: string;
  displayName: string;
  description?: string;
  purpose?: string;
  responsibilities: {
    id: string;
    responsibility: string;
    frequency: string;
    roleHolder?: string;
  }[];
}

export default function RolesTab({ schoolId }: RolesTabProps) {
  const [activeTab, setActiveTab] = useState("overview");
  const [selectedRole, setSelectedRole] = useState<RoleWithResponsibilities | null>(null);

  const { data: roles = [], isLoading: rolesLoading } = useQuery({
    queryKey: ["/api/schools", schoolId, "roles"],
    queryFn: () => apiService.roles.list(schoolId),
  });

  const { data: roleAssignments = [], isLoading: assignmentsLoading } = useQuery({
    queryKey: ["/api/schools", schoolId, "staff-assignments"],
    queryFn: () => apiService.roles.getStaffAssignments(schoolId),
  });

  if (rolesLoading || assignmentsLoading) {
    return <LoadingState type="spinner" message="Loading roles..." />;
  }

  // Map the API roles to the format expected by the component
  const rolesData: RoleWithResponsibilities[] = roles.map((role: any) => ({
    id: role.id,
    name: role.name,
    displayName: role.displayName,
    purpose: role.description || role.purpose,
    responsibilities: role.responsibilities || []
  }));

  const assignmentColumns = [
    {
      key: "userName",
      header: "Staff Member",
      sortable: true,
      render: (assignment: any) => (
        <div>
          <p className="font-medium">{assignment.user?.firstName} {assignment.user?.lastName}</p>
          <p className="text-sm text-muted-foreground">{assignment.user?.email}</p>
        </div>
      ),
    },
    {
      key: "roleName",
      header: "Role",
      render: (assignment: any) => (
        <Badge variant="outline">{assignment.role?.displayName || assignment.staffRoleId}</Badge>
      ),
    },
    {
      key: "status",
      header: "Status",
      render: (assignment: any) => (
        <Badge variant={assignment.active ? "default" : "secondary"}>
          {assignment.active ? "Active" : "Inactive"}
        </Badge>
      ),
    },
  ];

  const assignmentActions = (assignment: any) => (
    <Button variant="ghost" size="sm">
      Edit
    </Button>
  );

  const roleColumns = [
    {
      key: "displayName",
      header: "Role",
      sortable: true,
      searchable: true,
      render: (role: RoleWithResponsibilities) => (
        <div>
          <p className="font-medium">{role.displayName}</p>
          <p className="text-sm text-muted-foreground line-clamp-2">
            {role.purpose}
          </p>
        </div>
      ),
    },
    {
      key: "responsibilities",
      header: "Responsibilities",
      render: (role: RoleWithResponsibilities) => (
        <span className="text-sm">{role.responsibilities.length} accountabilities</span>
      ),
    },
    {
      key: "frequency",
      header: "Most Common Frequency",
      render: (role: RoleWithResponsibilities) => {
        const frequencies = role.responsibilities.map(r => r.frequency);
        const mostCommon = frequencies.reduce((a, b, i, arr) =>
          arr.filter(v => v === a).length >= arr.filter(v => v === b).length ? a : b
        );
        return <Badge variant="outline">{mostCommon}</Badge>;
      },
    },
  ];

  const roleActions = (role: RoleWithResponsibilities) => (
    <Button
      variant="ghost"
      size="sm"
      onClick={() => setSelectedRole(role)}
    >
      View Details
    </Button>
  );

  if (selectedRole) {
    return (
      <div className="space-y-6">
        <div className="flex items-center justify-between">
          <div>
            <h3 className="text-lg font-semibold">{selectedRole.displayName}</h3>
            <p className="text-sm text-muted-foreground mt-1">
              {selectedRole.purpose}
            </p>
          </div>
          <Button 
            variant="outline" 
            onClick={() => setSelectedRole(null)}
          >
            Back to Roles
          </Button>
        </div>

        <Card>
          <CardHeader>
            <CardTitle className="flex items-center">
              <ClipboardList className="mr-2 h-5 w-5" />
              Responsibilities & Accountabilities
            </CardTitle>
          </CardHeader>
          <CardContent>
            <div className="space-y-4">
              {selectedRole.responsibilities.map((resp, index) => (
                <div key={resp.id} className="flex items-start space-x-4 p-4 border rounded-lg">
                  <div className="flex-shrink-0 w-8 h-8 bg-primary/10 text-primary rounded-full flex items-center justify-center text-sm font-medium">
                    {index + 1}
                  </div>
                  <div className="flex-1">
                    <p className="text-sm font-medium">{resp.responsibility}</p>
                    <div className="flex items-center gap-2 mt-2">
                      <Clock className="h-4 w-4 text-muted-foreground" />
                      <Badge variant="secondary" className="text-xs">
                        {resp.frequency}
                      </Badge>
                    </div>
                  </div>
                </div>
              ))}
            </div>
          </CardContent>
        </Card>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <div>
          <h3 className="text-lg font-semibold">School Roles & Responsibilities</h3>
          <p className="text-sm text-muted-foreground mt-1">
            Comprehensive list of roles and responsibilities for your school operations.
          </p>
        </div>
        <Button>
          <Plus className="mr-2 h-4 w-4" />
          Add Custom Role
        </Button>
      </div>

      <Tabs value={activeTab} onValueChange={setActiveTab} className="w-full">
        <TabsList>
          <TabsTrigger value="overview">Overview</TabsTrigger>
          <TabsTrigger value="by-frequency">By Frequency</TabsTrigger>
          <TabsTrigger value="assignments">Role Assignments</TabsTrigger>
        </TabsList>

        <TabsContent value="overview" className="space-y-6">
          <Card>
            <CardHeader>
              <CardTitle className="flex items-center">
                <Users className="mr-2 h-5 w-5" />
                All School Roles
              </CardTitle>
              <p className="text-sm text-muted-foreground">
                Wildflower Network standard roles and responsibilities for independent schools.
              </p>
            </CardHeader>
            <CardContent>
              <DataTable
                data={rolesData}
                columns={roleColumns}
                actions={roleActions}
                searchPlaceholder="Search roles..."
                emptyMessage="No roles found"
              />
            </CardContent>
          </Card>
        </TabsContent>

        <TabsContent value="by-frequency" className="space-y-6">
          <div className="grid gap-6">
            {["Weekly", "Monthly", "Quarterly", "Annual", "Ongoing", "Ongoing/ Annual"].map(frequency => (
              <Card key={frequency}>
                <CardHeader>
                  <CardTitle className="flex items-center">
                    <Clock className="mr-2 h-5 w-5" />
                    {frequency} Responsibilities
                  </CardTitle>
                </CardHeader>
                <CardContent>
                  <div className="space-y-3">
                    {rolesData.flatMap(role => 
                      role.responsibilities
                        .filter(resp => resp.frequency === frequency)
                        .map(resp => (
                          <div key={resp.id} className="flex items-start space-x-3 p-3 border rounded-lg">
                            <Target className="h-4 w-4 text-primary mt-1 flex-shrink-0" />
                            <div className="flex-1">
                              <p className="text-sm font-medium">{resp.responsibility}</p>
                              <p className="text-xs text-muted-foreground mt-1">
                                Part of: {role.displayName}
                              </p>
                            </div>
                          </div>
                        ))
                    )}
                  </div>
                </CardContent>
              </Card>
            ))}
          </div>
        </TabsContent>

        <TabsContent value="assignments" className="space-y-6">
          <Card>
            <CardHeader>
              <CardTitle>Role Assignments</CardTitle>
              <p className="text-sm text-muted-foreground">
                Assign roles to staff members and track who is responsible for each area.
              </p>
            </CardHeader>
            <CardContent>
              <DataTable
                data={roleAssignments}
                columns={assignmentColumns}
                actions={assignmentActions}
                searchPlaceholder="Search staff..."
                emptyMessage="No role assignments found"
              />
            </CardContent>
          </Card>
        </TabsContent>
      </Tabs>
    </div>
  );
}
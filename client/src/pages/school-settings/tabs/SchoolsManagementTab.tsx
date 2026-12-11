import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Plus, Edit, Building2, MapPin, Users } from "lucide-react";
import { apiService } from "@/lib/apiService";
import { QUERY_KEYS } from "@/lib/queryKeys";
import { DataTable } from "@/components/shared/DataTable";
import { LoadingState } from "@/components/shared/LoadingState";
import { EmptyState } from "@/components/shared/EmptyState";
import { Badge } from "@/components/ui/badge";
import type { School } from "@shared/schema";

export default function SchoolsManagementTab() {
  const [selectedSchool, setSelectedSchool] = useState<School | null>(null);

  // Fetch all schools
  const { data: schools = [], isLoading } = useQuery({
    queryKey: QUERY_KEYS.schools.all,
    queryFn: apiService.schools.list,
  });

  if (isLoading) {
    return <LoadingState type="table" />;
  }

  const columns = [
    {
      key: "name",
      header: "School Name",
      searchable: true,
      sortable: true,
      render: (school: School) => (
        <div className="flex items-center gap-2">
          <Building2 className="h-4 w-4 text-muted-foreground" />
          <div>
            <p className="font-medium">{school.name}</p>
            {school.shortName && (
              <p className="text-sm text-muted-foreground">{school.shortName}</p>
            )}
          </div>
        </div>
      ),
    },
    {
      key: "location",
      header: "Location",
      render: (school: School) => (
        <div className="flex items-center gap-2">
          <MapPin className="h-4 w-4 text-muted-foreground" />
          <span className="text-sm">
            {school.city}, {school.state}
          </span>
        </div>
      ),
    },
    {
      key: "status",
      header: "Status",
      sortable: true,
      render: (school: School) => (
        <Badge
          variant={
            school.status === "active"
              ? "default"
              : school.status === "paused"
              ? "secondary"
              : "destructive"
          }
        >
          {school.status}
        </Badge>
      ),
    },
    {
      key: "membershipStatus",
      header: "Membership",
      render: (school: School) => (
        <span className="text-sm capitalize">
          {(school as any).membershipStatus?.replace(/_/g, " ") || "N/A"}
        </span>
      ),
    },
  ];

  const actions = (school: School) => (
    <Button
      variant="ghost"
      size="sm"
      onClick={() => setSelectedSchool(school)}
    >
      <Edit className="h-4 w-4" />
    </Button>
  );

  return (
    <Card>
      <CardHeader>
        <div className="flex justify-between items-center">
          <div>
            <CardTitle>School Management</CardTitle>
            <p className="text-sm text-gray-600 mt-1">
              Manage all schools in the Wildflower network.
            </p>
          </div>
          <Button>
            <Plus className="h-4 w-4 mr-2" />
            Add School
          </Button>
        </div>
      </CardHeader>
      <CardContent>
        {schools.length === 0 ? (
          <EmptyState
            icon={Building2}
            title="No schools found"
            description="Start by adding your first school to the network."
            action={{
              label: "Add School",
              onClick: () => console.log("Add school"),
            }}
          />
        ) : (
          <DataTable
            data={schools}
            columns={columns}
            actions={actions}
            searchPlaceholder="Search schools..."
            emptyMessage="No schools found matching your search."
          />
        )}
      </CardContent>
    </Card>
  );
}
import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Plus, Calendar, Edit } from "lucide-react";
import { apiService } from "@/lib/apiService";
import { QUERY_KEYS } from "@/lib/queryKeys";
import { LoadingState } from "@/components/shared/LoadingState";
import { EmptyState } from "@/components/shared/EmptyState";
import { Badge } from "@/components/ui/badge";
import { DataTable } from "@/components/shared/DataTable";
import type { SchoolYear } from "@shared/schema";

interface SchoolYearTabProps {
  schoolId: string;
}

export default function SchoolYearTab({ schoolId }: SchoolYearTabProps) {
  const [selectedYear, setSelectedYear] = useState<SchoolYear | null>(null);

  // Fetch school years - ensure we get an array
  const { data: schoolYearsData, isLoading } = useQuery<any[]>({
    queryKey: QUERY_KEYS.schools.years(schoolId),
    queryFn: () => apiService.schools.getYears(schoolId),
  });

  // Ensure we always have an array
  const schoolYears = Array.isArray(schoolYearsData) ? schoolYearsData : [];

  if (isLoading) {
    return <LoadingState type="table" />;
  }

  const columns = [
    {
      key: "name",
      header: "School Year",
      sortable: true,
      render: (year: SchoolYear) => (
        <div>
          <p className="font-medium">{year.name}</p>
          <p className="text-sm text-muted-foreground">
            {year.startDate ? new Date(year.startDate).toLocaleDateString() : ''} - {year.endDate ? new Date(year.endDate).toLocaleDateString() : ''}
          </p>
        </div>
      ),
    },
    {
      key: "isActive",
      header: "Status",
      render: (year: SchoolYear) => (
        <div className="flex gap-2">
          {year.isActive ? (
            <Badge variant="outline">Active</Badge>
          ) : (
            <Badge variant="secondary">Inactive</Badge>
          )}
        </div>
      ),
    },
    {
      key: "holidays",
      header: "Holidays",
      render: (year: SchoolYear) => (
        <span className="text-sm">{(year as any).holidayCount || 0} holidays</span>
      ),
    },
  ];

  const actions = (year: SchoolYear) => (
    <div className="flex gap-2">
      <Button
        variant="ghost"
        size="sm"
        onClick={() => setSelectedYear(year)}
      >
        <Edit className="h-4 w-4" />
      </Button>
    </div>
  );

  return (
    <div className="space-y-6">
      <Card>
        <CardHeader>
          <div className="flex justify-between items-center">
            <div>
              <CardTitle>School Year Management</CardTitle>
              <p className="text-sm text-gray-600 mt-1">
                Configure academic years and holiday schedules.
              </p>
            </div>
            <Button>
              <Plus className="h-4 w-4 mr-2" />
              Add School Year
            </Button>
          </div>
        </CardHeader>
        <CardContent>
          {schoolYears.length === 0 ? (
            <EmptyState
              icon={Calendar}
              title="No school years configured"
              description="Create your first school year to get started."
              action={{
                label: "Add School Year",
                onClick: () => console.log("Add school year"),
              }}
            />
          ) : (
            <DataTable
              data={schoolYears}
              columns={columns}
              actions={actions}
              emptyMessage="No school years found."
            />
          )}
        </CardContent>
      </Card>
    </div>
  );
}
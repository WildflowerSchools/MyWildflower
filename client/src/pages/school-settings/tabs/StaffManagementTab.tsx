import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Info } from "lucide-react";

interface StaffManagementTabProps {
  schoolId: string;
}

export default function StaffManagementTab({ schoolId }: StaffManagementTabProps) {
  return (
    <Card>
      <CardHeader>
        <CardTitle>Staff Management</CardTitle>
        <p className="text-sm text-gray-600">
          Manage teachers, administrators, and support staff.
        </p>
      </CardHeader>
      <CardContent>
        <div className="flex items-center gap-4 p-6 bg-muted/50 rounded-lg">
          <Info className="h-8 w-8 text-muted-foreground flex-shrink-0" />
          <div>
            <p className="font-medium mb-1">Staff management has moved</p>
            <p className="text-sm text-muted-foreground">
              Please use the Staff & Roles page from the main navigation menu to manage 
              your school's staff members and their roles.
            </p>
          </div>
        </div>
      </CardContent>
    </Card>
  );
}
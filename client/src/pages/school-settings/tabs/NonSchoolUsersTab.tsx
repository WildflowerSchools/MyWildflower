import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import UserInvitationsTable from "../components/UserInvitationsTable";

export default function NonSchoolUsersTab() {
  return (
    <Card>
      <CardHeader>
        <CardTitle>Network-Wide Users</CardTitle>
        <p className="text-sm text-gray-600">
          Invite partners, central staff, and other network-wide team members.
        </p>
      </CardHeader>
      <CardContent>
        <UserInvitationsTable />
      </CardContent>
    </Card>
  );
}
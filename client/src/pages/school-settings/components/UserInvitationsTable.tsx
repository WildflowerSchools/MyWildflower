import { useState } from "react";
import { useQuery, useMutation } from "@tanstack/react-query";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { useToast } from "@/hooks/use-toast";
import { apiService } from "@/lib/apiService";
import { queryClient } from "@/lib/queryClient";
import { QUERY_KEYS } from "@/lib/queryKeys";
import { LoadingState } from "@/components/shared/LoadingState";

export default function UserInvitationsTable() {
  const { toast } = useToast();
  const [invitationForm, setInvitationForm] = useState({
    email: "",
    firstName: "",
    lastName: ""
  });
  const [deletingUser, setDeletingUser] = useState<any>(null);
  const [showPreUsers, setShowPreUsers] = useState(false);

  // Fetch user invitations
  const { data: invitations = [], isLoading, error } = useQuery({
    queryKey: QUERY_KEYS.users.invitations,
    queryFn: () => apiService.invitations.list(),
    retry: false,
  });

  // Fetch existing users (partners and network users)
  const { data: existingUsers = [], isLoading: usersLoading, error: usersError } = useQuery({
    queryKey: QUERY_KEYS.users.network,
    queryFn: () => apiService.users.getNetworkUsers(),
    retry: false,
  });

  // Debug logging
  if (error) console.error('UserInvitationsTable - Invitations error:', error);
  if (usersError) console.error('UserInvitationsTable - Network users error:', usersError);

  // Create invitation mutation
  const createInvitationMutation = useMutation({
    mutationFn: apiService.invitations.create,
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: QUERY_KEYS.users.invitations });
      toast({
        title: "Invitation sent",
        description: "User invitation has been created successfully.",
      });
      setInvitationForm({ email: "", firstName: "", lastName: "" });
    },
    onError: (error: any) => {
      toast({
        title: "Error",
        description: error.message || "Failed to create user invitation.",
        variant: "destructive",
      });
    },
  });

  // Cancel invitation mutation
  const cancelInvitationMutation = useMutation({
    mutationFn: apiService.invitations.revoke,
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: QUERY_KEYS.users.invitations });
      toast({
        title: "Invitation cancelled",
        description: "User invitation has been cancelled.",
      });
    },
    onError: () => {
      toast({
        title: "Error",
        description: "Failed to cancel invitation.",
        variant: "destructive",
      });
    },
  });

  // Resend invitation mutation
  const resendInvitationMutation = useMutation({
    mutationFn: apiService.invitations.resend,
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: QUERY_KEYS.users.invitations });
      toast({
        title: "Invitation resent",
        description: "User invitation has been resent successfully.",
      });
    },
    onError: () => {
      toast({
        title: "Error",
        description: "Failed to resend invitation.",
        variant: "destructive",
      });
    },
  });

  // Delete user mutation
  const deleteUserMutation = useMutation({
    mutationFn: apiService.users.delete,
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: QUERY_KEYS.users.network });
      setDeletingUser(null);
      toast({
        title: "User deleted",
        description: "User has been deleted successfully.",
      });
    },
    onError: (error: any) => {
      toast({
        title: "Error",
        description: error.message || "Failed to delete user.",
        variant: "destructive",
      });
    },
  });

  const handleCreateInvitation = async () => {
    if (!invitationForm.email) {
      toast({
        title: "Email required",
        description: "Please enter an email address.",
        variant: "destructive",
      });
      return;
    }

    createInvitationMutation.mutate(invitationForm);
  };

  const getStatusBadge = (invitation: any) => {
    const isExpired = new Date(invitation.expiresAt) < new Date();
    const status = isExpired ? 'expired' : invitation.status;
    
    switch (status) {
      case 'pending':
        return <Badge variant="outline" className="text-yellow-600 border-yellow-600">Pending</Badge>;
      case 'accepted':
        return <Badge variant="outline" className="text-green-600 border-green-600">Accepted</Badge>;
      case 'cancelled':
        return <Badge variant="outline" className="text-gray-600 border-gray-600">Cancelled</Badge>;
      case 'expired':
        return <Badge variant="outline" className="text-red-600 border-red-600">Expired</Badge>;
      default:
        return <Badge variant="outline">{invitation.status}</Badge>;
    }
  };

  if (isLoading) {
    return <LoadingState type="card" />;
  }

  if (error) {
    return (
      <div className="text-center py-8">
        <p className="text-red-600 mb-2">Access Denied</p>
        <p className="text-gray-600">
          User invitations can only be managed by System Administrators. 
          Please switch to System Administrator role to access this feature.
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      {/* Create Invitation Form */}
      <Card>
        <CardHeader>
          <CardTitle className="text-lg">Invite New User</CardTitle>
          <p className="text-sm text-gray-600">Send an invitation to join the Wildflower network as central staff or a partner.</p>
        </CardHeader>
        <CardContent>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            <div>
              <Label htmlFor="email">Email Address *</Label>
              <Input
                id="email"
                type="email"
                value={invitationForm.email}
                onChange={(e) => setInvitationForm(prev => ({ ...prev, email: e.target.value }))}
                placeholder="user@example.com"
                className="mt-1"
              />
            </div>
            <div>
              <Label htmlFor="firstName">First Name</Label>
              <Input
                id="firstName"
                value={invitationForm.firstName}
                onChange={(e) => setInvitationForm(prev => ({ ...prev, firstName: e.target.value }))}
                placeholder="John"
                className="mt-1"
              />
            </div>
            <div>
              <Label htmlFor="lastName">Last Name</Label>
              <Input
                id="lastName"
                value={invitationForm.lastName}
                onChange={(e) => setInvitationForm(prev => ({ ...prev, lastName: e.target.value }))}
                placeholder="Doe"
                className="mt-1"
              />
            </div>
          </div>
          <div className="flex justify-end mt-4">
            <Button 
              onClick={handleCreateInvitation}
              disabled={createInvitationMutation.isPending || !invitationForm.email}
            >
              {createInvitationMutation.isPending ? "Sending..." : "Send Invitation"}
            </Button>
          </div>
        </CardContent>
      </Card>

      {/* Unified Users Management */}
      <Card>
        <CardHeader>
          <div className="flex items-center justify-between">
            <div>
              <CardTitle className="text-lg">Network Users</CardTitle>
              <p className="text-sm text-gray-600">Manage users who have joined or been invited to the network.</p>
            </div>
            <div className="flex items-center space-x-2">
              <Label htmlFor="show-pre-users" className="text-sm font-normal">
                Include pre-user records
              </Label>
              <input
                id="show-pre-users"
                type="checkbox"
                checked={showPreUsers}
                onChange={(e) => setShowPreUsers(e.target.checked)}
                className="h-4 w-4 rounded border-gray-300 text-primary focus:ring-primary"
              />
            </div>
          </div>
        </CardHeader>
        <CardContent>
          {usersLoading || isLoading ? (
            <LoadingState type="spinner" />
          ) : (
            <div className="space-y-3">
              {/* Show existing users */}
              {existingUsers.map((user: any) => (
                <Card key={`user-${user.id}`}>
                  <CardContent className="p-4">
                    <div className="flex items-center justify-between">
                      <div className="flex-1">
                        <div className="flex items-center space-x-3">
                          <div>
                            <p className="font-medium">
                              {user.firstName || user.lastName 
                                ? `${user.firstName || ''} ${user.lastName || ''}`.trim()
                                : user.email}
                            </p>
                            <p className="text-sm text-gray-600">{user.email}</p>
                            <div className="flex items-center space-x-2 mt-1">
                              <Badge variant="outline" className="text-blue-600 border-blue-600">
                                Network User
                              </Badge>
                              {user.createdAt && (
                                <span className="text-xs text-gray-500">
                                  Joined {new Date(user.createdAt).toLocaleDateString()}
                                </span>
                              )}
                            </div>
                          </div>
                        </div>
                      </div>
                      
                      <div className="flex space-x-2">
                        <Button
                          variant="outline"
                          size="sm"
                          onClick={() => setDeletingUser(user)}
                          disabled={deleteUserMutation.isPending}
                          className="text-red-600 border-red-600 hover:bg-red-50"
                        >
                          Delete
                        </Button>
                      </div>
                    </div>
                  </CardContent>
                </Card>
              ))}

              {/* Show invitations if toggle is on */}
              {showPreUsers && invitations.map((invitation: any) => (
                <Card key={`invitation-${invitation.id}`}>
                  <CardContent className="p-4">
                    <div className="flex items-center justify-between">
                      <div className="flex-1">
                        <div className="flex items-center space-x-3">
                          <div>
                            <p className="font-medium">
                              {invitation.firstName || invitation.lastName 
                                ? `${invitation.firstName || ''} ${invitation.lastName || ''}`.trim()
                                : invitation.email}
                            </p>
                            <p className="text-sm text-gray-600">{invitation.email}</p>
                            <div className="flex items-center space-x-2 mt-1">
                              {getStatusBadge(invitation)}
                              <span className="text-xs text-gray-500">
                                Sent {new Date(invitation.createdAt).toLocaleDateString()}
                              </span>
                              {invitation.status === 'pending' && (
                                <span className="text-xs text-gray-500">
                                  Expires {new Date(invitation.expiresAt).toLocaleDateString()}
                                </span>
                              )}
                            </div>
                          </div>
                        </div>
                      </div>
                      
                      <div className="flex space-x-2">
                        {invitation.status === 'pending' && new Date(invitation.expiresAt) > new Date() && (
                          <>
                            <Button
                              variant="outline"
                              size="sm"
                              onClick={() => resendInvitationMutation.mutate(invitation.id)}
                              disabled={resendInvitationMutation.isPending}
                            >
                              Resend
                            </Button>
                            <Button
                              variant="outline"
                              size="sm"
                              onClick={() => cancelInvitationMutation.mutate(invitation.id)}
                              disabled={cancelInvitationMutation.isPending}
                            >
                              Cancel
                            </Button>
                          </>
                        )}
                      </div>
                    </div>
                  </CardContent>
                </Card>
              ))}

              {/* Show empty state if no data */}
              {existingUsers.length === 0 && (!showPreUsers || invitations.length === 0) && (
                <div className="text-center py-8 text-gray-500">
                  No network users found. Send an invitation above to get started.
                </div>
              )}
            </div>
          )}
        </CardContent>
      </Card>

      {/* Delete User Confirmation Dialog */}
      {deletingUser && (
        <Dialog open={!!deletingUser} onOpenChange={() => setDeletingUser(null)}>
          <DialogContent>
            <DialogHeader>
              <DialogTitle>Delete User</DialogTitle>
              <DialogDescription>
                Are you sure you want to delete this user? This action cannot be undone.
              </DialogDescription>
            </DialogHeader>
            <div className="py-4">
              <p className="text-sm text-gray-600">
                User: <span className="font-medium">{deletingUser.firstName || deletingUser.lastName 
                  ? `${deletingUser.firstName || ''} ${deletingUser.lastName || ''}`.trim()
                  : deletingUser.email}</span>
              </p>
              <p className="text-sm text-gray-600">
                Email: <span className="font-medium">{deletingUser.email}</span>
              </p>
            </div>
            <div className="flex justify-end space-x-2">
              <Button 
                variant="outline" 
                onClick={() => setDeletingUser(null)}
                disabled={deleteUserMutation.isPending}
              >
                Cancel
              </Button>
              <Button 
                variant="destructive" 
                onClick={() => deleteUserMutation.mutate(deletingUser.id)}
                disabled={deleteUserMutation.isPending}
              >
                {deleteUserMutation.isPending ? "Deleting..." : "Delete User"}
              </Button>
            </div>
          </DialogContent>
        </Dialog>
      )}
    </div>
  );
}
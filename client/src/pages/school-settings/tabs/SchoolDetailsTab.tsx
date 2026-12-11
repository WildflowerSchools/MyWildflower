import { useState } from "react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { useFormHandler } from "@/hooks/useFormHandler";
import { useMutation } from "@tanstack/react-query";
import { apiService } from "@/lib/apiService";
import { queryClient } from "@/lib/queryClient";
import { QUERY_KEYS } from "@/lib/queryKeys";
import { useToast } from "@/hooks/use-toast";
import { Edit2, Save, X } from "lucide-react";
import type { School } from "@shared/schema";

interface SchoolDetailsTabProps {
  school: School;
}

export default function SchoolDetailsTab({ school }: SchoolDetailsTabProps) {
  const [isEditing, setIsEditing] = useState(false);
  const { toast } = useToast();

  const form = useFormHandler({
    initialValues: {
      name: school.name || "",
      shortName: school.shortName || "",
      msgDisplayName: school.msgDisplayName || "",
      address: school.address || "",
      city: school.city || "",
      state: school.state || "",
      zip: school.zip || "",
      phone: school.phone || "",
      email: school.email || "",
      description: (school as any).description || "",
    },
    onSubmit: async (values) => {
      updateMutation.mutate(values);
    },
  });

  const updateMutation = useMutation({
    mutationFn: (data: any) => apiService.schools.update(school.id, data),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: QUERY_KEYS.schools.detail(school.id) });
      toast({
        title: "School updated",
        description: "School details have been updated successfully.",
      });
      setIsEditing(false);
    },
    onError: (error: Error) => {
      toast({
        title: "Update failed",
        description: error.message,
        variant: "destructive",
      });
    },
  });

  return (
    <Card>
      <CardHeader>
        <div className="flex justify-between items-center">
          <CardTitle>School Information</CardTitle>
          {!isEditing ? (
            <Button variant="outline" size="sm" onClick={() => setIsEditing(true)}>
              <Edit2 className="h-4 w-4 mr-2" />
              Edit
            </Button>
          ) : (
            <div className="flex gap-2">
              <Button
                variant="outline"
                size="sm"
                onClick={() => {
                  form.reset();
                  setIsEditing(false);
                }}
              >
                <X className="h-4 w-4 mr-2" />
                Cancel
              </Button>
              <Button
                size="sm"
                onClick={form.handleSubmit}
                disabled={form.isSubmitting}
              >
                <Save className="h-4 w-4 mr-2" />
                Save
              </Button>
            </div>
          )}
        </div>
      </CardHeader>
      <CardContent>
        <div className="grid gap-6 md:grid-cols-2">
          <div className="space-y-4">
            <div>
              <Label htmlFor="name">School Name</Label>
              <Input
                id="name"
                value={form.values.name}
                onChange={(e) => form.setValue("name", e.target.value)}
                disabled={!isEditing}
              />
            </div>
            
            <div>
              <Label htmlFor="shortName">Short Name</Label>
              <Input
                id="shortName"
                value={form.values.shortName}
                onChange={(e) => form.setValue("shortName", e.target.value)}
                disabled={!isEditing}
                placeholder="e.g., WMS"
              />
            </div>

            <div>
              <Label htmlFor="msgDisplayName">Message Display Name</Label>
              <Input
                id="msgDisplayName"
                value={form.values.msgDisplayName}
                onChange={(e) => form.setValue("msgDisplayName", e.target.value)}
                disabled={!isEditing}
                placeholder="e.g., wildrose"
              />
            </div>

            <div>
              <Label htmlFor="phone">Phone</Label>
              <Input
                id="phone"
                type="tel"
                value={form.values.phone}
                onChange={(e) => form.setValue("phone", e.target.value)}
                disabled={!isEditing}
              />
            </div>

            <div>
              <Label htmlFor="email">Email</Label>
              <Input
                id="email"
                type="email"
                value={form.values.email}
                onChange={(e) => form.setValue("email", e.target.value)}
                disabled={!isEditing}
              />
            </div>
          </div>

          <div className="space-y-4">
            <div>
              <Label htmlFor="address">Address</Label>
              <Input
                id="address"
                value={form.values.address}
                onChange={(e) => form.setValue("address", e.target.value)}
                disabled={!isEditing}
              />
            </div>

            <div className="grid grid-cols-2 gap-4">
              <div>
                <Label htmlFor="city">City</Label>
                <Input
                  id="city"
                  value={form.values.city}
                  onChange={(e) => form.setValue("city", e.target.value)}
                  disabled={!isEditing}
                />
              </div>
              <div>
                <Label htmlFor="state">State</Label>
                <Input
                  id="state"
                  value={form.values.state}
                  onChange={(e) => form.setValue("state", e.target.value)}
                  disabled={!isEditing}
                  maxLength={2}
                />
              </div>
            </div>

            <div>
              <Label htmlFor="zip">ZIP Code</Label>
              <Input
                id="zip"
                value={form.values.zip}
                onChange={(e) => form.setValue("zip", e.target.value)}
                disabled={!isEditing}
              />
            </div>

            <div>
              <Label htmlFor="description">Description</Label>
              <Textarea
                id="description"
                value={form.values.description}
                onChange={(e) => form.setValue("description", e.target.value)}
                disabled={!isEditing}
                rows={3}
              />
            </div>
          </div>
        </div>
      </CardContent>
    </Card>
  );
}
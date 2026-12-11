import { useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { Card, CardHeader, CardTitle, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Badge } from "@/components/ui/badge";
import { useToast } from "@/hooks/use-toast";
import { MessageCircle, Users, AlertCircle, CheckCircle } from "lucide-react";
import { apiRequest } from "@/lib/queryClient";

export default function MessagingChannelsTab() {
  const [selectedSchool, setSelectedSchool] = useState<string>("");
  const { toast } = useToast();
  const queryClient = useQueryClient();

  // Fetch schools
  const { data: schools = [] } = useQuery<any[]>({
    queryKey: ["/api/schools"],
  });

  // Create family channels mutation
  const createChannelsMutation = useMutation({
    mutationFn: async (schoolId: string) => {
      return apiRequest("/api/families/create-channels", {
        method: "POST",
        body: JSON.stringify({ schoolId }),
        headers: {
          "Content-Type": "application/json",
        },
      });
    },
    onSuccess: (data) => {
      toast({
        title: "Family Channels Created",
        description: data.message,
      });
      queryClient.invalidateQueries({ queryKey: ["/api/families"] });
    },
    onError: (error) => {
      toast({
        title: "Error Creating Channels",
        description: error instanceof Error ? error.message : "Failed to create channels",
        variant: "destructive",
      });
    },
  });

  const handleCreateChannels = () => {
    if (!selectedSchool) {
      toast({
        title: "School Required",
        description: "Please select a school first",
        variant: "destructive",
      });
      return;
    }
    createChannelsMutation.mutate(selectedSchool);
  };

  return (
    <div className="space-y-6">
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center">
            <MessageCircle className="mr-2 h-5 w-5" />
            Family Messaging Channels
          </CardTitle>
        </CardHeader>
        <CardContent className="space-y-6">
          <div className="bg-blue-50 dark:bg-blue-900/20 border border-blue-200 dark:border-blue-800 rounded-lg p-4">
            <div className="flex items-start">
              <AlertCircle className="h-5 w-5 text-blue-600 dark:text-blue-400 mt-0.5 mr-3 flex-shrink-0" />
              <div>
                <h3 className="font-medium text-blue-800 dark:text-blue-200">
                  Family Messaging Channel System
                </h3>
                <div className="mt-2 text-sm text-blue-700 dark:text-blue-300">
                  <p>The family messaging channel system automatically creates private communication channels between families and their child's lead classroom guides.</p>
                  <div className="mt-3">
                    <p className="font-medium">How it works:</p>
                    <ul className="list-disc list-inside mt-1 space-y-1">
                      <li><strong>Automatic Creation:</strong> New families get channels automatically when created with a school ID</li>
                      <li><strong>Channel Members:</strong> Includes all family adults and lead classroom guides for enrolled children</li>
                      <li><strong>Channel Naming:</strong> Follows pattern {`{school}-families-{lastname}{parentnames}`}</li>
                      <li><strong>Private Access:</strong> Only family members and assigned educators can access</li>
                    </ul>
                  </div>
                </div>
              </div>
            </div>
          </div>

          <div className="space-y-4">
            <div>
              <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-2">
                Create Channels for Existing Families
              </label>
              <p className="text-sm text-gray-600 dark:text-gray-400 mb-3">
                Use this tool to create messaging channels for families that were added before the automatic system was implemented.
              </p>
              
              <div className="flex items-center space-x-4">
                <div className="flex-1">
                  <Select value={selectedSchool} onValueChange={setSelectedSchool}>
                    <SelectTrigger>
                      <SelectValue placeholder="Select a school to create channels for..." />
                    </SelectTrigger>
                    <SelectContent>
                      {schools.map((school: any) => (
                        <SelectItem key={school.id} value={school.id}>
                          {school.name}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
                
                <Button
                  onClick={handleCreateChannels}
                  disabled={!selectedSchool || createChannelsMutation.isPending}
                  className="whitespace-nowrap"
                >
                  {createChannelsMutation.isPending ? (
                    <>Creating...</>
                  ) : (
                    <>
                      <Users className="mr-2 h-4 w-4" />
                      Create Family Channels
                    </>
                  )}
                </Button>
              </div>
            </div>

            {createChannelsMutation.data && (
              <div className="bg-green-50 dark:bg-green-900/20 border border-green-200 dark:border-green-800 rounded-lg p-4">
                <div className="flex items-start">
                  <CheckCircle className="h-5 w-5 text-green-600 dark:text-green-400 mt-0.5 mr-3 flex-shrink-0" />
                  <div className="space-y-2">
                    <h3 className="font-medium text-green-800 dark:text-green-200">
                      Channel Creation Results
                    </h3>
                    <div className="text-sm text-green-700 dark:text-green-300">
                      <p>Total families processed: <Badge variant="secondary">{createChannelsMutation.data.totalFamilies}</Badge></p>
                      <p>New channels created: <Badge className="bg-green-100 text-green-800">{createChannelsMutation.data.channelsCreated}</Badge></p>
                      <p>Existing channels skipped: <Badge variant="outline">{createChannelsMutation.data.channelsSkipped}</Badge></p>
                    </div>
                    
                    {createChannelsMutation.data.results && createChannelsMutation.data.results.length > 0 && (
                      <div className="mt-3">
                        <details className="cursor-pointer">
                          <summary className="font-medium text-green-800 dark:text-green-200">
                            View detailed results
                          </summary>
                          <div className="mt-2 space-y-1">
                            {createChannelsMutation.data.results.map((result: any, index: number) => (
                              <div key={index} className="text-xs p-2 bg-white dark:bg-gray-800 rounded border">
                                <div className="flex items-center justify-between">
                                  <span className="font-medium">{result.familyName || 'Unnamed Family'}</span>
                                  <Badge 
                                    variant={result.status === 'created' ? 'default' : result.status === 'error' ? 'destructive' : 'secondary'}
                                    className="text-xs"
                                  >
                                    {result.status}
                                  </Badge>
                                </div>
                                {result.channelName && (
                                  <p className="text-gray-600 dark:text-gray-400 mt-1">
                                    Channel: #{result.channelName}
                                  </p>
                                )}
                                {result.error && (
                                  <p className="text-red-600 dark:text-red-400 mt-1">
                                    Error: {result.error}
                                  </p>
                                )}
                              </div>
                            ))}
                          </div>
                        </details>
                      </div>
                    )}
                  </div>
                </div>
              </div>
            )}
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
import { useState } from "react";
import { useQuery, useMutation } from "@tanstack/react-query";
import { useAuth } from "@/hooks/useAuth";
import { useCurrentRole } from "@/hooks/useCurrentRole";
import { useToast } from "@/hooks/use-toast";
import { queryClient, apiRequest } from "@/lib/queryClient";
import { useTranslation } from "react-i18next";
import TopNavigation from "@/components/layout/TopNavigation";
import Sidebar from "@/components/layout/Sidebar";
import MobileBottomNav from "@/components/layout/MobileBottomNav";
import { useViewModeClasses } from "@/hooks/useViewMode";
import { LoadingState } from "@/components/shared/LoadingState";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Label } from "@/components/ui/label";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { Separator } from "@/components/ui/separator";
import { Badge } from "@/components/ui/badge";
import SystemAdminView from "@/pages/school-settings/SystemAdminView";
import SchoolAdminView from "@/pages/school-settings/SchoolAdminView";
import { 
  User, 
  Settings, 
  Bell, 
  Globe, 
  Palette, 
  Lock,
  Mail,
  Phone,
  Save,
  Eye,
  Shield,
  School,
  Users,
  Calendar,
  DollarSign,
  Clock,
  Building2,
  MessageCircle,
  Home
} from "lucide-react";

export default function UserSettingsPage() {
  const { user } = useAuth();
  const { currentRole, isLoading } = useCurrentRole();
  const { t, i18n } = useTranslation();
  const { toast } = useToast();
  const { pageContainer, contentArea } = useViewModeClasses();
  const [activeTab, setActiveTab] = useState("profile");

  // Always initialize all state hooks first (before any conditional returns)
  const [profileForm, setProfileForm] = useState({
    firstName: (user as any)?.firstName || "",
    lastName: (user as any)?.lastName || "",
    email: (user as any)?.email || "",
    phone: (user as any)?.phone || "",
    preferredLanguage: i18n.language || "en",
    gender: (user as any)?.gender || "",
    raceEthnicities: (user as any)?.raceEthnicities || [],
    primaryLanguages: (user as any)?.primaryLanguages || [],
  });

  const [notificationPrefs, setNotificationPrefs] = useState({
    emailNotifications: true,
    pushNotifications: true,
    messageNotifications: true,
    taskReminders: true,
    weeklyDigest: false,
  });

  const [privacySettings, setPrivacySettings] = useState({
    profileVisibility: "school",
    shareContactInfo: false,
    allowDirectMessages: true,
  });

  // Always initialize mutations (hooks) before conditional returns
  const updateProfileMutation = useMutation({
    mutationFn: async (profileData: any) => {
      return apiRequest('/api/user/profile', {
        method: 'PATCH',
        body: JSON.stringify(profileData)
      });
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['/api/auth/user'] });
      toast({
        title: "Profile updated",
        description: "Your profile information has been saved successfully.",
      });
    },
    onError: (error: Error) => {
      toast({
        title: "Error",
        description: error.message,
        variant: "destructive",
      });
    },
  });

  const updateLanguageMutation = useMutation({
    mutationFn: async (language: string) => {
      await i18n.changeLanguage(language);
      return apiRequest('/api/user/preferences', {
        method: 'PATCH',
        body: JSON.stringify({ language })
      });
    },
    onSuccess: () => {
      toast({
        title: "Language updated",
        description: "Your language preference has been saved.",
      });
    },
  });

  // Now handle loading state after all hooks are initialized
  if (!user || isLoading) {
    return <LoadingState type="spinner" message="Loading settings..." />;
  }

  // Determine admin status
  const isSystemAdmin = currentRole?.roleName?.startsWith('sysadmin') || false;
  const isSchoolAdmin = currentRole?.roleName === 'educator_admin' || 
                       (currentRole?.roleName?.startsWith('educator') && currentRole?.schoolId);

  // Handler functions
  const handleProfileUpdate = (e: React.FormEvent) => {
    e.preventDefault();
    updateProfileMutation.mutate(profileForm);
  };

  const handleLanguageChange = (language: string) => {
    setProfileForm(prev => ({ ...prev, preferredLanguage: language }));
    updateLanguageMutation.mutate(language);
  };

  // Get current school context
  const currentSchool = (user as any).schools?.[0];

  return (
    <div className={pageContainer + " h-full flex flex-col"}>
      <TopNavigation 
        user={user}
        currentRole={currentRole}
      />
      
      <div className="flex flex-1 overflow-hidden">
        <Sidebar />
        
        <main className="flex-1 overflow-y-auto wf-content-area">
          <div className={contentArea + " pb-20"}>
            <div className="max-w-4xl mx-auto">
              {/* Header */}
              <div className="border-b border-border pb-5 mb-6">
                <h1 className="text-2xl font-bold wf-text-primary">Settings</h1>
                <p className="mt-2 text-sm wf-text-secondary">
                  {isSystemAdmin ? 
                    "Manage system-wide settings, user accounts, and network configurations." :
                    isSchoolAdmin ? 
                    "Manage your school's configuration and personal settings." :
                    "Manage your personal preferences and account settings."
                  }
                </p>
              </div>

              {/* Render admin settings for admins, user settings for everyone */}
              {isSystemAdmin ? (
                <SystemAdminView />
              ) : isSchoolAdmin ? (
                <SchoolAdminView schoolId={currentRole.schoolId!} />
              ) : (
                // Regular user settings
                <Tabs value={activeTab} onValueChange={setActiveTab} className="w-full">
                  <TabsList className="grid w-full grid-cols-4">
                    <TabsTrigger value="profile" className="flex items-center">
                      <User className="mr-2 h-4 w-4" />
                      Profile
                    </TabsTrigger>
                    <TabsTrigger value="notifications" className="flex items-center">
                      <Bell className="mr-2 h-4 w-4" />
                      Notifications
                    </TabsTrigger>
                    <TabsTrigger value="privacy" className="flex items-center">
                      <Shield className="mr-2 h-4 w-4" />
                      Privacy
                    </TabsTrigger>
                    <TabsTrigger value="preferences" className="flex items-center">
                      <Settings className="mr-2 h-4 w-4" />
                      Preferences
                    </TabsTrigger>
                  </TabsList>

                  {/* Profile Tab */}
                  <TabsContent value="profile" className="space-y-6">
                    <Card>
                      <CardHeader>
                        <CardTitle className="flex items-center">
                          <User className="mr-2 h-5 w-5" />
                          Personal Information
                        </CardTitle>
                      </CardHeader>
                      <CardContent className="space-y-4">
                        <form onSubmit={handleProfileUpdate} className="space-y-4">
                          <div className="grid grid-cols-2 gap-4">
                            <div>
                              <Label htmlFor="firstName">First Name</Label>
                              <Input
                                id="firstName"
                                value={profileForm.firstName}
                                onChange={(e) => setProfileForm(prev => ({ ...prev, firstName: e.target.value }))}
                                placeholder="Enter your first name"
                              />
                            </div>
                            <div>
                              <Label htmlFor="lastName">Last Name</Label>
                              <Input
                                id="lastName"
                                value={profileForm.lastName}
                                onChange={(e) => setProfileForm(prev => ({ ...prev, lastName: e.target.value }))}
                                placeholder="Enter your last name"
                              />
                            </div>
                          </div>
                          
                          <div>
                            <Label htmlFor="email">Email Address</Label>
                            <Input
                              id="email"
                              type="email"
                              value={profileForm.email}
                              onChange={(e) => setProfileForm(prev => ({ ...prev, email: e.target.value }))}
                              placeholder="Enter your email address"
                            />
                          </div>
                          
                          <div>
                            <Label htmlFor="phone">Phone Number</Label>
                            <Input
                              id="phone"
                              type="tel"
                              value={profileForm.phone}
                              onChange={(e) => setProfileForm(prev => ({ ...prev, phone: e.target.value }))}
                              placeholder="Enter your phone number"
                            />
                          </div>

                          <div className="grid grid-cols-2 gap-4">
                            <div>
                              <Label htmlFor="gender">Gender</Label>
                              <Select
                                value={profileForm.gender}
                                onValueChange={(value) => setProfileForm(prev => ({ ...prev, gender: value }))}
                              >
                                <SelectTrigger>
                                  <SelectValue placeholder="Select gender" />
                                </SelectTrigger>
                                <SelectContent>
                                  <SelectItem value="female">Female</SelectItem>
                                  <SelectItem value="male">Male</SelectItem>
                                  <SelectItem value="non_binary">Non-binary</SelectItem>
                                  <SelectItem value="prefer_not_to_say">Prefer not to say</SelectItem>
                                  <SelectItem value="other">Other</SelectItem>
                                </SelectContent>
                              </Select>
                            </div>
                          </div>
                          
                          <Button 
                            type="submit" 
                            disabled={updateProfileMutation.isPending}
                            className="flex items-center"
                          >
                            <Save className="mr-2 h-4 w-4" />
                            {updateProfileMutation.isPending ? "Saving..." : "Save Changes"}
                          </Button>
                        </form>
                      </CardContent>
                    </Card>

                    {/* Current Role Display */}
                    <Card>
                      <CardHeader>
                        <CardTitle className="flex items-center">
                          <Shield className="mr-2 h-5 w-5" />
                          Current Role
                        </CardTitle>
                      </CardHeader>
                      <CardContent>
                        <div className="flex items-center gap-2">
                          <Badge variant="outline">
                            {currentRole?.roleName || 'No role assigned'}
                          </Badge>
                          {(currentRole as any)?.schoolName && (
                            <span className="text-sm wf-text-muted">
                              at {(currentRole as any).schoolName}
                            </span>
                          )}
                        </div>
                      </CardContent>
                    </Card>
                  </TabsContent>

                  {/* Notifications Tab */}
                  <TabsContent value="notifications" className="space-y-6">
                    <Card>
                      <CardHeader>
                        <CardTitle className="flex items-center">
                          <Bell className="mr-2 h-5 w-5" />
                          Notification Preferences
                        </CardTitle>
                      </CardHeader>
                      <CardContent className="space-y-4">
                        <div className="flex items-center justify-between">
                          <div>
                            <Label htmlFor="email-notifications">Email Notifications</Label>
                            <p className="text-sm wf-text-muted">Receive important updates via email</p>
                          </div>
                          <Switch
                            id="email-notifications"
                            checked={notificationPrefs.emailNotifications}
                            onCheckedChange={(checked) => 
                              setNotificationPrefs(prev => ({ ...prev, emailNotifications: checked }))
                            }
                          />
                        </div>
                        
                        <Separator />
                        
                        <div className="flex items-center justify-between">
                          <div>
                            <Label htmlFor="push-notifications">Push Notifications</Label>
                            <p className="text-sm wf-text-muted">Get notified on your device</p>
                          </div>
                          <Switch
                            id="push-notifications"
                            checked={notificationPrefs.pushNotifications}
                            onCheckedChange={(checked) => 
                              setNotificationPrefs(prev => ({ ...prev, pushNotifications: checked }))
                            }
                          />
                        </div>
                        
                        <Separator />
                        
                        <div className="flex items-center justify-between">
                          <div>
                            <Label htmlFor="message-notifications">Message Notifications</Label>
                            <p className="text-sm wf-text-muted">Alerts for new messages</p>
                          </div>
                          <Switch
                            id="message-notifications"
                            checked={notificationPrefs.messageNotifications}
                            onCheckedChange={(checked) => 
                              setNotificationPrefs(prev => ({ ...prev, messageNotifications: checked }))
                            }
                          />
                        </div>
                        
                        <Separator />
                        
                        <div className="flex items-center justify-between">
                          <div>
                            <Label htmlFor="task-reminders">Task Reminders</Label>
                            <p className="text-sm wf-text-muted">Reminders for upcoming tasks</p>
                          </div>
                          <Switch
                            id="task-reminders"
                            checked={notificationPrefs.taskReminders}
                            onCheckedChange={(checked) => 
                              setNotificationPrefs(prev => ({ ...prev, taskReminders: checked }))
                            }
                          />
                        </div>
                        
                        <Separator />
                        
                        <div className="flex items-center justify-between">
                          <div>
                            <Label htmlFor="weekly-digest">Weekly Digest</Label>
                            <p className="text-sm wf-text-muted">Summary of weekly activities</p>
                          </div>
                          <Switch
                            id="weekly-digest"
                            checked={notificationPrefs.weeklyDigest}
                            onCheckedChange={(checked) => 
                              setNotificationPrefs(prev => ({ ...prev, weeklyDigest: checked }))
                            }
                          />
                        </div>
                      </CardContent>
                    </Card>
                  </TabsContent>

                  {/* Privacy Tab */}
                  <TabsContent value="privacy" className="space-y-6">
                    <Card>
                      <CardHeader>
                        <CardTitle className="flex items-center">
                          <Lock className="mr-2 h-5 w-5" />
                          Privacy Settings
                        </CardTitle>
                      </CardHeader>
                      <CardContent className="space-y-4">
                        <div>
                          <Label htmlFor="profile-visibility">Profile Visibility</Label>
                          <Select
                            value={privacySettings.profileVisibility}
                            onValueChange={(value) => 
                              setPrivacySettings(prev => ({ ...prev, profileVisibility: value }))
                            }
                          >
                            <SelectTrigger>
                              <SelectValue placeholder="Select visibility level" />
                            </SelectTrigger>
                            <SelectContent>
                              <SelectItem value="public">Public - Visible to everyone</SelectItem>
                              <SelectItem value="network">Network - Visible to Wildflower members</SelectItem>
                              <SelectItem value="school">School - Visible to school members only</SelectItem>
                              <SelectItem value="private">Private - Only visible to you</SelectItem>
                            </SelectContent>
                          </Select>
                        </div>
                        
                        <Separator />
                        
                        <div className="flex items-center justify-between">
                          <div>
                            <Label htmlFor="share-contact">Share Contact Information</Label>
                            <p className="text-sm wf-text-muted">Allow others to see your contact details</p>
                          </div>
                          <Switch
                            id="share-contact"
                            checked={privacySettings.shareContactInfo}
                            onCheckedChange={(checked) => 
                              setPrivacySettings(prev => ({ ...prev, shareContactInfo: checked }))
                            }
                          />
                        </div>
                        
                        <Separator />
                        
                        <div className="flex items-center justify-between">
                          <div>
                            <Label htmlFor="direct-messages">Allow Direct Messages</Label>
                            <p className="text-sm wf-text-muted">Let others send you direct messages</p>
                          </div>
                          <Switch
                            id="direct-messages"
                            checked={privacySettings.allowDirectMessages}
                            onCheckedChange={(checked) => 
                              setPrivacySettings(prev => ({ ...prev, allowDirectMessages: checked }))
                            }
                          />
                        </div>
                      </CardContent>
                    </Card>
                  </TabsContent>

                  {/* Preferences Tab */}
                  <TabsContent value="preferences" className="space-y-6">
                    <Card>
                      <CardHeader>
                        <CardTitle className="flex items-center">
                          <Globe className="mr-2 h-5 w-5" />
                          Language & Regional Settings
                        </CardTitle>
                      </CardHeader>
                      <CardContent className="space-y-4">
                        <div>
                          <Label htmlFor="language">Preferred Language</Label>
                          <Select
                            value={profileForm.preferredLanguage}
                            onValueChange={handleLanguageChange}
                          >
                            <SelectTrigger>
                              <SelectValue placeholder="Select language" />
                            </SelectTrigger>
                            <SelectContent>
                              <SelectItem value="en">English</SelectItem>
                              <SelectItem value="es">Español (Spanish)</SelectItem>
                            </SelectContent>
                          </Select>
                          <p className="text-sm wf-text-muted mt-2">
                            Changes take effect immediately across the application.
                          </p>
                        </div>
                      </CardContent>
                    </Card>
                  </TabsContent>
                </Tabs>
              )}
            </div>
          </div>
        </main>
      </div>
      
      <MobileBottomNav currentRole={currentRole} />
    </div>
  );
}
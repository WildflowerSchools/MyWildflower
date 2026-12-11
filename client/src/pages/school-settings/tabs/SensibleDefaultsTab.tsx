import { useState } from "react";
import { useQuery, useMutation } from "@tanstack/react-query";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Form, FormControl, FormDescription, FormField, FormItem, FormLabel, FormMessage } from "@/components/ui/form";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { Plus, Edit, Trash2, Calendar, Users2, DollarSign, BookOpen, Settings2, Home } from "lucide-react";
import { toast } from "@/hooks/use-toast";
import { apiService } from "@/lib/apiService";
import { queryClient } from "@/lib/queryClient";

// Form schemas
const schoolYearSchema = z.object({
  name: z.string().min(1, "Name is required"),
  startDate: z.string().min(1, "Start date is required"),
  endDate: z.string().min(1, "End date is required"),
});

const holidaySchema = z.object({
  name: z.string().min(1, "Holiday name is required"),
  description: z.string().optional(),
  rule: z.string().min(1, "Holiday rule is required"),
});

type SchoolYearForm = z.infer<typeof schoolYearSchema>;
type HolidayForm = z.infer<typeof holidaySchema>;

export default function SensibleDefaultsTab() {
  const [activeSubTab, setActiveSubTab] = useState("school-years");
  const [addingSchoolYear, setAddingSchoolYear] = useState(false);
  const [editingSchoolYear, setEditingSchoolYear] = useState<any>(null);
  const [addingHoliday, setAddingHoliday] = useState(false);
  const [editingHoliday, setEditingHoliday] = useState<any>(null);

  // Fetch network school years
  const { data: networkSchoolYears = [], isLoading: loadingYears } = useQuery<any[]>({
    queryKey: ['/api/school-years/network'],
  });

  // Fetch system holidays
  const { data: systemHolidays = [], isLoading: loadingHolidays } = useQuery<any[]>({
    queryKey: ['/api/calendar-closures/system'],
  });

  // School year form
  const schoolYearForm = useForm<SchoolYearForm>({
    resolver: zodResolver(schoolYearSchema),
    defaultValues: {
      name: "",
      startDate: "",
      endDate: "",
    },
  });

  // Holiday form
  const holidayForm = useForm<HolidayForm>({
    resolver: zodResolver(holidaySchema),
    defaultValues: {
      name: "",
      description: "",
      rule: "",
    },
  });

  // Auto-populate dates when school year name changes
  const watchName = schoolYearForm.watch("name");
  
  const handleNameChange = (value: string) => {
    schoolYearForm.setValue("name", value);
    
    // Auto-populate dates if name matches pattern like "2024-2025" or "2024-25"
    const yearMatch = value.match(/(\d{4})-?(\d{2,4})/);
    if (yearMatch) {
      const startYear = parseInt(yearMatch[1]);
      let endYear = parseInt(yearMatch[2]);
      
      // Convert 2-digit to 4-digit year if needed
      if (endYear < 100) {
        endYear = startYear + 1;
      }
      
      schoolYearForm.setValue("startDate", `${startYear}-07-01`);
      schoolYearForm.setValue("endDate", `${endYear}-06-30`);
    }
  };

  // Create school year mutation
  const createSchoolYearMutation = useMutation({
    mutationFn: async (data: SchoolYearForm) => {
      return apiService.schoolYears.create({
        ...data,
        networkDefault: true,
        schoolId: null,
      });
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['/api/school-years/network'] });
      setAddingSchoolYear(false);
      schoolYearForm.reset();
      toast({
        title: "Success",
        description: "Network school year created successfully",
      });
    },
    onError: (error: any) => {
      toast({
        title: "Error",
        description: error.message || "Failed to create school year",
        variant: "destructive",
      });
    },
  });

  // Create holiday mutation
  const createHolidayMutation = useMutation({
    mutationFn: async (data: HolidayForm) => {
      return apiService.closures.create({
        ...data,
        networkDefault: true,
        schoolYearId: null,
        schoolId: null,
      });
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['/api/calendar-closures/system'] });
      setAddingHoliday(false);
      holidayForm.reset();
      toast({
        title: "Success",
        description: "System holiday created successfully",
      });
    },
    onError: (error: any) => {
      toast({
        title: "Error",
        description: error.message || "Failed to create holiday",
        variant: "destructive",
      });
    },
  });

  const onSubmitSchoolYear = (data: SchoolYearForm) => {
    createSchoolYearMutation.mutate(data);
  };

  const onSubmitHoliday = (data: HolidayForm) => {
    createHolidayMutation.mutate(data);
  };

  return (
    <div className="space-y-6">
      <Card>
        <CardHeader>
          <CardTitle>Network Default Settings</CardTitle>
          <p className="text-sm text-gray-600">
            Configure default templates that new schools will inherit when they join the network.
          </p>
        </CardHeader>
        <CardContent>
          <Tabs value={activeSubTab} onValueChange={setActiveSubTab} className="w-full">
            <TabsList className="grid w-full grid-cols-6">
              <TabsTrigger value="school-years" className="flex items-center">
                <Calendar className="mr-1 h-3 w-3" />
                School Years
              </TabsTrigger>
              <TabsTrigger value="system-holidays" className="flex items-center">
                <Calendar className="mr-1 h-3 w-3" />
                System Holidays
              </TabsTrigger>
              <TabsTrigger value="role-templates" className="flex items-center">
                <Users2 className="mr-1 h-3 w-3" />
                Role Templates
              </TabsTrigger>
              <TabsTrigger value="tuition-templates" className="flex items-center">
                <DollarSign className="mr-1 h-3 w-3" />
                Tuition Templates
              </TabsTrigger>
              <TabsTrigger value="schedule-templates" className="flex items-center">
                <BookOpen className="mr-1 h-3 w-3" />
                Schedule Templates
              </TabsTrigger>
              <TabsTrigger value="policy-templates" className="flex items-center">
                <Settings2 className="mr-1 h-3 w-3" />
                Policy Templates
              </TabsTrigger>
            </TabsList>

            {/* Network School Years Tab */}
            <TabsContent value="school-years" className="space-y-4">
              <div className="flex justify-between items-center">
                <h3 className="text-lg font-medium">Network School Years</h3>
                <Dialog open={addingSchoolYear} onOpenChange={setAddingSchoolYear}>
                  <DialogTrigger asChild>
                    <Button>
                      <Plus className="mr-2 h-4 w-4" />
                      Add Network School Year
                    </Button>
                  </DialogTrigger>
                  <DialogContent className="sm:max-w-md">
                    <DialogHeader>
                      <DialogTitle>Create Network School Year</DialogTitle>
                    </DialogHeader>
                    <Form {...schoolYearForm}>
                      <form onSubmit={schoolYearForm.handleSubmit(onSubmitSchoolYear)} className="space-y-4">
                        <FormField
                          control={schoolYearForm.control}
                          name="name"
                          render={({ field }) => (
                            <FormItem>
                              <FormLabel>School Year Name</FormLabel>
                              <FormControl>
                                <Input 
                                  placeholder="e.g., 2024-2025" 
                                  {...field}
                                  onChange={(e) => handleNameChange(e.target.value)}
                                />
                              </FormControl>
                              <FormDescription>
                                Enter year range (e.g., "2024-2025"). Dates will auto-populate.
                              </FormDescription>
                              <FormMessage />
                            </FormItem>
                          )}
                        />
                        <FormField
                          control={schoolYearForm.control}
                          name="startDate"
                          render={({ field }) => (
                            <FormItem>
                              <FormLabel>Start Date</FormLabel>
                              <FormControl>
                                <Input type="date" {...field} />
                              </FormControl>
                              <FormMessage />
                            </FormItem>
                          )}
                        />
                        <FormField
                          control={schoolYearForm.control}
                          name="endDate"
                          render={({ field }) => (
                            <FormItem>
                              <FormLabel>End Date</FormLabel>
                              <FormControl>
                                <Input type="date" {...field} />
                              </FormControl>
                              <FormMessage />
                            </FormItem>
                          )}
                        />
                        <div className="flex justify-end space-x-2">
                          <Button type="button" variant="outline" onClick={() => setAddingSchoolYear(false)}>
                            Cancel
                          </Button>
                          <Button type="submit" disabled={createSchoolYearMutation.isPending}>
                            {createSchoolYearMutation.isPending ? "Creating..." : "Create School Year"}
                          </Button>
                        </div>
                      </form>
                    </Form>
                  </DialogContent>
                </Dialog>
              </div>

              <Card>
                <CardContent className="p-0">
                  <Table>
                    <TableHeader>
                      <TableRow>
                        <TableHead>School Year</TableHead>
                        <TableHead>Start Date</TableHead>
                        <TableHead>End Date</TableHead>
                        <TableHead>Holidays</TableHead>
                        <TableHead className="w-24">Actions</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {networkSchoolYears.map((year: any) => (
                        <TableRow key={year.id}>
                          <TableCell className="font-medium">{year.name}</TableCell>
                          <TableCell>{new Date(year.startDate).toLocaleDateString()}</TableCell>
                          <TableCell>{new Date(year.endDate).toLocaleDateString()}</TableCell>
                          <TableCell>
                            <div className="flex flex-wrap gap-1">
                              {year.holidays?.slice(0, 3).map((holiday: any, index: number) => (
                                <Badge key={index} variant="secondary" className="text-xs">
                                  {holiday.name}
                                </Badge>
                              ))}
                              {year.holidays?.length > 3 && (
                                <Badge variant="outline" className="text-xs">
                                  +{year.holidays.length - 3} more
                                </Badge>
                              )}
                            </div>
                          </TableCell>
                          <TableCell>
                            <div className="flex space-x-1">
                              <Button size="sm" variant="ghost">
                                <Edit className="h-3 w-3" />
                              </Button>
                              <Button size="sm" variant="ghost">
                                <Trash2 className="h-3 w-3" />
                              </Button>
                            </div>
                          </TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                </CardContent>
              </Card>
            </TabsContent>

            {/* System Holidays Tab */}
            <TabsContent value="system-holidays" className="space-y-4">
              <div className="flex justify-between items-center">
                <h3 className="text-lg font-medium">System Holidays</h3>
                <Dialog open={addingHoliday} onOpenChange={setAddingHoliday}>
                  <DialogTrigger asChild>
                    <Button>
                      <Plus className="mr-2 h-4 w-4" />
                      Add System Holiday
                    </Button>
                  </DialogTrigger>
                  <DialogContent className="sm:max-w-md">
                    <DialogHeader>
                      <DialogTitle>Create System Holiday</DialogTitle>
                    </DialogHeader>
                    <Form {...holidayForm}>
                      <form onSubmit={holidayForm.handleSubmit(onSubmitHoliday)} className="space-y-4">
                        <FormField
                          control={holidayForm.control}
                          name="name"
                          render={({ field }) => (
                            <FormItem>
                              <FormLabel>Holiday Name</FormLabel>
                              <FormControl>
                                <Input placeholder="e.g., Labor Day" {...field} />
                              </FormControl>
                              <FormMessage />
                            </FormItem>
                          )}
                        />
                        <FormField
                          control={holidayForm.control}
                          name="rule"
                          render={({ field }) => (
                            <FormItem>
                              <FormLabel>Holiday Rule</FormLabel>
                              <FormControl>
                                <Input placeholder="e.g., First Monday in September" {...field} />
                              </FormControl>
                              <FormDescription>
                                Describe when this holiday occurs each year
                              </FormDescription>
                              <FormMessage />
                            </FormItem>
                          )}
                        />
                        <FormField
                          control={holidayForm.control}
                          name="description"
                          render={({ field }) => (
                            <FormItem>
                              <FormLabel>Description (Optional)</FormLabel>
                              <FormControl>
                                <Input placeholder="Additional details about the holiday" {...field} />
                              </FormControl>
                              <FormMessage />
                            </FormItem>
                          )}
                        />
                        <div className="flex justify-end space-x-2">
                          <Button type="button" variant="outline" onClick={() => setAddingHoliday(false)}>
                            Cancel
                          </Button>
                          <Button type="submit" disabled={createHolidayMutation.isPending}>
                            {createHolidayMutation.isPending ? "Creating..." : "Create Holiday"}
                          </Button>
                        </div>
                      </form>
                    </Form>
                  </DialogContent>
                </Dialog>
              </div>

              <Card>
                <CardContent className="p-0">
                  <Table>
                    <TableHeader>
                      <TableRow>
                        <TableHead>Holiday Name</TableHead>
                        <TableHead>Rule</TableHead>
                        <TableHead>Description</TableHead>
                        <TableHead className="w-24">Actions</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {systemHolidays.map((holiday: any) => (
                        <TableRow key={holiday.id}>
                          <TableCell className="font-medium">{holiday.name}</TableCell>
                          <TableCell>{holiday.rule}</TableCell>
                          <TableCell>{holiday.description || "—"}</TableCell>
                          <TableCell>
                            <div className="flex space-x-1">
                              <Button size="sm" variant="ghost">
                                <Edit className="h-3 w-3" />
                              </Button>
                              <Button size="sm" variant="ghost">
                                <Trash2 className="h-3 w-3" />
                              </Button>
                            </div>
                          </TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                </CardContent>
              </Card>
            </TabsContent>

            {/* Role Templates Tab */}
            <TabsContent value="role-templates" className="space-y-4">
              <div className="flex justify-between items-center">
                <h3 className="text-lg font-medium">Role Templates</h3>
                <Button>
                  <Plus className="mr-2 h-4 w-4" />
                  Add Role Template
                </Button>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
                <Card>
                  <CardHeader>
                    <CardTitle className="text-base">Montessori School Roles</CardTitle>
                    <p className="text-sm text-gray-600">Standard Montessori school structure</p>
                  </CardHeader>
                  <CardContent>
                    <div className="space-y-2">
                      <div className="flex items-center justify-between">
                        <span className="text-sm">Head of School</span>
                        <Badge variant="secondary">1</Badge>
                      </div>
                      <div className="flex items-center justify-between">
                        <span className="text-sm">Lead Guide</span>
                        <Badge variant="secondary">3-5</Badge>
                      </div>
                      <div className="flex items-center justify-between">
                        <span className="text-sm">Assistant Guide</span>
                        <Badge variant="secondary">2-4</Badge>
                      </div>
                      <div className="flex items-center justify-between">
                        <span className="text-sm">Administrator</span>
                        <Badge variant="secondary">1-2</Badge>
                      </div>
                    </div>
                    <div className="flex space-x-2 mt-4">
                      <Button size="sm" variant="outline">
                        <Edit className="mr-1 h-3 w-3" />
                        Edit
                      </Button>
                      <Button size="sm" variant="outline">
                        Use Template
                      </Button>
                    </div>
                  </CardContent>
                </Card>

                <Card>
                  <CardHeader>
                    <CardTitle className="text-base">Micro School Roles</CardTitle>
                    <p className="text-sm text-gray-600">Minimal structure for small schools</p>
                  </CardHeader>
                  <CardContent>
                    <div className="space-y-2">
                      <div className="flex items-center justify-between">
                        <span className="text-sm">Teacher-Leader</span>
                        <Badge variant="secondary">1</Badge>
                      </div>
                      <div className="flex items-center justify-between">
                        <span className="text-sm">Assistant Teacher</span>
                        <Badge variant="secondary">1-2</Badge>
                      </div>
                      <div className="flex items-center justify-between">
                        <span className="text-sm">Parent Coordinator</span>
                        <Badge variant="secondary">1</Badge>
                      </div>
                    </div>
                    <div className="flex space-x-2 mt-4">
                      <Button size="sm" variant="outline">
                        <Edit className="mr-1 h-3 w-3" />
                        Edit
                      </Button>
                      <Button size="sm" variant="outline">
                        Use Template
                      </Button>
                    </div>
                  </CardContent>
                </Card>

                <Card>
                  <CardHeader>
                    <CardTitle className="text-base">Urban School Roles</CardTitle>
                    <p className="text-sm text-gray-600">Structure for larger urban schools</p>
                  </CardHeader>
                  <CardContent>
                    <div className="space-y-2">
                      <div className="flex items-center justify-between">
                        <span className="text-sm">Principal</span>
                        <Badge variant="secondary">1</Badge>
                      </div>
                      <div className="flex items-center justify-between">
                        <span className="text-sm">Lead Teacher</span>
                        <Badge variant="secondary">5-8</Badge>
                      </div>
                      <div className="flex items-center justify-between">
                        <span className="text-sm">Teaching Assistant</span>
                        <Badge variant="secondary">4-6</Badge>
                      </div>
                      <div className="flex items-center justify-between">
                        <span className="text-sm">Specialist</span>
                        <Badge variant="secondary">2-3</Badge>
                      </div>
                      <div className="flex items-center justify-between">
                        <span className="text-sm">Administrator</span>
                        <Badge variant="secondary">2-3</Badge>
                      </div>
                    </div>
                    <div className="flex space-x-2 mt-4">
                      <Button size="sm" variant="outline">
                        <Edit className="mr-1 h-3 w-3" />
                        Edit
                      </Button>
                      <Button size="sm" variant="outline">
                        Use Template
                      </Button>
                    </div>
                  </CardContent>
                </Card>
              </div>
            </TabsContent>

            {/* Tuition Templates Tab */}
            <TabsContent value="tuition-templates" className="space-y-4">
              <div className="flex justify-between items-center">
                <h3 className="text-lg font-medium">Tuition Templates</h3>
                <Button>
                  <Plus className="mr-2 h-4 w-4" />
                  Add Tuition Template
                </Button>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                <Card>
                  <CardHeader>
                    <CardTitle className="text-base">Standard Montessori Pricing</CardTitle>
                    <p className="text-sm text-gray-600">Traditional Montessori school tuition structure</p>
                  </CardHeader>
                  <CardContent>
                    <div className="space-y-3">
                      <div className="flex items-center justify-between">
                        <span className="text-sm font-medium">Primary (3-6 years)</span>
                        <span className="text-sm">$1,200/month</span>
                      </div>
                      <div className="flex items-center justify-between">
                        <span className="text-sm font-medium">Elementary (6-12 years)</span>
                        <span className="text-sm">$1,400/month</span>
                      </div>
                      <div className="flex items-center justify-between">
                        <span className="text-sm font-medium">Extended Day</span>
                        <span className="text-sm">$400/month</span>
                      </div>
                      <hr className="my-2" />
                      <div className="flex items-center justify-between">
                        <span className="text-sm font-medium">Sliding Scale</span>
                        <Badge variant="outline">20% off for families earning &lt;$50k</Badge>
                      </div>
                      <div className="flex items-center justify-between">
                        <span className="text-sm font-medium">Late Payment Fee</span>
                        <span className="text-sm">$25 after 10 days</span>
                      </div>
                    </div>
                    <div className="flex space-x-2 mt-4">
                      <Button size="sm" variant="outline">
                        <Edit className="mr-1 h-3 w-3" />
                        Edit
                      </Button>
                      <Button size="sm" variant="outline">
                        Use Template
                      </Button>
                    </div>
                  </CardContent>
                </Card>

                <Card>
                  <CardHeader>
                    <CardTitle className="text-base">Affordable Micro School</CardTitle>
                    <p className="text-sm text-gray-600">Lower-cost structure for community schools</p>
                  </CardHeader>
                  <CardContent>
                    <div className="space-y-3">
                      <div className="flex items-center justify-between">
                        <span className="text-sm font-medium">Multi-Age (3-9 years)</span>
                        <span className="text-sm">$800/month</span>
                      </div>
                      <div className="flex items-center justify-between">
                        <span className="text-sm font-medium">Part-Time (3 days)</span>
                        <span className="text-sm">$500/month</span>
                      </div>
                      <div className="flex items-center justify-between">
                        <span className="text-sm font-medium">Before/After Care</span>
                        <span className="text-sm">$200/month</span>
                      </div>
                      <hr className="my-2" />
                      <div className="flex items-center justify-between">
                        <span className="text-sm font-medium">Family Discount</span>
                        <Badge variant="outline">10% off 2nd child</Badge>
                      </div>
                      <div className="flex items-center justify-between">
                        <span className="text-sm font-medium">Payment Plans</span>
                        <span className="text-sm">10-month plan available</span>
                      </div>
                    </div>
                    <div className="flex space-x-2 mt-4">
                      <Button size="sm" variant="outline">
                        <Edit className="mr-1 h-3 w-3" />
                        Edit
                      </Button>
                      <Button size="sm" variant="outline">
                        Use Template
                      </Button>
                    </div>
                  </CardContent>
                </Card>

                <Card>
                  <CardHeader>
                    <CardTitle className="text-base">Urban Premium</CardTitle>
                    <p className="text-sm text-gray-600">Higher-end pricing for metro areas</p>
                  </CardHeader>
                  <CardContent>
                    <div className="space-y-3">
                      <div className="flex items-center justify-between">
                        <span className="text-sm font-medium">Primary (3-6 years)</span>
                        <span className="text-sm">$1,800/month</span>
                      </div>
                      <div className="flex items-center justify-between">
                        <span className="text-sm font-medium">Elementary (6-12 years)</span>
                        <span className="text-sm">$2,000/month</span>
                      </div>
                      <div className="flex items-center justify-between">
                        <span className="text-sm font-medium">Full Day Extended</span>
                        <span className="text-sm">$600/month</span>
                      </div>
                      <div className="flex items-center justify-between">
                        <span className="text-sm font-medium">Summer Program</span>
                        <span className="text-sm">$1,200/month</span>
                      </div>
                      <hr className="my-2" />
                      <div className="flex items-center justify-between">
                        <span className="text-sm font-medium">Need-Based Aid</span>
                        <Badge variant="outline">Up to 40% reduction</Badge>
                      </div>
                    </div>
                    <div className="flex space-x-2 mt-4">
                      <Button size="sm" variant="outline">
                        <Edit className="mr-1 h-3 w-3" />
                        Edit
                      </Button>
                      <Button size="sm" variant="outline">
                        Use Template
                      </Button>
                    </div>
                  </CardContent>
                </Card>

                <Card>
                  <CardHeader>
                    <CardTitle className="text-base">Subsidy-Integrated</CardTitle>
                    <p className="text-sm text-gray-600">Structure optimized for government subsidy programs</p>
                  </CardHeader>
                  <CardContent>
                    <div className="space-y-3">
                      <div className="flex items-center justify-between">
                        <span className="text-sm font-medium">CCAP Rate (Infant)</span>
                        <span className="text-sm">$975/month</span>
                      </div>
                      <div className="flex items-center justify-between">
                        <span className="text-sm font-medium">CCAP Rate (Toddler)</span>
                        <span className="text-sm">$867/month</span>
                      </div>
                      <div className="flex items-center justify-between">
                        <span className="text-sm font-medium">CCAP Rate (Preschool)</span>
                        <span className="text-sm">$758/month</span>
                      </div>
                      <div className="flex items-center justify-between">
                        <span className="text-sm font-medium">Private Pay</span>
                        <span className="text-sm">$1,100/month</span>
                      </div>
                      <hr className="my-2" />
                      <div className="flex items-center justify-between">
                        <span className="text-sm font-medium">Family Copay</span>
                        <Badge variant="outline">$10-$200/month</Badge>
                      </div>
                    </div>
                    <div className="flex space-x-2 mt-4">
                      <Button size="sm" variant="outline">
                        <Edit className="mr-1 h-3 w-3" />
                        Edit
                      </Button>
                      <Button size="sm" variant="outline">
                        Use Template
                      </Button>
                    </div>
                  </CardContent>
                </Card>
              </div>
            </TabsContent>

            {/* Schedule Templates Tab */}
            <TabsContent value="schedule-templates" className="space-y-4">
              <div className="flex justify-between items-center">
                <h3 className="text-lg font-medium">Schedule Templates</h3>
                <Button>
                  <Plus className="mr-2 h-4 w-4" />
                  Add Schedule Template
                </Button>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
                <Card>
                  <CardHeader>
                    <CardTitle className="text-base">Traditional Montessori</CardTitle>
                    <p className="text-sm text-gray-600">Classic 3-hour work cycle schedule</p>
                  </CardHeader>
                  <CardContent>
                    <div className="space-y-2">
                      <div className="flex items-center justify-between">
                        <span className="text-sm">Morning Work Cycle</span>
                        <span className="text-sm font-mono">8:30 AM - 11:30 AM</span>
                      </div>
                      <div className="flex items-center justify-between">
                        <span className="text-sm">Outdoor Time</span>
                        <span className="text-sm font-mono">11:30 AM - 12:00 PM</span>
                      </div>
                      <div className="flex items-center justify-between">
                        <span className="text-sm">Lunch</span>
                        <span className="text-sm font-mono">12:00 PM - 12:45 PM</span>
                      </div>
                      <div className="flex items-center justify-between">
                        <span className="text-sm">Afternoon Work</span>
                        <span className="text-sm font-mono">12:45 PM - 2:30 PM</span>
                      </div>
                      <div className="flex items-center justify-between">
                        <span className="text-sm">Extended Day</span>
                        <span className="text-sm font-mono">2:30 PM - 5:30 PM</span>
                      </div>
                    </div>
                    <div className="flex space-x-2 mt-4">
                      <Button size="sm" variant="outline">
                        <Edit className="mr-1 h-3 w-3" />
                        Edit
                      </Button>
                      <Button size="sm" variant="outline">
                        Use Template
                      </Button>
                    </div>
                  </CardContent>
                </Card>

                <Card>
                  <CardHeader>
                    <CardTitle className="text-base">Part-Time Program</CardTitle>
                    <p className="text-sm text-gray-600">Shorter schedule for younger children</p>
                  </CardHeader>
                  <CardContent>
                    <div className="space-y-2">
                      <div className="flex items-center justify-between">
                        <span className="text-sm">Morning Arrival</span>
                        <span className="text-sm font-mono">9:00 AM - 9:15 AM</span>
                      </div>
                      <div className="flex items-center justify-between">
                        <span className="text-sm">Work Cycle</span>
                        <span className="text-sm font-mono">9:15 AM - 11:45 AM</span>
                      </div>
                      <div className="flex items-center justify-between">
                        <span className="text-sm">Snack & Outside</span>
                        <span className="text-sm font-mono">11:45 AM - 12:30 PM</span>
                      </div>
                      <div className="flex items-center justify-between">
                        <span className="text-sm">Dismissal</span>
                        <span className="text-sm font-mono">12:30 PM</span>
                      </div>
                    </div>
                    <div className="mt-4">
                      <Badge variant="secondary">Mon, Wed, Fri</Badge>
                    </div>
                    <div className="flex space-x-2 mt-4">
                      <Button size="sm" variant="outline">
                        <Edit className="mr-1 h-3 w-3" />
                        Edit
                      </Button>
                      <Button size="sm" variant="outline">
                        Use Template
                      </Button>
                    </div>
                  </CardContent>
                </Card>

                <Card>
                  <CardHeader>
                    <CardTitle className="text-base">Extended Day</CardTitle>
                    <p className="text-sm text-gray-600">Full day with before and after care</p>
                  </CardHeader>
                  <CardContent>
                    <div className="space-y-2">
                      <div className="flex items-center justify-between">
                        <span className="text-sm">Early Care</span>
                        <span className="text-sm font-mono">7:00 AM - 8:30 AM</span>
                      </div>
                      <div className="flex items-center justify-between">
                        <span className="text-sm">Core Program</span>
                        <span className="text-sm font-mono">8:30 AM - 3:00 PM</span>
                      </div>
                      <div className="flex items-center justify-between">
                        <span className="text-sm">After Care</span>
                        <span className="text-sm font-mono">3:00 PM - 6:00 PM</span>
                      </div>
                    </div>
                    <div className="mt-4">
                      <Badge variant="default">Monday - Friday</Badge>
                    </div>
                    <div className="flex space-x-2 mt-4">
                      <Button size="sm" variant="outline">
                        <Edit className="mr-1 h-3 w-3" />
                        Edit
                      </Button>
                      <Button size="sm" variant="outline">
                        Use Template
                      </Button>
                    </div>
                  </CardContent>
                </Card>
              </div>
            </TabsContent>

            {/* Policy Templates Tab */}
            <TabsContent value="policy-templates" className="space-y-4">
              <div className="flex justify-between items-center">
                <h3 className="text-lg font-medium">Policy Templates</h3>
                <Button>
                  <Plus className="mr-2 h-4 w-4" />
                  Add Policy Template
                </Button>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                <Card>
                  <CardHeader>
                    <CardTitle className="text-base">Enrollment Policies</CardTitle>
                    <p className="text-sm text-gray-600">Standard enrollment and admission procedures</p>
                  </CardHeader>
                  <CardContent>
                    <div className="space-y-3">
                      <div className="border-l-4 border-blue-200 pl-4">
                        <p className="text-sm font-medium">Application Deadline</p>
                        <p className="text-xs text-gray-600">Rolling admissions with priority deadline of March 1st</p>
                      </div>
                      <div className="border-l-4 border-blue-200 pl-4">
                        <p className="text-sm font-medium">Observation Visit</p>
                        <p className="text-xs text-gray-600">Required 2-hour classroom observation for all applicants</p>
                      </div>
                      <div className="border-l-4 border-blue-200 pl-4">
                        <p className="text-sm font-medium">Enrollment Deposit</p>
                        <p className="text-xs text-gray-600">$500 non-refundable deposit to secure placement</p>
                      </div>
                      <div className="border-l-4 border-blue-200 pl-4">
                        <p className="text-sm font-medium">Withdrawal Policy</p>
                        <p className="text-xs text-gray-600">30-day written notice required for withdrawal</p>
                      </div>
                    </div>
                    <div className="flex space-x-2 mt-4">
                      <Button size="sm" variant="outline">
                        <Edit className="mr-1 h-3 w-3" />
                        Edit
                      </Button>
                      <Button size="sm" variant="outline">
                        Use Template
                      </Button>
                    </div>
                  </CardContent>
                </Card>

                <Card>
                  <CardHeader>
                    <CardTitle className="text-base">Health & Safety</CardTitle>
                    <p className="text-sm text-gray-600">Health policies and safety procedures</p>
                  </CardHeader>
                  <CardContent>
                    <div className="space-y-3">
                      <div className="border-l-4 border-green-200 pl-4">
                        <p className="text-sm font-medium">Vaccination Requirements</p>
                        <p className="text-xs text-gray-600">State-required immunizations must be current</p>
                      </div>
                      <div className="border-l-4 border-green-200 pl-4">
                        <p className="text-sm font-medium">Illness Policy</p>
                        <p className="text-xs text-gray-600">24-hour fever-free period before returning to school</p>
                      </div>
                      <div className="border-l-4 border-green-200 pl-4">
                        <p className="text-sm font-medium">Emergency Procedures</p>
                        <p className="text-xs text-gray-600">Fire, tornado, and lockdown drills conducted monthly</p>
                      </div>
                      <div className="border-l-4 border-green-200 pl-4">
                        <p className="text-sm font-medium">Medication Administration</p>
                        <p className="text-xs text-gray-600">Written authorization required for all medications</p>
                      </div>
                    </div>
                    <div className="flex space-x-2 mt-4">
                      <Button size="sm" variant="outline">
                        <Edit className="mr-1 h-3 w-3" />
                        Edit
                      </Button>
                      <Button size="sm" variant="outline">
                        Use Template
                      </Button>
                    </div>
                  </CardContent>
                </Card>

                <Card>
                  <CardHeader>
                    <CardTitle className="text-base">Communication Policies</CardTitle>
                    <p className="text-sm text-gray-600">Parent communication and feedback protocols</p>
                  </CardHeader>
                  <CardContent>
                    <div className="space-y-3">
                      <div className="border-l-4 border-purple-200 pl-4">
                        <p className="text-sm font-medium">Parent Conferences</p>
                        <p className="text-xs text-gray-600">Scheduled twice yearly, additional meetings as needed</p>
                      </div>
                      <div className="border-l-4 border-purple-200 pl-4">
                        <p className="text-sm font-medium">Progress Reports</p>
                        <p className="text-xs text-gray-600">Narrative reports issued three times per year</p>
                      </div>
                      <div className="border-l-4 border-purple-200 pl-4">
                        <p className="text-sm font-medium">Daily Communication</p>
                        <p className="text-xs text-gray-600">Daily sheets for toddlers, weekly updates for older children</p>
                      </div>
                      <div className="border-l-4 border-purple-200 pl-4">
                        <p className="text-sm font-medium">Parent Involvement</p>
                        <p className="text-xs text-gray-600">Minimum 20 hours volunteer time per family per year</p>
                      </div>
                    </div>
                    <div className="flex space-x-2 mt-4">
                      <Button size="sm" variant="outline">
                        <Edit className="mr-1 h-3 w-3" />
                        Edit
                      </Button>
                      <Button size="sm" variant="outline">
                        Use Template
                      </Button>
                    </div>
                  </CardContent>
                </Card>

                <Card>
                  <CardHeader>
                    <CardTitle className="text-base">Financial Policies</CardTitle>
                    <p className="text-sm text-gray-600">Tuition, payment, and financial aid policies</p>
                  </CardHeader>
                  <CardContent>
                    <div className="space-y-3">
                      <div className="border-l-4 border-yellow-200 pl-4">
                        <p className="text-sm font-medium">Tuition Payment</p>
                        <p className="text-xs text-gray-600">Monthly payments due by the 1st of each month</p>
                      </div>
                      <div className="border-l-4 border-yellow-200 pl-4">
                        <p className="text-sm font-medium">Late Fees</p>
                        <p className="text-xs text-gray-600">$25 fee assessed after 10-day grace period</p>
                      </div>
                      <div className="border-l-4 border-yellow-200 pl-4">
                        <p className="text-sm font-medium">Financial Aid</p>
                        <p className="text-xs text-gray-600">Need-based assistance available, apply by February 1st</p>
                      </div>
                      <div className="border-l-4 border-yellow-200 pl-4">
                        <p className="text-sm font-medium">Payment Plans</p>
                        <p className="text-xs text-gray-600">10-month payment plan available upon request</p>
                      </div>
                    </div>
                    <div className="flex space-x-2 mt-4">
                      <Button size="sm" variant="outline">
                        <Edit className="mr-1 h-3 w-3" />
                        Edit
                      </Button>
                      <Button size="sm" variant="outline">
                        Use Template
                      </Button>
                    </div>
                  </CardContent>
                </Card>
              </div>
            </TabsContent>
          </Tabs>
        </CardContent>
      </Card>
    </div>
  );
}
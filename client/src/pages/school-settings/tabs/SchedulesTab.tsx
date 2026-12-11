import { useState } from "react";
import { useQuery, useMutation } from "@tanstack/react-query";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Form, FormControl, FormField, FormItem, FormLabel, FormMessage } from "@/components/ui/form";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { Plus, Edit, Trash2, Clock, Calendar, BookOpen, Users, MapPin } from "lucide-react";
import { toast } from "@/hooks/use-toast";
import { apiService } from "@/lib/apiService";
import { queryClient } from "@/lib/queryClient";
import { LoadingState } from "@/components/shared/LoadingState";
import { DataTable } from "@/components/shared/DataTable";

interface SchedulesTabProps {
  schoolId: string;
}

// Form schemas
const classroomScheduleSchema = z.object({
  classroomId: z.string().min(1, "Classroom is required"),
  dayOfWeek: z.enum(["monday", "tuesday", "wednesday", "thursday", "friday", "saturday", "sunday"]),
  startTime: z.string().min(1, "Start time is required"),
  endTime: z.string().min(1, "End time is required"),
  programType: z.enum(["full_day", "half_day", "extended_care", "enrichment"]),
  maxCapacity: z.string().min(1, "Max capacity is required"),
  isActive: z.boolean().default(true),
});

const programOfferingSchema = z.object({
  name: z.string().min(1, "Program name is required"),
  description: z.string().optional(),
  ageGroups: z.array(z.string()).min(1, "At least one age group is required"),
  duration: z.string().min(1, "Duration is required"),
  frequency: z.enum(["daily", "weekly", "monthly", "seasonal"]),
  isActive: z.boolean().default(true),
});

type ClassroomScheduleForm = z.infer<typeof classroomScheduleSchema>;
type ProgramOfferingForm = z.infer<typeof programOfferingSchema>;

export default function SchedulesTab({ schoolId }: SchedulesTabProps) {
  const [activeTab, setActiveTab] = useState("classroom-schedules");
  const [addingSchedule, setAddingSchedule] = useState(false);
  const [editingSchedule, setEditingSchedule] = useState<any>(null);
  const [addingProgram, setAddingProgram] = useState(false);
  const [editingProgram, setEditingProgram] = useState<any>(null);

  // Fetch classroom schedules
  const { data: classroomSchedules = [], isLoading: schedulesLoading } = useQuery({
    queryKey: ['/api/schools', schoolId, 'classroom-schedules'],
    queryFn: () => apiService.schedules.getClassroomSchedules(schoolId),
  });

  // Fetch program offerings
  const { data: programOfferings = [], isLoading: programsLoading } = useQuery({
    queryKey: ['/api/schools', schoolId, 'classroom-schedules'],
    queryFn: () => apiService.schedules.getClassroomSchedules(schoolId),
  });

  // Fetch classrooms for schedule assignment
  const { data: classrooms = [], isLoading: classroomsLoading } = useQuery({
    queryKey: ['/api/schools', schoolId, 'classrooms'],
    queryFn: () => apiService.classrooms.list(schoolId),
  });

  // Mock data for demonstration
  const mockClassroomSchedules = [
    {
      id: "1",
      classroomName: "Infant Room A",
      dayOfWeek: "monday",
      startTime: "7:30 AM",
      endTime: "6:00 PM",
      programType: "full_day",
      maxCapacity: 8,
      currentEnrollment: 6,
      isActive: true,
    },
    {
      id: "2",
      classroomName: "Toddler Room B",
      dayOfWeek: "monday",
      startTime: "8:00 AM",
      endTime: "5:30 PM",
      programType: "full_day",
      maxCapacity: 12,
      currentEnrollment: 10,
      isActive: true,
    },
    {
      id: "3",
      classroomName: "Primary Room C",
      dayOfWeek: "monday",
      startTime: "8:30 AM",
      endTime: "12:30 PM",
      programType: "half_day",
      maxCapacity: 16,
      currentEnrollment: 14,
      isActive: true,
    },
  ];

  const mockPrograms = [
    {
      id: "1",
      name: "Morning Montessori",
      description: "Traditional Montessori work cycle",
      ageGroups: ["Toddler", "Primary"],
      duration: "3 hours",
      frequency: "daily",
      enrolledChildren: 42,
      isActive: true,
    },
    {
      id: "2",
      name: "Extended Care",
      description: "Before and after school care",
      ageGroups: ["All Ages"],
      duration: "2-4 hours",
      frequency: "daily",
      enrolledChildren: 28,
      isActive: true,
    },
    {
      id: "3",
      name: "Music & Movement",
      description: "Weekly music and movement enrichment",
      ageGroups: ["Toddler", "Primary"],
      duration: "45 minutes",
      frequency: "weekly",
      enrolledChildren: 35,
      isActive: true,
    },
  ];

  // Forms
  const scheduleForm = useForm<ClassroomScheduleForm>({
    resolver: zodResolver(classroomScheduleSchema),
    defaultValues: {
      classroomId: "",
      dayOfWeek: "monday",
      startTime: "",
      endTime: "",
      programType: "full_day",
      maxCapacity: "",
      isActive: true,
    },
  });

  const programForm = useForm<ProgramOfferingForm>({
    resolver: zodResolver(programOfferingSchema),
    defaultValues: {
      name: "",
      description: "",
      ageGroups: [],
      duration: "",
      frequency: "daily",
      isActive: true,
    },
  });

  // Table columns
  const scheduleColumns = [
    {
      key: "classroomName",
      header: "Classroom",
      sortable: true,
      searchable: true,
      render: (schedule: any) => (
        <div>
          <p className="font-medium">{schedule.classroomName}</p>
          <p className="text-sm text-muted-foreground capitalize">{schedule.dayOfWeek}</p>
        </div>
      ),
    },
    {
      key: "timeRange",
      header: "Time",
      render: (schedule: any) => (
        <div>
          <p className="font-medium">{schedule.startTime} - {schedule.endTime}</p>
          <p className="text-sm text-muted-foreground capitalize">
            {schedule.programType.replace('_', ' ')}
          </p>
        </div>
      ),
    },
    {
      key: "capacity",
      header: "Capacity",
      render: (schedule: any) => (
        <div>
          <p className="font-medium">{schedule.currentEnrollment}/{schedule.maxCapacity}</p>
          <p className="text-sm text-muted-foreground">
            {Math.round((schedule.currentEnrollment / schedule.maxCapacity) * 100)}% full
          </p>
        </div>
      ),
    },
    {
      key: "isActive",
      header: "Status",
      render: (schedule: any) => (
        <Badge variant={schedule.isActive ? "default" : "secondary"}>
          {schedule.isActive ? "Active" : "Inactive"}
        </Badge>
      ),
    },
  ];

  const programColumns = [
    {
      key: "name",
      header: "Program Name",
      sortable: true,
      searchable: true,
      render: (program: any) => (
        <div>
          <p className="font-medium">{program.name}</p>
          <p className="text-sm text-muted-foreground">{program.description}</p>
        </div>
      ),
    },
    {
      key: "ageGroups",
      header: "Age Groups",
      render: (program: any) => (
        <div className="flex flex-wrap gap-1">
          {program.ageGroups.map((age: string, index: number) => (
            <Badge key={index} variant="outline" className="text-xs">
              {age}
            </Badge>
          ))}
        </div>
      ),
    },
    {
      key: "duration",
      header: "Duration",
      render: (program: any) => (
        <div>
          <p className="font-medium">{program.duration}</p>
          <p className="text-sm text-muted-foreground capitalize">{program.frequency}</p>
        </div>
      ),
    },
    {
      key: "enrolledChildren",
      header: "Enrollment",
      render: (program: any) => (
        <Badge variant="outline">{program.enrolledChildren} children</Badge>
      ),
    },
  ];

  const scheduleActions = (schedule: any) => (
    <div className="flex gap-2">
      <Button
        variant="ghost"
        size="sm"
        onClick={() => setEditingSchedule(schedule)}
      >
        <Edit className="h-4 w-4" />
      </Button>
    </div>
  );

  const programActions = (program: any) => (
    <div className="flex gap-2">
      <Button
        variant="ghost"
        size="sm"
        onClick={() => setEditingProgram(program)}
      >
        <Edit className="h-4 w-4" />
      </Button>
    </div>
  );

  if (schedulesLoading || programsLoading || classroomsLoading) {
    return <LoadingState type="spinner" message="Loading schedules..." />;
  }

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <div>
          <h3 className="text-lg font-semibold">Schedule Management</h3>
          <p className="text-sm text-muted-foreground mt-1">
            Manage classroom schedules, program offerings, and operational hours.
          </p>
        </div>
      </div>

      <Tabs value={activeTab} onValueChange={setActiveTab} className="w-full">
        <TabsList className="grid w-full grid-cols-3">
          <TabsTrigger value="classroom-schedules">Classroom Schedules</TabsTrigger>
          <TabsTrigger value="program-offerings">Program Offerings</TabsTrigger>
          <TabsTrigger value="operational-hours">Operational Hours</TabsTrigger>
        </TabsList>

        <TabsContent value="classroom-schedules" className="space-y-6">
          <Card>
            <CardHeader>
              <div className="flex justify-between items-center">
                <div>
                  <CardTitle className="flex items-center">
                    <Clock className="mr-2 h-5 w-5" />
                    Classroom Schedules
                  </CardTitle>
                  <p className="text-sm text-muted-foreground mt-1">
                    Configure daily schedules and capacity for each classroom.
                  </p>
                </div>
                <Button onClick={() => setAddingSchedule(true)}>
                  <Plus className="mr-2 h-4 w-4" />
                  Add Schedule
                </Button>
              </div>
            </CardHeader>
            <CardContent>
              <DataTable
                data={mockClassroomSchedules}
                columns={scheduleColumns}
                actions={scheduleActions}
                searchPlaceholder="Search classroom schedules..."
                emptyMessage="No classroom schedules found"
              />
            </CardContent>
          </Card>
        </TabsContent>

        <TabsContent value="program-offerings" className="space-y-6">
          <Card>
            <CardHeader>
              <div className="flex justify-between items-center">
                <div>
                  <CardTitle className="flex items-center">
                    <BookOpen className="mr-2 h-5 w-5" />
                    Program Offerings
                  </CardTitle>
                  <p className="text-sm text-muted-foreground mt-1">
                    Manage educational programs and enrichment offerings.
                  </p>
                </div>
                <Button onClick={() => setAddingProgram(true)}>
                  <Plus className="mr-2 h-4 w-4" />
                  Add Program
                </Button>
              </div>
            </CardHeader>
            <CardContent>
              <DataTable
                data={mockPrograms}
                columns={programColumns}
                actions={programActions}
                searchPlaceholder="Search programs..."
                emptyMessage="No programs found"
              />
            </CardContent>
          </Card>
        </TabsContent>

        <TabsContent value="operational-hours" className="space-y-6">
          <Card>
            <CardHeader>
              <CardTitle className="flex items-center">
                <Calendar className="mr-2 h-5 w-5" />
                Operational Hours
              </CardTitle>
              <p className="text-sm text-muted-foreground mt-1">
                Set school-wide operational hours and special schedules.
              </p>
            </CardHeader>
            <CardContent>
              <div className="space-y-4">
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  {['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday'].map((day) => (
                    <div key={day} className="flex items-center justify-between p-4 border rounded-lg">
                      <div>
                        <p className="font-medium">{day}</p>
                        <p className="text-sm text-muted-foreground">7:30 AM - 6:00 PM</p>
                      </div>
                      <Button variant="ghost" size="sm">
                        <Edit className="h-4 w-4" />
                      </Button>
                    </div>
                  ))}
                </div>

                <div className="mt-6">
                  <h4 className="font-medium mb-3">Special Schedules</h4>
                  <div className="space-y-2">
                    <div className="flex items-center justify-between p-3 border rounded-lg">
                      <div>
                        <p className="font-medium">Early Release Days</p>
                        <p className="text-sm text-muted-foreground">12:00 PM dismissal</p>
                      </div>
                      <Button variant="ghost" size="sm">Configure</Button>
                    </div>
                    <div className="flex items-center justify-between p-3 border rounded-lg">
                      <div>
                        <p className="font-medium">Professional Development Days</p>
                        <p className="text-sm text-muted-foreground">Staff only, no students</p>
                      </div>
                      <Button variant="ghost" size="sm">Configure</Button>
                    </div>
                  </div>
                </div>
              </div>
            </CardContent>
          </Card>
        </TabsContent>
      </Tabs>
    </div>
  );
}
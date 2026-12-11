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
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { Plus, Edit, Trash2, DollarSign, CreditCard, Users, TrendingUp, Settings } from "lucide-react";
import { toast } from "@/hooks/use-toast";
import { apiService } from "@/lib/apiService";
import { queryClient } from "@/lib/queryClient";
import { LoadingState } from "@/components/shared/LoadingState";
import { DataTable } from "@/components/shared/DataTable";

interface BillingTabProps {
  schoolId: string;
}

// Form schemas
const tuitionPlanSchema = z.object({
  name: z.string().min(1, "Plan name is required"),
  amount: z.string().min(1, "Amount is required"),
  frequency: z.enum(["weekly", "monthly", "quarterly", "annually"]),
  description: z.string().optional(),
  isActive: z.boolean().default(true),
});

const slidingScaleRuleSchema = z.object({
  familySize: z.string().min(1, "Family size is required"),
  incomeMin: z.string().min(1, "Minimum income is required"),
  incomeMax: z.string().min(1, "Maximum income is required"),
  discountPercentage: z.string().min(1, "Discount percentage is required"),
});

type TuitionPlanForm = z.infer<typeof tuitionPlanSchema>;
type SlidingScaleRuleForm = z.infer<typeof slidingScaleRuleSchema>;

export default function BillingTab({ schoolId }: BillingTabProps) {
  const [activeTab, setActiveTab] = useState("overview");
  const [addingPlan, setAddingPlan] = useState(false);
  const [editingPlan, setEditingPlan] = useState<any>(null);
  const [addingRule, setAddingRule] = useState(false);
  const [editingRule, setEditingRule] = useState<any>(null);

  // Fetch tuition plans
  const { data: tuitionPlans = [], isLoading: plansLoading } = useQuery({
    queryKey: ['/api/schools', schoolId, 'tuition-plans'],
    queryFn: () => apiService.billing.getTuitionPlans(schoolId),
  });

  // Fetch sliding scale policies
  const { data: slidingScalePolicies = [], isLoading: policiesLoading } = useQuery({
    queryKey: ['/api/schools', schoolId, 'sliding-scale-policies'],
    queryFn: () => apiService.billing.getSlidingScalePolicies(schoolId),
  });

  // Fetch subsidy programs (if any)
  const { data: subsidyPrograms = [], isLoading: subsidiesLoading } = useQuery({
    queryKey: ['/api/schools', schoolId, 'public-subsidies'],
    queryFn: () => apiService.billing.getSubsidyPrograms(schoolId),
  });

  // Mock data for demonstration (replace with actual API data)
  const mockTuitionPlans = [
    {
      id: "1",
      name: "Standard Monthly",
      amount: "$1,200",
      frequency: "monthly",
      description: "Standard monthly tuition",
      enrolledFamilies: 45,
      isActive: true,
      createdAt: "2024-01-15",
    },
    {
      id: "2", 
      name: "Annual Discount",
      amount: "$13,200",
      frequency: "annually",
      description: "Annual payment with 8% discount",
      enrolledFamilies: 12,
      isActive: true,
      createdAt: "2024-01-15",
    },
    {
      id: "3",
      name: "Half-Day Program",
      amount: "$800",
      frequency: "monthly",
      description: "Reduced tuition for half-day program",
      enrolledFamilies: 8,
      isActive: true,
      createdAt: "2024-01-15",
    },
  ];

  const mockSlidingScaleRules = [
    {
      id: "1",
      familySize: "2-3",
      incomeRange: "$30,000 - $50,000",
      discountPercentage: "15%",
      eligibleFamilies: 8,
    },
    {
      id: "2",
      familySize: "4-5",
      incomeRange: "$40,000 - $65,000", 
      discountPercentage: "20%",
      eligibleFamilies: 12,
    },
    {
      id: "3",
      familySize: "6+",
      incomeRange: "$50,000 - $80,000",
      discountPercentage: "25%", 
      eligibleFamilies: 5,
    },
  ];

  // Forms
  const tuitionPlanForm = useForm<TuitionPlanForm>({
    resolver: zodResolver(tuitionPlanSchema),
    defaultValues: {
      name: "",
      amount: "",
      frequency: "monthly",
      description: "",
      isActive: true,
    },
  });

  const slidingScaleForm = useForm<SlidingScaleRuleForm>({
    resolver: zodResolver(slidingScaleRuleSchema),
    defaultValues: {
      familySize: "",
      incomeMin: "",
      incomeMax: "",
      discountPercentage: "",
    },
  });

  // Table columns
  const tuitionPlanColumns = [
    {
      key: "name",
      header: "Plan Name",
      sortable: true,
      searchable: true,
      render: (plan: any) => (
        <div>
          <p className="font-medium">{plan.name}</p>
          <p className="text-sm text-muted-foreground">{plan.description}</p>
        </div>
      ),
    },
    {
      key: "amount",
      header: "Amount",
      sortable: true,
      render: (plan: any) => (
        <div>
          <p className="font-medium">{plan.amount}</p>
          <p className="text-sm text-muted-foreground capitalize">{plan.frequency}</p>
        </div>
      ),
    },
    {
      key: "enrolledFamilies",
      header: "Enrolled Families",
      sortable: true,
      render: (plan: any) => (
        <Badge variant="outline">{plan.enrolledFamilies} families</Badge>
      ),
    },
    {
      key: "isActive",
      header: "Status",
      render: (plan: any) => (
        <Badge variant={plan.isActive ? "default" : "secondary"}>
          {plan.isActive ? "Active" : "Inactive"}
        </Badge>
      ),
    },
  ];

  const slidingScaleColumns = [
    {
      key: "familySize",
      header: "Family Size",
      sortable: true,
    },
    {
      key: "incomeRange",
      header: "Income Range",
      sortable: true,
    },
    {
      key: "discountPercentage",
      header: "Discount",
      sortable: true,
      render: (rule: any) => (
        <Badge variant="outline">{rule.discountPercentage} off</Badge>
      ),
    },
    {
      key: "eligibleFamilies",
      header: "Eligible Families",
      render: (rule: any) => (
        <span className="text-sm">{rule.eligibleFamilies} families</span>
      ),
    },
  ];

  const tuitionPlanActions = (plan: any) => (
    <div className="flex gap-2">
      <Button
        variant="ghost"
        size="sm"
        onClick={() => setEditingPlan(plan)}
      >
        <Edit className="h-4 w-4" />
      </Button>
    </div>
  );

  const slidingScaleActions = (rule: any) => (
    <div className="flex gap-2">
      <Button
        variant="ghost"
        size="sm"
        onClick={() => setEditingRule(rule)}
      >
        <Edit className="h-4 w-4" />
      </Button>
    </div>
  );

  if (plansLoading || policiesLoading) {
    return <LoadingState type="spinner" message="Loading billing configuration..." />;
  }

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <div>
          <h3 className="text-lg font-semibold">Billing Configuration</h3>
          <p className="text-sm text-muted-foreground mt-1">
            Manage tuition plans, sliding scale policies, and payment settings for your school.
          </p>
        </div>
      </div>

      <Tabs value={activeTab} onValueChange={setActiveTab} className="w-full">
        <TabsList className="grid w-full grid-cols-5">
          <TabsTrigger value="overview">Overview</TabsTrigger>
          <TabsTrigger value="tuition-plans">Tuition Plans</TabsTrigger>
          <TabsTrigger value="sliding-scale">Sliding Scale</TabsTrigger>
          <TabsTrigger value="subsidies">Subsidies</TabsTrigger>
          <TabsTrigger value="payment-settings">Payment Settings</TabsTrigger>
        </TabsList>

        <TabsContent value="overview" className="space-y-6">
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-6 mb-6">
            {/* Financial Summary Cards */}
            <Card>
              <CardContent className="p-6">
                <div className="flex items-center">
                  <div className="p-2 bg-blue-100 rounded-lg">
                    <DollarSign className="h-6 w-6 text-blue-600" />
                  </div>
                  <div className="ml-4">
                    <p className="text-sm font-medium text-gray-600">Monthly Revenue</p>
                    <p className="text-2xl font-bold text-gray-900">$45,600</p>
                    <p className="text-sm text-green-600 mt-1">+12% this month</p>
                  </div>
                </div>
              </CardContent>
            </Card>

            <Card>
              <CardContent className="p-6">
                <div className="flex items-center">
                  <div className="p-2 bg-green-100 rounded-lg">
                    <Users className="h-6 w-6 text-green-600" />
                  </div>
                  <div className="ml-4">
                    <p className="text-sm font-medium text-gray-600">Active Families</p>
                    <p className="text-2xl font-bold text-gray-900">127</p>
                    <p className="text-sm text-green-600 mt-1">3 new this month</p>
                  </div>
                </div>
              </CardContent>
            </Card>

            <Card>
              <CardContent className="p-6">
                <div className="flex items-center">
                  <div className="p-2 bg-orange-100 rounded-lg">
                    <TrendingUp className="h-6 w-6 text-orange-600" />
                  </div>
                  <div className="ml-4">
                    <p className="text-sm font-medium text-gray-600">Outstanding</p>
                    <p className="text-2xl font-bold text-gray-900">$8,240</p>
                    <p className="text-sm text-orange-600 mt-1">15 families</p>
                  </div>
                </div>
              </CardContent>
            </Card>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            {/* Quick Actions */}
            <Card>
              <CardHeader>
                <CardTitle>Quick Actions</CardTitle>
                <p className="text-sm text-muted-foreground">
                  Common billing tasks and shortcuts.
                </p>
              </CardHeader>
              <CardContent className="space-y-3">
                <Button variant="outline" className="w-full justify-start">
                  <Plus className="mr-2 h-4 w-4" />
                  Create New Invoice
                </Button>
                <Button variant="outline" className="w-full justify-start">
                  <Users className="mr-2 h-4 w-4" />
                  Run Monthly Billing
                </Button>
                <Button variant="outline" className="w-full justify-start">
                  <TrendingUp className="mr-2 h-4 w-4" />
                  Send Payment Reminders
                </Button>
                <Button variant="outline" className="w-full justify-start">
                  <CreditCard className="mr-2 h-4 w-4" />
                  Export Financial Report
                </Button>
              </CardContent>
            </Card>

            {/* Recent Activity */}
            <Card>
              <CardHeader>
                <CardTitle>Recent Activity</CardTitle>
                <p className="text-sm text-muted-foreground">
                  Latest billing and payment activity.
                </p>
              </CardHeader>
              <CardContent>
                <div className="space-y-3">
                  <div className="flex items-center space-x-3 p-3 bg-green-50 rounded-lg">
                    <div className="w-2 h-2 bg-green-600 rounded-full"></div>
                    <div className="flex-1">
                      <p className="text-sm font-medium">Payment received from Johnson Family</p>
                      <p className="text-xs text-muted-foreground">$1,200 • 2 hours ago</p>
                    </div>
                  </div>
                  <div className="flex items-center space-x-3 p-3 bg-blue-50 rounded-lg">
                    <div className="w-2 h-2 bg-blue-600 rounded-full"></div>
                    <div className="flex-1">
                      <p className="text-sm font-medium">Monthly invoices generated</p>
                      <p className="text-xs text-muted-foreground">127 families • 1 day ago</p>
                    </div>
                  </div>
                  <div className="flex items-center space-x-3 p-3 bg-orange-50 rounded-lg">
                    <div className="w-2 h-2 bg-orange-600 rounded-full"></div>
                    <div className="flex-1">
                      <p className="text-sm font-medium">Late fee applied</p>
                      <p className="text-xs text-muted-foreground">3 families • 2 days ago</p>
                    </div>
                  </div>
                </div>
              </CardContent>
            </Card>
          </div>
        </TabsContent>

        <TabsContent value="tuition-plans" className="space-y-6">
          <Card>
            <CardHeader>
              <div className="flex justify-between items-center">
                <div>
                  <CardTitle className="flex items-center">
                    <DollarSign className="mr-2 h-5 w-5" />
                    Tuition Plans
                  </CardTitle>
                  <p className="text-sm text-muted-foreground mt-1">
                    Configure different tuition plans and pricing structures.
                  </p>
                </div>
                <Button onClick={() => setAddingPlan(true)}>
                  <Plus className="mr-2 h-4 w-4" />
                  Add Plan
                </Button>
              </div>
            </CardHeader>
            <CardContent>
              <DataTable
                data={mockTuitionPlans}
                columns={tuitionPlanColumns}
                actions={tuitionPlanActions}
                searchPlaceholder="Search tuition plans..."
                emptyMessage="No tuition plans found"
              />
            </CardContent>
          </Card>
        </TabsContent>

        <TabsContent value="sliding-scale" className="space-y-6">
          <Card>
            <CardHeader>
              <div className="flex justify-between items-center">
                <div>
                  <CardTitle className="flex items-center">
                    <TrendingUp className="mr-2 h-5 w-5" />
                    Sliding Scale Policy
                  </CardTitle>
                  <p className="text-sm text-muted-foreground mt-1">
                    Configure income-based tuition discounts for families.
                  </p>
                </div>
                <Button onClick={() => setAddingRule(true)}>
                  <Plus className="mr-2 h-4 w-4" />
                  Add Rule
                </Button>
              </div>
            </CardHeader>
            <CardContent>
              <DataTable
                data={mockSlidingScaleRules}
                columns={slidingScaleColumns}
                actions={slidingScaleActions}
                searchPlaceholder="Search sliding scale rules..."
                emptyMessage="No sliding scale rules found"
              />
            </CardContent>
          </Card>
        </TabsContent>

        <TabsContent value="subsidies" className="space-y-6">
          <Card>
            <CardHeader>
              <CardTitle className="flex items-center">
                <Users className="mr-2 h-5 w-5" />
                Subsidy Programs
              </CardTitle>
              <p className="text-sm text-muted-foreground mt-1">
                Manage government subsidy programs and public funding.
              </p>
            </CardHeader>
            <CardContent>
              <div className="text-center py-8">
                <Users className="h-12 w-12 text-muted-foreground mx-auto mb-4" />
                <h3 className="text-lg font-medium mb-2">Subsidy Program Management</h3>
                <p className="text-sm text-muted-foreground mb-4">
                  Configure CCAP and other government subsidy programs for eligible families.
                </p>
                <Button variant="outline">
                  <Plus className="mr-2 h-4 w-4" />
                  Add Subsidy Program
                </Button>
              </div>
            </CardContent>
          </Card>
        </TabsContent>

        <TabsContent value="payment-settings" className="space-y-6">
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-6 mb-6">
            {/* Financial Summary Cards (inspired by family billing) */}
            <Card>
              <CardContent className="p-6">
                <div className="flex items-center">
                  <div className="p-2 bg-blue-100 rounded-lg">
                    <DollarSign className="h-6 w-6 text-blue-600" />
                  </div>
                  <div className="ml-4">
                    <p className="text-sm font-medium text-gray-600">Monthly Revenue</p>
                    <p className="text-2xl font-bold text-gray-900">$45,600</p>
                  </div>
                </div>
              </CardContent>
            </Card>

            <Card>
              <CardContent className="p-6">
                <div className="flex items-center">
                  <div className="p-2 bg-green-100 rounded-lg">
                    <Users className="h-6 w-6 text-green-600" />
                  </div>
                  <div className="ml-4">
                    <p className="text-sm font-medium text-gray-600">Active Families</p>
                    <p className="text-2xl font-bold text-gray-900">127</p>
                  </div>
                </div>
              </CardContent>
            </Card>

            <Card>
              <CardContent className="p-6">
                <div className="flex items-center">
                  <div className="p-2 bg-orange-100 rounded-lg">
                    <TrendingUp className="h-6 w-6 text-orange-600" />
                  </div>
                  <div className="ml-4">
                    <p className="text-sm font-medium text-gray-600">Outstanding</p>
                    <p className="text-2xl font-bold text-gray-900">$8,240</p>
                  </div>
                </div>
              </CardContent>
            </Card>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            {/* Payment Processor Settings */}
            <Card>
              <CardHeader>
                <CardTitle className="flex items-center">
                  <CreditCard className="mr-2 h-5 w-5" />
                  Payment Processors
                </CardTitle>
                <p className="text-sm text-muted-foreground mt-1">
                  Configure payment processors and methods.
                </p>
              </CardHeader>
              <CardContent className="space-y-4">
                <div className="flex items-center justify-between p-4 border rounded-lg">
                  <div className="flex items-center space-x-3">
                    <div className="w-8 h-8 bg-blue-600 rounded flex items-center justify-center">
                      <CreditCard className="h-4 w-4 text-white" />
                    </div>
                    <div>
                      <p className="font-medium">Stripe</p>
                      <p className="text-sm text-muted-foreground">Credit cards, ACH</p>
                    </div>
                  </div>
                  <div className="flex items-center space-x-2">
                    <Badge variant="default">Active</Badge>
                    <Button variant="ghost" size="sm">
                      <Settings className="h-4 w-4" />
                    </Button>
                  </div>
                </div>

                <div className="flex items-center justify-between p-4 border rounded-lg">
                  <div className="flex items-center space-x-3">
                    <div className="w-8 h-8 bg-green-600 rounded flex items-center justify-center">
                      <DollarSign className="h-4 w-4 text-white" />
                    </div>
                    <div>
                      <p className="font-medium">Square</p>
                      <p className="text-sm text-muted-foreground">In-person payments</p>
                    </div>
                  </div>
                  <div className="flex items-center space-x-2">
                    <Badge variant="secondary">Inactive</Badge>
                    <Button variant="ghost" size="sm">
                      <Settings className="h-4 w-4" />
                    </Button>
                  </div>
                </div>

                <Button variant="outline" className="w-full">
                  <Plus className="mr-2 h-4 w-4" />
                  Add Payment Processor
                </Button>
              </CardContent>
            </Card>

            {/* Billing Policies */}
            <Card>
              <CardHeader>
                <CardTitle className="flex items-center">
                  <Settings className="mr-2 h-5 w-5" />
                  Billing Policies
                </CardTitle>
                <p className="text-sm text-muted-foreground mt-1">
                  Configure late fees, grace periods, and billing cycles.
                </p>
              </CardHeader>
              <CardContent className="space-y-4">
                <div className="space-y-3">
                  <div className="flex items-center justify-between p-3 border rounded-lg">
                    <div>
                      <p className="font-medium">Late Fee Policy</p>
                      <p className="text-sm text-muted-foreground">$25 after 10 days</p>
                    </div>
                    <Button variant="ghost" size="sm">
                      <Edit className="h-4 w-4" />
                    </Button>
                  </div>

                  <div className="flex items-center justify-between p-3 border rounded-lg">
                    <div>
                      <p className="font-medium">Grace Period</p>
                      <p className="text-sm text-muted-foreground">5 days</p>
                    </div>
                    <Button variant="ghost" size="sm">
                      <Edit className="h-4 w-4" />
                    </Button>
                  </div>

                  <div className="flex items-center justify-between p-3 border rounded-lg">
                    <div>
                      <p className="font-medium">Auto-billing</p>
                      <p className="text-sm text-muted-foreground">Enabled on 1st of month</p>
                    </div>
                    <Button variant="ghost" size="sm">
                      <Edit className="h-4 w-4" />
                    </Button>
                  </div>

                  <div className="flex items-center justify-between p-3 border rounded-lg">
                    <div>
                      <p className="font-medium">Invoice Reminders</p>
                      <p className="text-sm text-muted-foreground">3 days before due</p>
                    </div>
                    <Button variant="ghost" size="sm">
                      <Edit className="h-4 w-4" />
                    </Button>
                  </div>
                </div>
              </CardContent>
            </Card>
          </div>
        </TabsContent>
      </Tabs>
    </div>
  );
}
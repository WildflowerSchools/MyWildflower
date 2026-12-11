import { useState } from "react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Upload, Download, DollarSign, FileText } from "lucide-react";
import { DataTable } from "@/components/shared/DataTable";
import { EmptyState } from "@/components/shared/EmptyState";

export default function SubsidyDataTab() {
  const [activeSubTab, setActiveSubTab] = useState("rates");

  // Mock data for demonstration
  const subsidyRates = [
    {
      id: "1",
      programType: "CCAP",
      ageGroup: "Infant",
      dailyRate: "$45.00",
      weeklyRate: "$225.00",
      monthlyRate: "$975.00",
      effectiveDate: "Jan 1, 2025",
    },
    {
      id: "2", 
      programType: "CCAP",
      ageGroup: "Toddler",
      dailyRate: "$40.00",
      weeklyRate: "$200.00",
      monthlyRate: "$867.00",
      effectiveDate: "Jan 1, 2025",
    },
    {
      id: "3",
      programType: "CCAP",
      ageGroup: "Preschool",
      dailyRate: "$35.00",
      weeklyRate: "$175.00",
      monthlyRate: "$758.00",
      effectiveDate: "Jan 1, 2025",
    },
  ];

  const copaymentSchedules = [
    {
      id: "1",
      familySize: 2,
      incomeRange: "$0 - $25,000",
      copayment: "$10/month",
      maxFamilyCopay: "$10/month",
    },
    {
      id: "2",
      familySize: 3,
      incomeRange: "$25,001 - $40,000",
      copayment: "$50/month",
      maxFamilyCopay: "$75/month",
    },
    {
      id: "3",
      familySize: 4,
      incomeRange: "$40,001 - $60,000",
      copayment: "$125/month",
      maxFamilyCopay: "$200/month",
    },
  ];

  const rateColumns = [
    { key: "programType", header: "Program", sortable: true },
    { key: "ageGroup", header: "Age Group", sortable: true },
    { key: "dailyRate", header: "Daily Rate" },
    { key: "weeklyRate", header: "Weekly Rate" },
    { key: "monthlyRate", header: "Monthly Rate" },
    { key: "effectiveDate", header: "Effective Date", sortable: true },
  ];

  const copaymentColumns = [
    { key: "familySize", header: "Family Size", sortable: true },
    { key: "incomeRange", header: "Income Range" },
    { key: "copayment", header: "Copayment" },
    { key: "maxFamilyCopay", header: "Max Family Copay" },
  ];

  return (
    <div className="space-y-6">
      <Card>
        <CardHeader>
          <CardTitle>Subsidy Data Management</CardTitle>
          <p className="text-sm text-gray-600">
            Manage subsidy rates and copayment schedules for various assistance programs.
          </p>
        </CardHeader>
        <CardContent>
          <Tabs value={activeSubTab} onValueChange={setActiveSubTab}>
            <TabsList className="grid w-full grid-cols-2 mb-6">
              <TabsTrigger value="rates">Subsidy Rates</TabsTrigger>
              <TabsTrigger value="copayments">Family Copayment Schedules</TabsTrigger>
            </TabsList>

            <TabsContent value="rates" className="space-y-4">
              <div className="flex justify-between items-center mb-4">
                <h4 className="text-sm font-medium">Current Subsidy Rates</h4>
                <div className="flex gap-2">
                  <Button variant="outline" size="sm">
                    <Download className="h-4 w-4 mr-2" />
                    Export
                  </Button>
                  <Button variant="outline" size="sm">
                    <Upload className="h-4 w-4 mr-2" />
                    Import Rates
                  </Button>
                </div>
              </div>
              
              <DataTable
                data={subsidyRates}
                columns={rateColumns}
                searchPlaceholder="Search rates..."
                itemsPerPage={10}
              />
            </TabsContent>

            <TabsContent value="copayments" className="space-y-4">
              <div className="flex justify-between items-center mb-4">
                <h4 className="text-sm font-medium">Family Copayment Schedules</h4>
                <div className="flex gap-2">
                  <Button variant="outline" size="sm">
                    <Download className="h-4 w-4 mr-2" />
                    Export
                  </Button>
                  <Button variant="outline" size="sm">
                    <Upload className="h-4 w-4 mr-2" />
                    Upload PDF
                  </Button>
                </div>
              </div>

              {copaymentSchedules.length === 0 ? (
                <EmptyState
                  icon={FileText}
                  title="No copayment schedules"
                  description="Upload PDF documents to extract copayment schedules automatically."
                  action={{
                    label: "Upload PDF",
                    onClick: () => console.log("Upload PDF"),
                  }}
                />
              ) : (
                <DataTable
                  data={copaymentSchedules}
                  columns={copaymentColumns}
                  searchPlaceholder="Search schedules..."
                  itemsPerPage={10}
                />
              )}
            </TabsContent>
          </Tabs>
        </CardContent>
      </Card>
    </div>
  );
}
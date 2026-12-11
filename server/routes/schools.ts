import { Router } from "express";
import { storage } from "../storage";
import { insertSchoolSchema, insertSchoolYearSchema, insertCalendarClosureSchema } from "@shared/schema";
import { z } from "zod";

export function registerSchoolRoutes(app: any, isAuthenticated: any) {
  const router = Router();

  // Schools
  router.get('/api/schools', isAuthenticated, async (req: any, res) => {
    try {
      const isSystemAdmin = await storage.hasPermission(req.user.dbUserId, 'sysadmin');
      if (isSystemAdmin) {
        const schools = await storage.getSchools();
        return res.json(schools);
      }
      const schools = await storage.getSchoolsByUser(req.user.dbUserId);
      res.json(schools);
    } catch (error) {
      console.error("Error fetching schools:", error);
      res.status(500).json({ message: "Failed to fetch schools" });
    }
  });

  router.post('/api/schools', isAuthenticated, async (req: any, res) => {
    try {
      const isSystemAdmin = await storage.hasPermission(req.user.dbUserId, 'sysadmin');
      if (!isSystemAdmin) {
        return res.status(403).json({ message: "Only system administrators can create schools" });
      }
      const validatedData = insertSchoolSchema.parse(req.body);
      const school = await storage.createSchool(validatedData);
      res.status(201).json(school);
    } catch (error) {
      if (error instanceof z.ZodError) {
        return res.status(400).json({ message: "Invalid school data", errors: error.errors });
      }
      console.error("Error creating school:", error);
      res.status(500).json({ message: "Failed to create school" });
    }
  });

  router.get('/api/schools/:id', isAuthenticated, async (req: any, res) => {
    try {
      const { id } = req.params;
      const school = await storage.getSchoolById(id);
      if (!school) {
        return res.status(404).json({ message: "School not found" });
      }
      res.json(school);
    } catch (error) {
      console.error("Error fetching school:", error);
      res.status(500).json({ message: "Failed to fetch school" });
    }
  });

  router.get('/api/dashboard/stats/:schoolId', isAuthenticated, async (req: any, res) => {
    try {
      const { schoolId } = req.params;
      const stats = await storage.getDashboardStats(schoolId);
      res.json(stats);
    } catch (error) {
      console.error("Error fetching dashboard stats:", error);
      res.status(500).json({ message: "Failed to fetch dashboard stats" });
    }
  });

  // School Years
  router.get('/api/schools/:schoolId/school-years', isAuthenticated, async (req: any, res) => {
    try {
      const { schoolId } = req.params;
      const schoolYears = await storage.getSchoolYearsBySchool(schoolId);
      res.json(schoolYears);
    } catch (error) {
      console.error("Error fetching school years:", error);
      res.status(500).json({ message: "Failed to fetch school years" });
    }
  });

  router.post('/api/schools/:schoolId/school-years', isAuthenticated, async (req: any, res) => {
    try {
      const { schoolId } = req.params;
      const validatedData = insertSchoolYearSchema.parse({ ...req.body, schoolId });
      const schoolYear = await storage.createSchoolYear(validatedData);
      res.status(201).json(schoolYear);
    } catch (error) {
      if (error instanceof z.ZodError) {
        return res.status(400).json({ message: "Invalid school year data", errors: error.errors });
      }
      console.error("Error creating school year:", error);
      res.status(500).json({ message: "Failed to create school year" });
    }
  });

  router.get('/api/school-years/:yearId', isAuthenticated, async (req: any, res) => {
    try {
      const { yearId } = req.params;
      const schoolYear = await storage.getSchoolYearById(yearId);
      if (!schoolYear) {
        return res.status(404).json({ message: "School year not found" });
      }
      res.json(schoolYear);
    } catch (error) {
      console.error("Error fetching school year:", error);
      res.status(500).json({ message: "Failed to fetch school year" });
    }
  });

  router.patch('/api/school-years/:yearId', isAuthenticated, async (req: any, res) => {
    try {
      const { yearId } = req.params;
      const schoolYear = await storage.updateSchoolYear(yearId, req.body);
      res.json(schoolYear);
    } catch (error) {
      console.error("Error updating school year:", error);
      res.status(500).json({ message: "Failed to update school year" });
    }
  });

  router.delete('/api/school-years/:yearId', isAuthenticated, async (req: any, res) => {
    try {
      const { yearId } = req.params;
      await storage.deleteSchoolYear(yearId);
      res.status(204).send();
    } catch (error) {
      console.error("Error deleting school year:", error);
      res.status(500).json({ message: "Failed to delete school year" });
    }
  });

  router.patch('/api/school-years/:yearId/set-active', isAuthenticated, async (req: any, res) => {
    try {
      const { yearId } = req.params;
      const schoolYear = await storage.setActiveSchoolYear(yearId);
      res.json(schoolYear);
    } catch (error) {
      console.error("Error setting active school year:", error);
      res.status(500).json({ message: "Failed to set active school year" });
    }
  });

  router.post('/api/schools/:schoolId/import-school-year', isAuthenticated, async (req: any, res) => {
    try {
      const { schoolId } = req.params;
      const { networkYearId, importType, schoolStartDate, schoolEndDate } = req.body;
      
      if (!schoolStartDate || !schoolEndDate) {
        return res.status(400).json({ message: "School start date and end date are required" });
      }
      
      const networkYear = await storage.getSchoolYearById(networkYearId);
      if (!networkYear) {
        return res.status(404).json({ message: "Network school year not found" });
      }
      
      const startDate = new Date(schoolStartDate);
      const endDate = new Date(schoolEndDate);
      
      if (isNaN(startDate.getTime()) || isNaN(endDate.getTime())) {
        return res.status(400).json({ message: "Invalid date format provided" });
      }
      
      const schoolYear = await storage.createSchoolYear({
        schoolId,
        name: networkYear.name,
        startDate,
        endDate,
        isActive: false,
        networkDefault: false
      });
      
      if (importType === 'system_holidays') {
        if (typeof (storage as any).importSystemHolidaysForSchoolYear === 'function') {
          await (storage as any).importSystemHolidaysForSchoolYear(schoolYear.id);
        }
      } else if (importType === 'current_year_holidays') {
        const activeYear = await (storage as any).getActiveSchoolYear(schoolId);
        if (activeYear) {
          await (storage as any).copyHolidaysFromSchoolYear(activeYear.id, schoolYear.id);
        } else {
          const recentYear = await (storage as any).getMostRecentSchoolYear(schoolId);
          if (recentYear) {
            await (storage as any).copyHolidaysFromSchoolYear(recentYear.id, schoolYear.id);
          }
        }
      }
      
      res.status(201).json(schoolYear);
    } catch (error) {
      console.error("Error importing school year:", error);
      res.status(500).json({ message: "Failed to import school year" });
    }
  });

  // Calendar Closures
  router.get('/api/school-years/:schoolYearId/closures', isAuthenticated, async (req: any, res) => {
    try {
      const { schoolYearId } = req.params;
      const closures = await storage.getCalendarClosuresBySchoolYear(schoolYearId);
      res.json(closures);
    } catch (error) {
      console.error("Error fetching school year closures:", error);
      res.status(500).json({ message: "Failed to fetch school year closures" });
    }
  });

  router.post('/api/school-years/:schoolYearId/closures', isAuthenticated, async (req: any, res) => {
    try {
      const { schoolYearId } = req.params;
      let closureData = { ...req.body, schoolYearId };
      
      // If client sends single `date`, store it as startDate=endDate=date
      if (closureData.date && !closureData.startDate) {
        closureData.startDate = closureData.date;
        closureData.endDate = closureData.date;
      }
      
      const validatedData = insertCalendarClosureSchema.parse(closureData);
      const closure = await storage.createCalendarClosure(validatedData);
      res.status(201).json(closure);
    } catch (error) {
      if (error instanceof z.ZodError) {
        return res.status(400).json({ message: "Invalid closure data", errors: error.errors });
      }
      console.error("Error creating calendar closure:", error);
      res.status(500).json({ message: "Failed to create calendar closure" });
    }
  });

  router.patch('/api/calendar-closures/:closureId', isAuthenticated, async (req: any, res) => {
    try {
      const { closureId } = req.params;
      const closure = await storage.updateCalendarClosure(closureId, req.body);
      res.json(closure);
    } catch (error) {
      console.error("Error updating calendar closure:", error);
      res.status(500).json({ message: "Failed to update calendar closure" });
    }
  });

  router.delete('/api/calendar-closures/:closureId', isAuthenticated, async (req: any, res) => {
    try {
      const { closureId } = req.params;
      await storage.deleteCalendarClosure(closureId);
      res.status(204).send();
    } catch (error) {
      console.error("Error deleting calendar closure:", error);
      res.status(500).json({ message: "Failed to delete calendar closure" });
    }
  });

  // Academic Calendar (Aliases/Legacy)
  router.get('/api/school-years/:yearId/calendar', isAuthenticated, async (req: any, res) => {
    try {
      const { yearId } = req.params;
      if (typeof (storage as any).getAcademicCalendarBySchoolYear === 'function') {
        const calendar = await (storage as any).getAcademicCalendarBySchoolYear(yearId);
        return res.json(calendar);
      }
      // If not implemented, fallback to fetching closures
      const closures = await storage.getCalendarClosuresBySchoolYear(yearId);
      res.json({ closures });
    } catch (error) {
      console.error("Error fetching academic calendar:", error);
      res.status(500).json({ message: "Failed to fetch academic calendar" });
    }
  });

  router.patch('/api/academic-calendars/:calendarId', isAuthenticated, async (req: any, res) => {
    try {
      const { calendarId } = req.params;
      if (typeof (storage as any).updateAcademicCalendar === 'function') {
        const calendar = await (storage as any).updateAcademicCalendar(calendarId, req.body);
        return res.json(calendar);
      }
      res.status(501).json({ message: "Academic calendar update not implemented" });
    } catch (error) {
      console.error("Error updating academic calendar:", error);
      res.status(500).json({ message: "Failed to update academic calendar" });
    }
  });

  router.delete('/api/academic-calendars/:calendarId', isAuthenticated, async (req: any, res) => {
    try {
      const { calendarId } = req.params;
      if (typeof (storage as any).deleteAcademicCalendar === 'function') {
        await (storage as any).deleteAcademicCalendar(calendarId);
        return res.status(204).send();
      }
      res.status(501).json({ message: "Academic calendar deletion not implemented" });
    } catch (error) {
      console.error("Error deleting academic calendar:", error);
      res.status(500).json({ message: "Failed to delete academic calendar" });
    }
  });

  router.get('/api/academic-calendars/:calendarId/closures', isAuthenticated, async (req: any, res) => {
    try {
      const { calendarId } = req.params;
      if (typeof (storage as any).getCalendarClosuresByCalendar === 'function') {
        const closures = await (storage as any).getCalendarClosuresByCalendar(calendarId);
        return res.json(closures);
      }
      res.status(501).json({ message: "Calendar closures by calendar not implemented" });
    } catch (error) {
      console.error("Error fetching calendar closures:", error);
      res.status(500).json({ message: "Failed to fetch calendar closures" });
    }
  });

  // Operational Hours
  router.get('/api/schools/:schoolId/operational-hours', isAuthenticated, async (req: any, res) => {
    try {
      const { schoolId } = req.params;
      if (typeof (storage as any).getOperationalHours === 'function') {
        const hours = await (storage as any).getOperationalHours(schoolId);
        return res.json(hours);
      }
      res.json([]); // Fallback
    } catch (error) {
      console.error("Error fetching operational hours:", error);
      res.status(500).json({ message: "Failed to fetch operational hours" });
    }
  });

  app.use(router);
}

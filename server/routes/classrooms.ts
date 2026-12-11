import type { Express } from "express";
import { storage } from "../storage";

export function registerClassroomRoutes(app: Express, isAuthenticated: any) {
  // Classrooms
  app.get('/api/schools/:schoolId/classrooms', isAuthenticated, async (req: any, res) => {
    try {
      const { schoolId } = req.params;
      const classrooms = await storage.getClassroomsBySchool(schoolId);
      
      // Get enrollment counts for each classroom
      const classroomsWithCounts = await Promise.all(
        classrooms.map(async (classroom) => {
          const enrollments = await storage.getEnrollmentsByClassroom(classroom.id);
          return {
            ...classroom,
            currentEnrollment: enrollments.length,
            enrollmentPercentage: classroom.capacity ? Math.round((enrollments.length / classroom.capacity) * 100) : 0
          };
        })
      );
      
      res.json(classroomsWithCounts);
    } catch (error) {
      console.error("Error fetching classrooms:", error);
      res.status(500).json({ message: "Failed to fetch classrooms" });
    }
  });

  app.post('/api/schools/:schoolId/classrooms', isAuthenticated, async (req: any, res) => {
    try {
      const classroom = await storage.createClassroom(req.body);
      res.status(201).json(classroom);
    } catch (error) {
      console.error("Error creating classroom:", error);
      res.status(500).json({ message: "Failed to create classroom" });
    }
  });

  app.patch('/api/classrooms/:classroomId', isAuthenticated, async (req: any, res) => {
    try {
      const { classroomId } = req.params;
      const classroom = await storage.updateClassroom(classroomId, req.body);
      res.json(classroom);
    } catch (error) {
      console.error("Error updating classroom:", error);
      res.status(500).json({ message: "Failed to update classroom" });
    }
  });

  app.delete('/api/classrooms/:classroomId', isAuthenticated, async (req: any, res) => {
    try {
      const { classroomId } = req.params;
      await storage.deleteClassroom(classroomId);
      res.status(204).send();
    } catch (error) {
      console.error("Error deleting classroom:", error);
      res.status(500).json({ message: "Failed to delete classroom" });
    }
  });

  // Get individual classroom details
  app.get('/api/classrooms/:classroomId', isAuthenticated, async (req: any, res) => {
    try {
      const { classroomId } = req.params;
      const classroom = await storage.getClassroomById(classroomId);
      if (!classroom) {
        return res.status(404).json({ message: "Classroom not found" });
      }
      res.json(classroom);
    } catch (error) {
      console.error("Error fetching classroom:", error);
      res.status(500).json({ message: "Failed to fetch classroom" });
    }
  });

  // Get students in a classroom
  app.get('/api/classrooms/:classroomId/students', isAuthenticated, async (req: any, res) => {
    try {
      const { classroomId } = req.params;
      const students = await storage.getEnrollmentsByClassroom(classroomId);
      res.json(students);
    } catch (error) {
      console.error("Error fetching classroom students:", error);
      res.status(500).json({ message: "Failed to fetch classroom students" });
    }
  });

  // Classroom Schedules
  app.get('/api/schools/:schoolId/schedules', isAuthenticated, async (req: any, res) => {
    try {
      const { schoolId } = req.params;
      const schedules = await (storage as any).getClassroomSchedulesBySchoolWithClassrooms(schoolId);
      res.json(schedules);
    } catch (error) {
      console.error("Error fetching school schedules:", error);
      res.status(500).json({ message: "Failed to fetch school schedules" });
    }
  });

  app.get('/api/network/schedules', isAuthenticated, async (req: any, res) => {
    try {
      const schedules = await (storage as any).getNetworkDefaultSchedules();
      res.json(schedules);
    } catch (error) {
      console.error("Error fetching network default schedules:", error);
      res.status(500).json({ message: "Failed to fetch network default schedules" });
    }
  });

  app.post('/api/schools/:schoolId/schedules', isAuthenticated, async (req: any, res) => {
    try {
      const { schoolId } = req.params;
      const { classroomIds, ...scheduleData } = req.body;
      
      if (classroomIds && Array.isArray(classroomIds) && classroomIds.length > 0) {
        // Create a schedule for each selected classroom
        const createdSchedules = [];
        for (const classroomId of classroomIds) {
          const schedule = await storage.createClassroomSchedule({
            ...scheduleData,
            schoolId,
            classroomId,
            networkDefault: false
          });
          createdSchedules.push(schedule);
        }
        res.status(201).json(createdSchedules);
      } else {
        // Fallback for single schedule creation (legacy support)
        const schedule = await storage.createClassroomSchedule({
          ...scheduleData,
          schoolId,
          networkDefault: false
        });
        res.status(201).json(schedule);
      }
    } catch (error) {
      console.error("Error creating school schedule:", error);
      res.status(500).json({ message: "Failed to create school schedule" });
    }
  });

  app.post('/api/network/schedules', isAuthenticated, async (req: any, res) => {
    try {
      const schedule = await (storage as any).createNetworkDefaultSchedule(req.body);
      res.status(201).json(schedule);
    } catch (error) {
      console.error("Error creating network default schedule:", error);
      res.status(500).json({ message: "Failed to create network default schedule" });
    }
  });

  app.patch('/api/schedules/:scheduleId', isAuthenticated, async (req: any, res) => {
    try {
      const { scheduleId } = req.params;
      const schedule = await storage.updateClassroomSchedule(scheduleId, req.body);
      res.json(schedule);
    } catch (error) {
      console.error("Error updating schedule:", error);
      res.status(500).json({ message: "Failed to update schedule" });
    }
  });

  app.delete('/api/schedules/:scheduleId', isAuthenticated, async (req: any, res) => {
    try {
      const { scheduleId } = req.params;
      await storage.deleteClassroomSchedule(scheduleId);
      res.status(204).send();
    } catch (error) {
      console.error("Error deleting schedule:", error);
      res.status(500).json({ message: "Failed to delete schedule" });
    }
  });

  app.post('/api/schools/:schoolId/schedules/import-network-defaults', isAuthenticated, async (req: any, res) => {
    try {
      const { schoolId } = req.params;
      const result = await (storage as any).importNetworkSchedulesToSchool(schoolId);
      res.status(201).json(result);
    } catch (error) {
      console.error("Error importing network schedules:", error);
      res.status(500).json({ message: "Failed to import network schedules" });
    }
  });

  app.get('/api/classrooms/:classroomId/schedules', isAuthenticated, async (req: any, res) => {
    try {
      const { classroomId } = req.params;
      const schedules = await storage.getSchedulesByClassroom(classroomId);
      res.json(schedules);
    } catch (error) {
      console.error("Error fetching classroom schedules:", error);
      res.status(500).json({ message: "Failed to fetch classroom schedules" });
    }
  });

  app.get('/api/classrooms/:classroomId/schedules/active', isAuthenticated, async (req: any, res) => {
    try {
      const { classroomId } = req.params;
      const schedule = await storage.getActiveScheduleByClassroom(classroomId);
      res.json(schedule);
    } catch (error) {
      console.error("Error fetching active classroom schedule:", error);
      res.status(500).json({ message: "Failed to fetch active classroom schedule" });
    }
  });

  app.post('/api/classrooms/:classroomId/schedules', isAuthenticated, async (req: any, res) => {
    try {
      const { classroomId } = req.params;
      const scheduleData = { ...req.body, classroomId };
      const schedule = await storage.createClassroomSchedule(scheduleData);
      res.status(201).json(schedule);
    } catch (error) {
      console.error("Error creating classroom schedule:", error);
      res.status(500).json({ message: "Failed to create classroom schedule" });
    }
  });

  app.patch('/api/classroom-schedules/:scheduleId', isAuthenticated, async (req: any, res) => {
    try {
      const { scheduleId } = req.params;
      const schedule = await storage.updateClassroomSchedule(scheduleId, req.body);
      res.json(schedule);
    } catch (error) {
      console.error("Error updating classroom schedule:", error);
      res.status(500).json({ message: "Failed to update classroom schedule" });
    }
  });

  app.delete('/api/classroom-schedules/:scheduleId', isAuthenticated, async (req: any, res) => {
    try {
      const { scheduleId } = req.params;
      await storage.deleteClassroomSchedule(scheduleId);
      res.status(204).send();
    } catch (error) {
      console.error("Error deleting classroom schedule:", error);
      res.status(500).json({ message: "Failed to delete classroom schedule" });
    }
  });

  // Program Offerings (Aliases to classroom-schedules)
  app.get('/api/classrooms/:classroomId/program-offerings', isAuthenticated, async (req: any, res) => {
    try {
      const { classroomId } = req.params;
      const { schoolYearId } = req.query;
      
      let offerings;
      if (schoolYearId) {
        offerings = await storage.getProgramOfferingsBySchoolYear(classroomId, schoolYearId as string);
      } else {
        offerings = await storage.getProgramOfferingsByClassroom(classroomId);
      }
      
      res.json(offerings);
    } catch (error) {
      console.error("Error fetching program offerings:", error);
      res.status(500).json({ message: "Failed to fetch program offerings" });
    }
  });

  app.post('/api/classrooms/:classroomId/program-offerings', isAuthenticated, async (req: any, res) => {
    try {
      const { classroomId } = req.params;
      const offeringData = { ...req.body, classroomId };
      const offering = await storage.createProgramOffering(offeringData);
      res.status(201).json(offering);
    } catch (error) {
      console.error("Error creating program offering:", error);
      res.status(500).json({ message: "Failed to create program offering" });
    }
  });

  app.patch('/api/program-offerings/:offeringId', isAuthenticated, async (req: any, res) => {
    try {
      const { offeringId } = req.params;
      const offering = await storage.updateProgramOffering(offeringId, req.body);
      res.json(offering);
    } catch (error) {
      console.error("Error updating program offering:", error);
      res.status(500).json({ message: "Failed to update program offering" });
    }
  });

  app.delete('/api/program-offerings/:offeringId', isAuthenticated, async (req: any, res) => {
    try {
      const { offeringId } = req.params;
      await storage.deleteProgramOffering(offeringId);
      res.status(204).send();
    } catch (error) {
      console.error("Error deleting program offering:", error);
      res.status(500).json({ message: "Failed to delete program offering" });
    }
  });

  // Tuition Plans (joined on classroomScheduleId / classroomId)
  app.get('/api/program-offerings/:offeringId/tuition-plans', isAuthenticated, async (req: any, res) => {
    try {
      const { offeringId } = req.params;
      const plans = await storage.getTuitionPlansByProgramOffering(offeringId);
      res.json(plans);
    } catch (error) {
      console.error("Error fetching tuition plans:", error);
      res.status(500).json({ message: "Failed to fetch tuition plans" });
    }
  });

  app.get('/api/classrooms/:classroomId/tuition-plans', isAuthenticated, async (req: any, res) => {
    try {
      const { classroomId } = req.params;
      const plans = await storage.getTuitionPlansByClassroom(classroomId);
      res.json(plans);
    } catch (error) {
      console.error("Error fetching classroom tuition plans:", error);
      res.status(500).json({ message: "Failed to fetch classroom tuition plans" });
    }
  });

  // Classroom Years
  app.get('/api/schools/:schoolId/classroom-years', isAuthenticated, async (req: any, res) => {
    try {
      const { schoolId } = req.params;
      const classroomYears = await storage.getClassroomYearsBySchool(schoolId);
      res.json(classroomYears);
    } catch (error) {
      console.error("Error fetching classroom years:", error);
      res.status(500).json({ message: "Failed to fetch classroom years" });
    }
  });

  app.post('/api/schools/:schoolId/classroom-years', isAuthenticated, async (req: any, res) => {
    try {
      const classroomYear = await storage.createClassroomYear(req.body);
      res.status(201).json(classroomYear);
    } catch (error) {
      console.error("Error creating classroom year:", error);
      res.status(500).json({ message: "Failed to create classroom year" });
    }
  });

  app.get('/api/classroom-years/:yearId', isAuthenticated, async (req: any, res) => {
    try {
      const { yearId } = req.params;
      const classroomYear = await storage.getClassroomYearById(yearId);
      if (!classroomYear) {
        return res.status(404).json({ message: "Classroom year not found" });
      }
      res.json(classroomYear);
    } catch (error) {
      console.error("Error fetching classroom year:", error);
      res.status(500).json({ message: "Failed to fetch classroom year" });
    }
  });

  app.patch('/api/classroom-years/:yearId', isAuthenticated, async (req: any, res) => {
    try {
      const { yearId } = req.params;
      const classroomYear = await storage.updateClassroomYear(yearId, req.body);
      res.json(classroomYear);
    } catch (error) {
      console.error("Error updating classroom year:", error);
      res.status(500).json({ message: "Failed to update classroom year" });
    }
  });

  // Guide Assignments
  app.get('/api/classroom-years/:yearId/guide-assignments', isAuthenticated, async (req: any, res) => {
    try {
      const { yearId } = req.params;
      const assignments = await storage.getGuideAssignmentsByClassroomYear(yearId);
      res.json(assignments);
    } catch (error) {
      console.error("Error fetching guide assignments:", error);
      res.status(500).json({ message: "Failed to fetch guide assignments" });
    }
  });

  app.post('/api/classroom-years/:yearId/guide-assignments', isAuthenticated, async (req: any, res) => {
    try {
      const { yearId } = req.params;
      const assignment = await storage.createGuideAssignment({
        ...req.body,
        classroomYearId: yearId
      });
      res.status(201).json(assignment);
    } catch (error) {
      console.error("Error creating guide assignment:", error);
      res.status(500).json({ message: "Failed to create guide assignment" });
    }
  });
}

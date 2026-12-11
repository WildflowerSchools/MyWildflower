import type { Express } from "express";
import { storage } from "../storage";
import { randomBytes } from "crypto";
import { sendInvitationEmail } from "../emailService";

export function registerContentRoutes(app: Express, isAuthenticated: any) {
  // Helper function to get current role from session (ported from routes.ts)
  async function getCurrentRoleFromSession(req: any): Promise<any> {
    const currentRoleId = req.session.currentRoleId;
    const userId = req.user.dbUserId || req.user.claims.sub;
    let user = await storage.getUser(userId);
    
    if (!user && req.user.claims.email) {
      user = await storage.getUserByEmail(req.user.claims.email);
    }
    
    if (!user || !currentRoleId) {
      return null;
    }
    
    const userRoles = await storage.getUserRoles(user.id);
    const roleDefinitions = await storage.getRoleDefinitions();
    
    const currentRole = userRoles.find(role => role.id === currentRoleId);
    if (!currentRole || !currentRole.active) {
      return null;
    }
    
    const roleDefinition = roleDefinitions.find(rd => rd.id === currentRole.staffRoleId);
    return {
      ...currentRole,
      name: roleDefinition?.name,
      displayName: roleDefinition?.displayName,
      roleName: roleDefinition?.name
    };
  }

  // ======================== LESSONS AND OBSERVATIONS ========================

  // Get lessons for a classroom with optional filters
  app.get('/api/classrooms/:classroomId/lessons', isAuthenticated, async (req: any, res) => {
    try {
      const { classroomId } = req.params;
      const { curriculumArea, ageGroup, presentedToYearGroup, schoolYearId } = req.query;
      
      const lessons = await storage.getLessonsByClassroom(classroomId, {
        curriculumArea: curriculumArea as string,
        ageGroup: ageGroup as string,
        presentedToYearGroup: presentedToYearGroup as string,
        schoolYearId: schoolYearId as string
      });
      
      res.json(lessons);
    } catch (error) {
      console.error("Error fetching lessons:", error);
      res.status(500).json({ message: "Failed to fetch lessons" });
    }
  });

  // Get lesson observations for a classroom with optional filters
  app.get('/api/classrooms/:classroomId/observations', isAuthenticated, async (req: any, res) => {
    try {
      const { classroomId } = req.params;
      const { observationType, studentIds, startDate, endDate } = req.query;
      
      const filters: any = {};
      if (observationType) filters.observationType = Array.isArray(observationType) ? observationType : [observationType];
      if (studentIds) filters.studentIds = Array.isArray(studentIds) ? studentIds : [studentIds];
      if (startDate) filters.startDate = new Date(startDate as string);
      if (endDate) filters.endDate = new Date(endDate as string);
      
      const observations = await storage.getLessonObservationsByClassroom(classroomId, filters);
      res.json(observations);
    } catch (error) {
      console.error("Error fetching observations:", error);
      res.status(500).json({ message: "Failed to fetch observations" });
    }
  });

  // Create a single lesson observation
  app.post('/api/classrooms/:classroomId/observations', isAuthenticated, async (req: any, res) => {
    try {
      const { classroomId } = req.params;
      const observationData = req.body;

      // Get current user ID
      const userId = req.user.dbUserId || req.user.claims.sub;
      let user = await storage.getUser(userId);
      if (!user && req.user.claims.email) {
        user = await storage.getUserByEmail(req.user.claims.email);
      }

      const observation = await storage.createLessonObservation({
        ...observationData,
        classroomId,
        observedById: user?.id || userId,
        observationDate: new Date(observationData.observationDate || Date.now())
      });

      res.status(201).json(observation);
    } catch (error) {
      console.error("Error creating observation:", error);
      res.status(500).json({ message: "Failed to create observation" });
    }
  });

  // Create bulk lesson observations (for grid operations)
  app.post('/api/classrooms/:classroomId/observations/bulk', isAuthenticated, async (req: any, res) => {
    try {
      const { classroomId } = req.params;
      const { observations } = req.body;

      // Get current user ID
      const userId = req.user.dbUserId || req.user.claims.sub;
      let user = await storage.getUser(userId);
      if (!user && req.user.claims.email) {
        user = await storage.getUserByEmail(req.user.claims.email);
      }

      const preparedObservations = observations.map((obs: any) => ({
        ...obs,
        classroomId,
        observedById: user?.id || userId,
        observationDate: new Date(obs.observationDate || Date.now())
      }));

      const newObservations = await storage.createBulkLessonObservations(preparedObservations);
      res.status(201).json(newObservations);
    } catch (error) {
      console.error("Error creating bulk observations:", error);
      res.status(500).json({ message: "Failed to create bulk observations" });
    }
  });

  // Get student year groups for filtering
  app.get('/api/classrooms/:classroomId/student-year-groups', isAuthenticated, async (req: any, res) => {
    try {
      const { classroomId } = req.params;
      const { schoolYearId } = req.query;
      
      const yearGroups = await storage.getStudentYearGroupsByClassroom(classroomId, schoolYearId as string);
      res.json(yearGroups);
    } catch (error) {
      console.error("Error fetching student year groups:", error);
      res.status(500).json({ message: "Failed to fetch student year groups" });
    }
  });

  // ======================== NOTES AND PHOTOS ========================

  // Create a note for a student
  app.post('/api/classrooms/:classroomId/notes', isAuthenticated, async (req: any, res) => {
    try {
      const { classroomId } = req.params;
      const { studentId, content, date, type } = req.body;

      // Get current user ID
      const userId = req.user.dbUserId || req.user.claims.sub;
      let user = await storage.getUser(userId);
      if (!user && req.user.claims.email) {
        user = await storage.getUserByEmail(req.user.claims.email);
      }

      // For now, we'll just return success since we don't have a notes table yet
      const note = {
        id: `note-${Date.now()}`,
        studentId,
        classroomId,
        content,
        date,
        type,
        createdBy: user?.id || userId,
        createdAt: new Date()
      };

      res.status(201).json(note);
    } catch (error) {
      console.error("Error creating note:", error);
      res.status(500).json({ message: "Failed to create note" });
    }
  });

  // Upload a photo for a student
  app.post('/api/classrooms/:classroomId/photos', isAuthenticated, async (req: any, res) => {
    try {
      const { classroomId } = req.params;
      
      // Get current user ID
      const userId = req.user.dbUserId || req.user.claims.sub;
      let user = await storage.getUser(userId);
      if (!user && req.user.claims.email) {
        user = await storage.getUserByEmail(req.user.claims.email);
      }

      // For now, we'll just return success since we don't have photo storage set up
      const photo = {
        id: `photo-${Date.now()}`,
        studentId: req.body.studentId || 'unknown',
        classroomId,
        filename: 'photo.jpg',
        date: req.body.date || new Date().toISOString().split('T')[0],
        type: req.body.type || 'classroom',
        uploadedBy: user?.id || userId,
        uploadedAt: new Date()
      };

      res.status(201).json(photo);
    } catch (error) {
      console.error("Error uploading photo:", error);
      res.status(500).json({ message: "Failed to upload photo" });
    }
  });

  // ======================== TASKS ========================

  // Get all tasks (system admin only)
  app.get('/api/tasks', isAuthenticated, async (req: any, res) => {
    try {
      const isSystemAdmin = await storage.hasPermission(req.user.dbUserId, 'sysadmin');
      if (!isSystemAdmin) {
        return res.status(403).json({ message: "Access denied" });
      }
      const tasks = await storage.getAllTasks();
      res.json(tasks);
    } catch (error) {
      console.error("Error fetching tasks:", error);
      res.status(500).json({ message: "Failed to fetch tasks" });
    }
  });

  // Get my tasks
  app.get('/api/tasks/my', isAuthenticated, async (req: any, res) => {
    try {
      const tasks = await storage.getTasksByUser(req.user.dbUserId);
      res.json(tasks);
    } catch (error) {
      console.error("Error fetching user tasks:", error);
      res.status(500).json({ message: "Failed to fetch tasks" });
    }
  });

  // Get tasks for a school
  app.get('/api/schools/:schoolId/tasks', isAuthenticated, async (req: any, res) => {
    try {
      const { schoolId } = req.params;
      const tasks = await storage.getTasksBySchool(schoolId);
      res.json(tasks);
    } catch (error) {
      console.error("Error fetching school tasks:", error);
      res.status(500).json({ message: "Failed to fetch tasks" });
    }
  });

  // Create task
  app.post('/api/tasks', isAuthenticated, async (req: any, res) => {
    try {
      const task = await storage.createTask({
        ...req.body,
        createdBy: req.user.dbUserId,
      });
      res.status(201).json(task);
    } catch (error) {
      console.error("Error creating task:", error);
      res.status(500).json({ message: "Failed to create task" });
    }
  });

  // Update task
  app.patch('/api/tasks/:id', isAuthenticated, async (req: any, res) => {
    try {
      const { id } = req.params;
      const task = await storage.updateTask(id, req.body);
      res.json(task);
    } catch (error) {
      console.error("Error updating task:", error);
      res.status(500).json({ message: "Failed to update task" });
    }
  });

  // ======================== USER INVITATIONS ========================

  // Get all user invitations (system admin only)
  app.get('/api/user-invitations', isAuthenticated, async (req: any, res) => {
    try {
      // Check if user is system admin
      const currentRole = await getCurrentRoleFromSession(req);
      if (!currentRole || currentRole.name !== 'sysadmin') {
        const isSystemAdmin = await storage.hasPermission(req.user.dbUserId, 'sysadmin');
        if (!isSystemAdmin) {
          return res.status(403).json({ message: "Access denied. System administrator role required." });
        }
      }

      const invitations = await storage.getUserInvitations();
      res.json(invitations);
    } catch (error) {
      console.error("Error fetching user invitations:", error);
      res.status(500).json({ message: "Failed to fetch user invitations" });
    }
  });

  // Create user invitation
  app.post('/api/user-invitations', isAuthenticated, async (req: any, res) => {
    try {
      // Check if user is system admin
      const currentRole = await getCurrentRoleFromSession(req);
      if (!currentRole || currentRole.name !== 'sysadmin') {
        const isSystemAdmin = await storage.hasPermission(req.user.dbUserId, 'sysadmin');
        if (!isSystemAdmin) {
          return res.status(403).json({ message: "Access denied. System administrator role required." });
        }
      }

      const { email, firstName, lastName } = req.body;

      // Generate unique token
      const token = randomBytes(32).toString('hex');
      
      // Set expiration to 7 days from now
      const expiresAt = new Date();
      expiresAt.setDate(expiresAt.getDate() + 7);

      const invitation = await storage.createUserInvitation({
        email,
        firstName: firstName || null,
        lastName: lastName || null,
        token,
        invitedBy: (req as any).user?.dbUserId || null,
        expiresAt,
        status: 'pending'
      });

      // Send invitation email
      const baseUrl = process.env.REPLIT_DOMAINS ? `https://${process.env.REPLIT_DOMAINS.split(',')[0]}` : 'https://wildfloweros.replit.app';
      const emailSent = await sendInvitationEmail(
        email,
        firstName || null,
        lastName || null,
        token,
        baseUrl
      );

      res.status(201).json({ 
        ...invitation,
        invitationUrl: `${baseUrl}/fullapp/accept-invitation?token=${token}`,
        emailSent
      });
    } catch (error) {
      console.error("Error creating user invitation:", error);
      res.status(500).json({ message: "Failed to create user invitation" });
    }
  });

  // Cancel user invitation
  app.patch('/api/user-invitations/:invitationId/cancel', isAuthenticated, async (req: any, res) => {
    try {
      const { invitationId } = req.params;
      
      const updatedInvitation = await storage.updateUserInvitation(invitationId, {
        status: 'cancelled'
      });

      res.json(updatedInvitation);
    } catch (error) {
      console.error("Error cancelling user invitation:", error);
      res.status(500).json({ message: "Failed to cancel user invitation" });
    }
  });

  // Resend user invitation
  app.post('/api/user-invitations/:invitationId/resend', isAuthenticated, async (req: any, res) => {
    try {
      const { invitationId } = req.params;
      
      // Generate new token and extend expiration
      const token = randomBytes(32).toString('hex');
      const expiresAt = new Date();
      expiresAt.setDate(expiresAt.getDate() + 7);

      const updatedInvitation = await storage.updateUserInvitation(invitationId, {
        token,
        expiresAt,
        status: 'pending'
      });

      if (!updatedInvitation) {
        return res.status(404).json({ message: "Invitation not found" });
      }

      // Send invitation email
      const baseUrl = process.env.REPLIT_DOMAINS ? `https://${process.env.REPLIT_DOMAINS.split(',')[0]}` : 'https://wildfloweros.replit.app';
      const emailSent = await sendInvitationEmail(
        updatedInvitation.email,
        updatedInvitation.firstName,
        updatedInvitation.lastName,
        token,
        baseUrl
      );

      res.json({ 
        ...updatedInvitation,
        invitationUrl: `${baseUrl}/fullapp/accept-invitation?token=${token}`,
        emailSent
      });
    } catch (error) {
      console.error("Error resending user invitation:", error);
      res.status(500).json({ message: "Failed to resend user invitation" });
    }
  });

  // Accept user invitation
  app.post('/api/user-invitations/accept', async (req, res) => {
    try {
      const { token } = req.body;

      if (!token) {
        return res.status(400).json({ message: "Token is required" });
      }

      // Find invitation by token
      const invitation = await storage.getUserInvitationByToken(token);
      
      if (!invitation) {
        return res.status(404).json({ message: "Invalid invitation token" });
      }

      // Check if invitation is still valid
      if (invitation.status !== 'pending') {
        return res.status(400).json({ message: "This invitation has already been used or cancelled" });
      }

      if (new Date() > new Date(invitation.expiresAt)) {
        return res.status(400).json({ message: "This invitation has expired" });
      }

      // Check if user already exists
      const existingUser = await storage.getUserByEmail(invitation.email);
      
      if (existingUser) {
        // User exists, just mark invitation as accepted
        await storage.updateUserInvitation(invitation.id, {
          status: 'accepted',
          acceptedAt: new Date()
        });

        // Assign partner role if not already assigned
        const partnerRole = await storage.getRoleByName('partner');
        if (partnerRole) {
          const existingRoles = await storage.getUserRoles(existingUser.id);
          const hasPartnerRole = existingRoles.some(role => role.staffRoleId === partnerRole.id);
          
          if (!hasPartnerRole) {
            await storage.assignUserRole({
              userId: existingUser.id,
              staffRoleId: partnerRole.id,
              schoolId: null,
              active: true,
              startDate: new Date()
            } as any);
          }
        }

        res.json({ 
          message: "Invitation accepted successfully",
          user: existingUser 
        });
      } else {
        // Create new user account
        const newUser = await storage.createUser({
          email: invitation.email,
          firstName: invitation.firstName || 'New',
          lastName: invitation.lastName || 'User',
        } as any);

        // Assign partner role
        const partnerRole = await storage.getRoleByName('partner');
        if (partnerRole) {
          await storage.assignUserRole({
            userId: newUser.id,
            staffRoleId: partnerRole.id,
            schoolId: null,
            active: true,
            startDate: new Date()
          } as any);
        }

        // Mark invitation as accepted
        await storage.updateUserInvitation(invitation.id, {
          status: 'accepted',
          acceptedAt: new Date()
        });

        res.json({ 
          message: "Account created and invitation accepted successfully",
          user: newUser 
        });
      }
    } catch (error) {
      console.error("Error accepting user invitation:", error);
      res.status(500).json({ message: "Failed to accept invitation" });
    }
  });
}

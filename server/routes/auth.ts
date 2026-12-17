import { Router } from "express";
import { storage } from "../storage";
import { z } from "zod";

export function registerAuthRoutes(app: Router, isAuthenticated: any) {
  // GET /api/auth/user
  app.get('/api/auth/user', isAuthenticated, async (req: any, res) => {
    try {
      const userId = req.user.dbUserId;
      const user = await storage.getUser(userId);
      
      if (!user) {
        return res.status(404).json({ message: "User not found" });
      }
      
      const roles = await storage.getUserRoles(user.id);
      const schools = await storage.getSchoolsByUser(user.id);
      
      // Get role definitions for enrichment
      const roleDefinitions = await storage.getRoleDefinitions();
      
      const enrichedRoles = roles.map(role => {
        const rd = roleDefinitions.find(d => d.id === role.staffRoleId);
        return {
          id: role.id,
          staffRoleId: role.staffRoleId,
          roleName: rd?.name,
          roleDisplayName: rd?.displayName,
          schoolId: role.schoolId,
          active: role.active
        };
      });

      // Get current role from session or default to first active
      let currentRole = null;
      const currentRoleId = req.session.currentRoleId;
      
      if (req.session.emulationMode && currentRoleId === 'emulated-role') {
        const em = req.session.emulationMode;
        currentRole = {
          roleName: em.emulatedRoleDefinition.name,
          schoolId: em.schoolId || null,
          isEmulated: true
        };
      } else {
        const activeRoles = enrichedRoles.filter(r => r.active);
        let selectedRole = activeRoles.find(r => r.id === currentRoleId) || activeRoles[0];
        
        if (selectedRole) {
          currentRole = {
            roleName: selectedRole.roleName,
            schoolId: selectedRole.schoolId,
            isEmulated: false
          };
        }
      }
      
      res.json({
        id: user.id,
        email: user.email,
        firstName: (user as any).firstName,
        lastName: (user as any).lastName,
        roles: enrichedRoles,
        currentRole,
        schools // Included for backward compatibility/emulation support
      });
    } catch (error) {
      console.error("Error fetching user:", error);
      res.status(500).json({ message: "Failed to fetch user" });
    }
  });

  // GET /api/user/roles
  app.get('/api/user/roles', isAuthenticated, async (req: any, res) => {
    try {
      const userId = req.user.dbUserId;
      const userRoles = await storage.getUserRoles(userId);
      const roleDefinitions = await storage.getRoleDefinitions();
      
      const rolesWithDefinitions = userRoles.map((userRole) => {
        const roleDefinition = roleDefinitions.find(rd => rd.id === userRole.staffRoleId);
        return {
          ...userRole,
          roleName: roleDefinition?.name,
          roleDisplayName: roleDefinition?.displayName,
          roleCategory: roleDefinition?.name?.split('_')[0],
          roleDescription: roleDefinition?.description
        };
      });
      
      res.json(rolesWithDefinitions);
    } catch (error) {
      console.error("Error fetching user roles:", error);
      res.status(500).json({ message: "Failed to fetch user roles" });
    }
  });

  // GET /api/user/current-role
  app.get('/api/user/current-role', isAuthenticated, async (req: any, res) => {
    try {
      const currentRoleId = req.session.currentRoleId;
      const userId = req.user.dbUserId;
      
      if (req.session.emulationMode && currentRoleId === 'emulated-role') {
        const em = req.session.emulationMode;
        return res.json({
          id: 'emulated-role',
          userId,
          staffRoleId: em.emulatedRoleDefinition.id,
          schoolId: em.schoolId || null,
          active: true,
          roleName: em.emulatedRoleDefinition.name,
          roleDisplayName: em.emulatedRoleDefinition.displayName,
          roleCategory: em.emulatedRoleDefinition.name?.split('_')[0],
          roleDescription: em.emulatedRoleDefinition.description,
          isEmulated: true
        });
      }
      
      const userRoles = await storage.getUserRoles(userId);
      const roleDefinitions = await storage.getRoleDefinitions();
      
      let currentRole = userRoles.find(role => role.id === currentRoleId);
      
      if (!currentRole || !currentRole.active) {
        const firstActive = userRoles.find(role => role.active);
        if (firstActive) {
          req.session.currentRoleId = firstActive.id;
          currentRole = firstActive;
        } else {
          req.session.currentRoleId = null;
          return res.json(null);
        }
      }

      const rd = roleDefinitions.find(rd => rd.id === currentRole!.staffRoleId);
      const enrichedRole = {
        ...currentRole,
        roleName: rd?.name,
        roleDisplayName: rd?.displayName,
        roleCategory: rd?.name?.split('_')[0],
        roleDescription: rd?.description
      };

      if (rd?.name?.startsWith('educator') && !enrichedRole.schoolId && req.session.emulatedSchoolId) {
        enrichedRole.schoolId = req.session.emulatedSchoolId;
      }

      res.json(enrichedRole);
    } catch (error) {
      console.error("Error fetching current role:", error);
      res.status(500).json({ message: "Failed to fetch current role" });
    }
  });

  // POST /api/user/switch-role
  app.post('/api/user/switch-role', isAuthenticated, async (req: any, res) => {
    try {
      const { roleId } = req.body;
      const userId = req.user.dbUserId;
      const userRoles = await storage.getUserRoles(userId);
      const targetRole = userRoles.find(role => role.id === roleId && role.active);

      if (!targetRole) {
        return res.status(400).json({ message: "Invalid role or role not active" });
      }

      const roleDefinitions = await storage.getRoleDefinitions();
      const rd = roleDefinitions.find(rd => rd.id === targetRole.staffRoleId);
      
      req.session.currentRoleId = roleId;
      req.session.save((err: any) => {
        if (err) return res.status(500).json({ message: "Failed to save session" });
        res.json({ 
          success: true, 
          currentRole: {
            ...targetRole,
            roleName: rd?.name,
            roleDisplayName: rd?.displayName
          } 
        });
      });
    } catch (error) {
      console.error("Error switching role:", error);
      res.status(500).json({ message: "Failed to switch role" });
    }
  });

  // POST /api/admin/emulate-role
  app.post('/api/admin/emulate-role', isAuthenticated, async (req: any, res) => {
    try {
      const { roleType, schoolId } = req.body;
      const userId = req.user.dbUserId;
      
      const isSystemAdmin = await storage.hasPermission(userId, 'sysadmin');
      if (!isSystemAdmin) {
        return res.status(403).json({ message: "Only system administrators can emulate roles" });
      }

      const roleDefinitions = await storage.getRoleDefinitions();
      const emulatedRoleDefinition = roleDefinitions.find(rd => rd.name.startsWith(roleType));
      
      if (!emulatedRoleDefinition) {
        return res.status(400).json({ message: "Invalid role type for emulation" });
      }
      
      req.session.emulationMode = {
        roleType,
        schoolId,
        originalRoleId: req.session.currentRoleId,
        emulatedRoleDefinition
      };
      
      req.session.currentRoleId = 'emulated-role';
      req.session.emulatedSchoolId = schoolId;
      
      req.session.save((err: any) => {
        if (err) return res.status(500).json({ message: "Failed to save session" });
        res.json({ 
          success: true,
          currentRole: {
            id: 'emulated-role',
            userId,
            staffRoleId: emulatedRoleDefinition.id,
            schoolId: schoolId || null,
            active: true,
            roleName: emulatedRoleDefinition.name,
            roleDisplayName: emulatedRoleDefinition.displayName,
            isEmulated: true
          }
        });
      });
    } catch (error) {
      console.error("Error setting role emulation:", error);
      res.status(500).json({ message: "Failed to set role emulation" });
    }
  });

  // POST /api/admin/clear-emulation
  app.post('/api/admin/clear-emulation', isAuthenticated, async (req: any, res) => {
    try {
      const userId = req.user.dbUserId;
      const isSystemAdmin = await storage.hasPermission(userId, 'sysadmin');
      if (!isSystemAdmin) {
        return res.status(403).json({ message: "Only system administrators can clear emulation" });
      }

      if (req.session.emulationMode?.originalRoleId) {
        req.session.currentRoleId = req.session.emulationMode.originalRoleId;
      } else {
        const userRoles = await storage.getUserRoles(userId);
        const firstActive = userRoles.find(r => r.active);
        if (firstActive) req.session.currentRoleId = firstActive.id;
      }
      
      req.session.emulationMode = null;
      req.session.emulatedSchoolId = null;
      
      req.session.save((err: any) => {
        if (err) return res.status(500).json({ message: "Failed to save session" });
        res.json({ success: true, message: "Role emulation cleared" });
      });
    } catch (error) {
      console.error("Error clearing role emulation:", error);
      res.status(500).json({ message: "Failed to clear role emulation" });
    }
  });

  // GET /api/educator-admins
  app.get('/api/educator-admins', isAuthenticated, async (req: any, res) => {
    try {
      const educators = await storage.getEducatorAdminsForEmulation();
      res.json(educators);
    } catch (error) {
      console.error("Error fetching educator admins:", error);
      res.status(500).json({ message: "Failed to fetch educator admins" });
    }
  });

  // POST /api/user/set-school-context
  app.post('/api/user/set-school-context', isAuthenticated, async (req: any, res) => {
    try {
      const { schoolId } = req.body;
      req.session.emulatedSchoolId = schoolId;
      req.session.save((err: any) => {
        if (err) return res.status(500).json({ message: "Failed to save session" });
        res.json({ success: true, schoolId });
      });
    } catch (error) {
      console.error("Error setting school context:", error);
      res.status(500).json({ message: "Failed to set school context" });
    }
  });

  // GET /api/user/roles/history
  app.get('/api/user/roles/history', isAuthenticated, async (req: any, res) => {
    try {
      const userId = req.user.dbUserId;
      const allRoles = await storage.getAllUserRoles(userId);
      const roleDefinitions = await storage.getRoleDefinitions();
      
      const enrichedRoles = allRoles.map(role => {
        const rd = roleDefinitions.find(rd => rd.id === role.staffRoleId);
        return {
          ...role,
          roleName: rd?.name,
          roleDisplayName: rd?.displayName,
          roleCategory: rd?.name?.split('_')[0],
          roleDescription: rd?.description
        };
      });
      
      res.json(enrichedRoles);
    } catch (error) {
      console.error("Error fetching user role history:", error);
      res.status(500).json({ message: "Failed to fetch role history" });
    }
  });

  // POST /api/user/roles/:id/end
  app.post('/api/user/roles/:id/end', isAuthenticated, async (req: any, res) => {
    try {
      const { id } = req.params;
      const { endDate } = req.body;
      const userId = req.user.dbUserId;
      
      const userRoles = await storage.getAllUserRoles(userId);
      if (!userRoles.some(role => role.id === id)) {
        return res.status(404).json({ message: "Role not found" });
      }
      
      const endedRole = await storage.endUserRole(id, endDate ? new Date(endDate) : undefined);
      if (req.session.currentRoleId === id) {
        req.session.currentRoleId = null;
      }
      
      res.json({ success: true, role: endedRole });
    } catch (error) {
      console.error("Error ending user role:", error);
      res.status(500).json({ message: "Failed to end role" });
    }
  });

  // PATCH /api/user/profile
  app.patch('/api/user/profile', isAuthenticated, async (req: any, res) => {
    try {
      const userId = req.user.dbUserId;
      const updatedUser = await storage.updateUser(userId, req.body);
      res.json(updatedUser);
    } catch (error) {
      console.error("Error updating user profile:", error);
      res.status(500).json({ message: "Failed to update user profile" });
    }
  });

  // PATCH /api/user/preferences
  app.patch('/api/user/preferences', isAuthenticated, async (req: any, res) => {
    try {
      const userId = req.user.dbUserId;
      const updatedUser = await storage.updateUser(userId, {
        preferences: req.body
      } as any);
      res.json(updatedUser);
    } catch (error) {
      console.error("Error updating user preferences:", error);
      res.status(500).json({ message: "Failed to update user preferences" });
    }
  });

  // PATCH /api/user/demographics
  app.patch('/api/user/demographics', isAuthenticated, async (req: any, res) => {
    try {
      const userId = req.user.dbUserId;
      const { genderId, raceEthnicityIds, primaryLanguageIds, ...rest } = req.body;
      
      // Map old IDs to new enum fields if present
      const updateData: any = { ...rest };
      if (genderId) updateData.gender = genderId;
      if (raceEthnicityIds) updateData.raceEthnicities = raceEthnicityIds;
      if (primaryLanguageIds) updateData.primaryLanguages = primaryLanguageIds;
      
      const updatedUser = await storage.updateUser(userId, updateData);
      res.json(updatedUser);
    } catch (error) {
      console.error("Error updating demographics:", error);
      res.status(500).json({ message: "Failed to update demographics" });
    }
  });

  // GET /api/user/permissions
  app.get('/api/user/permissions', isAuthenticated, async (req: any, res) => {
    try {
      const userId = req.user.dbUserId;
      const perms = await storage.getEffectivePermissions(userId);
      res.json(perms);
    } catch (error) {
      console.error("Error fetching permissions:", error);
      res.status(500).json({ message: "Failed to fetch permissions" });
    }
  });

  // Email address management
  app.get('/api/user/emails', isAuthenticated, async (req: any, res) => {
    try {
      const emails = await storage.getEmailAddressesByUser(req.user.dbUserId);
      res.json(emails);
    } catch (error) {
      res.status(500).json({ message: "Failed to fetch user emails" });
    }
  });

  app.post('/api/user/emails', isAuthenticated, async (req: any, res) => {
    try {
      const email = await storage.addEmailAddress({ ...req.body, userId: req.user.dbUserId });
      res.status(201).json(email);
    } catch (error) {
      res.status(500).json({ message: "Failed to add email address" });
    }
  });

  app.put('/api/user/emails/:emailId', isAuthenticated, async (req: any, res) => {
    try {
      const email = await storage.updateEmailAddress(req.params.emailId, req.body);
      res.json(email);
    } catch (error) {
      res.status(500).json({ message: "Failed to update email address" });
    }
  });

  app.delete('/api/user/emails/:emailId', isAuthenticated, async (req: any, res) => {
    try {
      await storage.deleteEmailAddress(req.params.emailId);
      res.status(204).send();
    } catch (error) {
      res.status(500).json({ message: "Failed to delete email address" });
    }
  });

  app.patch('/api/user/emails/:emailId', isAuthenticated, async (req: any, res) => {
    try {
      const email = await storage.updateEmailAddress(req.params.emailId, req.body);
      res.json(email);
    } catch (error) {
      res.status(500).json({ message: "Failed to patch email address" });
    }
  });

  // Network users
  app.get('/api/users/network', isAuthenticated, async (req: any, res) => {
    try {
      const isSystemAdmin = await storage.hasPermission(req.user.dbUserId, 'sysadmin');
      if (!isSystemAdmin) return res.status(403).json({ message: "Forbidden" });
      const users = await storage.getNetworkUsers();
      res.json(users);
    } catch (error) {
      res.status(500).json({ message: "Failed to fetch network users" });
    }
  });

  // Delete user
  app.delete('/api/users/:userId', isAuthenticated, async (req: any, res) => {
    try {
      const isSystemAdmin = await storage.hasPermission(req.user.dbUserId, 'sysadmin');
      if (!isSystemAdmin) return res.status(403).json({ message: "Forbidden" });
      
      const targetUserId = req.params.userId;
      if (targetUserId === req.user.dbUserId) {
        return res.status(400).json({ message: "Cannot delete your own account" });
      }
      
      await storage.deleteUser(targetUserId);
      res.json({ message: "User deleted successfully" });
    } catch (error) {
      res.status(500).json({ message: "Failed to delete user" });
    }
  });
}

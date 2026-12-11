import type { Express } from "express";
import { storage } from "../storage";
import { insertChannelSchema, insertMessageSchema } from "@shared/schema";
import { z } from "zod";

export function registerMessagingRoutes(app: Express, isAuthenticated: any) {
  // GET /api/channels/my
  app.get('/api/channels/my', isAuthenticated, async (req: any, res) => {
    try {
      const userId = req.user.dbUserId || req.user.claims.sub;
      let user = await storage.getUser(userId);
      
      if (!user && req.user.claims.email) {
        user = await storage.getUserByEmail(req.user.claims.email);
      }
      
      if (!user) {
        return res.status(404).json({ message: "User not found" });
      }
      
      const channels = await storage.getChannelsByUser(user.id);
      res.json(channels);
    } catch (error) {
      console.error('Error fetching user channels:', error);
      res.status(500).json({ message: 'Failed to fetch user channels' });
    }
  });

  // POST /api/channels
  app.post('/api/channels', isAuthenticated, async (req: any, res) => {
    try {
      const userId = req.user.dbUserId || req.user.claims.sub;
      let user = await storage.getUser(userId);
      
      if (!user && req.user.claims.email) {
        user = await storage.getUserByEmail(req.user.claims.email);
      }
      
      if (!user) {
        return res.status(404).json({ message: "User not found" });
      }

      const channelData = {
        ...req.body,
        createdById: user.id,
      };
      
      const parsed = insertChannelSchema.parse(channelData);
      const channel = await storage.createChannel(parsed);
      res.status(201).json(channel);
    } catch (error) {
      if (error instanceof z.ZodError) {
        return res.status(400).json({ message: 'Invalid channel data', errors: error.errors });
      }
      console.error('Error creating channel:', error);
      res.status(500).json({ message: 'Failed to create channel' });
    }
  });

  // GET /api/channels/:channelId/messages
  app.get('/api/channels/:channelId/messages', isAuthenticated, async (req: any, res) => {
    try {
      const { channelId } = req.params;
      const limit = parseInt(req.query.limit as string) || 50;
      const messages = await storage.getMessagesByChannel(channelId, limit);
      res.json(messages);
    } catch (error) {
      console.error('Error fetching channel messages:', error);
      res.status(500).json({ message: 'Failed to fetch channel messages' });
    }
  });

  // POST /api/messages
  app.post('/api/messages', isAuthenticated, async (req: any, res) => {
    try {
      const userId = req.user.dbUserId || req.user.claims.sub;
      let user = await storage.getUser(userId);
      
      if (!user && req.user.claims.email) {
        user = await storage.getUserByEmail(req.user.claims.email);
      }
      
      if (!user) {
        return res.status(404).json({ message: "User not found" });
      }

      const messageData = {
        ...req.body,
        senderId: user.id,
        sentAt: new Date(),
      };
      
      const parsed = insertMessageSchema.parse(messageData);
      const message = await storage.createMessage(parsed);
      res.status(201).json(message);
    } catch (error) {
      if (error instanceof z.ZodError) {
        return res.status(400).json({ message: 'Invalid message data', errors: error.errors });
      }
      console.error('Error creating message:', error);
      res.status(500).json({ message: 'Failed to create message' });
    }
  });

  // POST /api/channels/:channelId/archive
  app.post('/api/channels/:channelId/archive', isAuthenticated, async (req: any, res) => {
    try {
      const { channelId } = req.params;
      const channel = await storage.archiveChannel(channelId);
      res.json(channel);
    } catch (error) {
      console.error('Error archiving channel:', error);
      res.status(500).json({ message: 'Failed to archive channel' });
    }
  });

  // DELETE /api/channels/:channelId
  app.delete('/api/channels/:channelId', isAuthenticated, async (req: any, res) => {
    try {
      const { channelId } = req.params;
      await storage.deleteChannel(channelId);
      res.status(204).send();
    } catch (error) {
      console.error('Error deleting channel:', error);
      res.status(500).json({ message: 'Failed to delete channel' });
    }
  });

  // POST /api/channels/initialize-network
  app.post('/api/channels/initialize-network', isAuthenticated, async (req: any, res) => {
    try {
      await storage.initializeNetworkChannels();
      res.status(200).json({ message: 'Network channels initialized' });
    } catch (error) {
      console.error('Error initializing network channels:', error);
      res.status(500).json({ message: 'Failed to initialize network channels' });
    }
  });

  // POST /api/schools/:schoolId/channels/initialize
  app.post('/api/schools/:schoolId/channels/initialize', isAuthenticated, async (req: any, res) => {
    try {
      const { schoolId } = req.params;
      await storage.initializeSchoolChannels(schoolId);
      res.status(200).json({ message: 'School channels initialized' });
    } catch (error) {
      console.error('Error initializing school channels:', error);
      res.status(500).json({ message: 'Failed to initialize school channels' });
    }
  });

  // POST /api/classrooms/:classroomId/channels/initialize
  app.post('/api/classrooms/:classroomId/channels/initialize', isAuthenticated, async (req: any, res) => {
    try {
      const { classroomId } = req.params;
      const { schoolId, level } = req.body;
      
      if (!schoolId || !level) {
        return res.status(400).json({ message: 'schoolId and level are required' });
      }

      await storage.initializeClassroomChannels(schoolId, classroomId, level);
      res.status(200).json({ message: 'Classroom channels initialized' });
    } catch (error) {
      console.error('Error initializing classroom channels:', error);
      res.status(500).json({ message: 'Failed to initialize classroom channels' });
    }
  });

  // GET /api/families/:familyId/channel
  app.get('/api/families/:familyId/channel', isAuthenticated, async (req: any, res) => {
    try {
      const { familyId } = req.params;
      const channel = await storage.getFamilyChannel(familyId);
      res.json(channel);
    } catch (error) {
      console.error('Error fetching family channel:', error);
      res.status(500).json({ message: 'Failed to fetch family channel' });
    }
  });

  // POST /api/families/:familyId/channel
  app.post('/api/families/:familyId/channel', isAuthenticated, async (req: any, res) => {
    try {
      const { familyId } = req.params;
      const { schoolId } = req.body;
      
      if (!schoolId) {
        return res.status(400).json({ message: 'schoolId is required' });
      }

      const channel = await storage.createFamilyChannel(familyId, schoolId);
      res.status(201).json(channel);
    } catch (error) {
      console.error('Error creating family channel:', error);
      res.status(500).json({ message: 'Failed to create family channel' });
    }
  });

  // POST /api/families/:familyId/channel/archive
  app.post('/api/families/:familyId/channel/archive', isAuthenticated, async (req: any, res) => {
    try {
      const { familyId } = req.params;
      await storage.archiveFamilyChannel(familyId);
      res.status(200).json({ message: 'Family channel archived' });
    } catch (error) {
      console.error('Error archiving family channel:', error);
      res.status(500).json({ message: 'Failed to archive family channel' });
    }
  });

  // POST /api/families/:familyId/channel/update-access
  app.post('/api/families/:familyId/channel/update-access', isAuthenticated, async (req: any, res) => {
    try {
      const { familyId } = req.params;
      const { schoolId } = req.body;
      
      if (!schoolId) {
        return res.status(400).json({ message: 'schoolId is required' });
      }

      await storage.updateFamilyChannelAccess(familyId, schoolId);
      res.status(200).json({ message: 'Family channel access updated' });
    } catch (error) {
      console.error('Error updating family channel access:', error);
      res.status(500).json({ message: 'Failed to update family channel access' });
    }
  });

  // POST /api/families/:familyId/check-enrollment
  app.post('/api/families/:familyId/check-enrollment', isAuthenticated, async (req: any, res) => {
    try {
      const { familyId } = req.params;
      const hasActiveEnrollments = await storage.checkFamilyEnrollmentStatus(familyId);
      
      if (!hasActiveEnrollments) {
        await storage.archiveFamilyChannel(familyId);
        res.json({ archived: true, message: 'Family channel archived due to no active enrollments' });
      } else {
        res.json({ archived: false, message: 'Family has active enrollments' });
      }
    } catch (error) {
      console.error('Error checking family enrollment:', error);
      res.status(500).json({ message: 'Failed to check family enrollment status' });
    }
  });
}

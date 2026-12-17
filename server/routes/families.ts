import { Express } from "express";
import { storage } from "../storage";
import { isAuthenticated } from "../platform/auth";

export function registerFamilyRoutes(app: Express, isAuthenticated: any) {
  // GET /api/schools/:schoolId/families
  app.get('/api/schools/:schoolId/families', isAuthenticated, async (req: any, res) => {
    try {
      const { schoolId } = req.params;
      const families = await storage.getFamiliesBySchool(schoolId);
      res.json(families);
    } catch (error) {
      console.error("Error fetching families:", error);
      res.status(500).json({ message: "Failed to fetch families" });
    }
  });

  // GET /api/families
  app.get('/api/families', isAuthenticated, async (req: any, res) => {
    try {
      // For now, if no school context, return all families for sysadmin/partner
      // or implement filtering as needed.
      const isSystemAdmin = await storage.hasPermission(req.user.dbUserId, 'sysadmin');
      if (!isSystemAdmin) {
         // Fallback to families the user has access to if needed
      }
      const families = await storage.getFamiliesBySchool(req.query.schoolId as string);
      res.json(families);
    } catch (error) {
      console.error("Error fetching families:", error);
      res.status(500).json({ message: "Failed to fetch families" });
    }
  });

  // GET /api/families/:familyId
  app.get("/api/families/:familyId", isAuthenticated, async (req, res) => {
    try {
      const family = await storage.getFamilyById(req.params.familyId);
      if (!family) {
        return res.status(404).json({ message: "Family not found" });
      }
      res.json(family);
    } catch (error) {
      console.error("Error fetching family:", error);
      res.status(500).json({ message: "Failed to fetch family" });
    }
  });

  // POST /api/families
  app.post("/api/families", isAuthenticated, async (req, res) => {
    try {
      const family = await storage.createFamily(req.body);
      
      // Automatically create family messaging channel if schoolId is provided
      if (req.body.schoolId) {
        try {
          await storage.createFamilyChannel(family.id, req.body.schoolId);
        } catch (channelError) {
          console.error("Error creating family channel:", channelError);
        }
      }
      
      res.json(family);
    } catch (error) {
      console.error("Error creating family:", error);
      res.status(500).json({ message: "Failed to create family" });
    }
  });

  // PATCH /api/families/:familyId
  app.patch("/api/families/:familyId", isAuthenticated, async (req, res) => {
    try {
      const family = await storage.updateFamily(req.params.familyId, req.body);
      res.json(family);
    } catch (error) {
      console.error("Error updating family:", error);
      res.status(500).json({ message: "Failed to update family" });
    }
  });

  // GET /api/families/:familyId/children
  app.get("/api/families/:familyId/children", isAuthenticated, async (req, res) => {
    try {
      const children = await storage.getChildrenByFamily(req.params.familyId);
      res.json(children);
    } catch (error) {
      console.error("Error fetching children:", error);
      res.status(500).json({ message: "Failed to fetch children" });
    }
  });

  // POST /api/families/:familyId/children
  app.post("/api/families/:familyId/children", isAuthenticated, async (req, res) => {
    try {
      const child = await storage.createChild({ ...req.body, familyId: req.params.familyId });
      res.json(child);
    } catch (error) {
      console.error("Error creating child:", error);
      res.status(500).json({ message: "Failed to create child" });
    }
  });

  // GET /api/children/:childId
  app.get("/api/children/:childId", isAuthenticated, async (req, res) => {
    try {
      const child = await storage.getChildById(req.params.childId);
      if (!child) {
        return res.status(404).json({ message: "Child not found" });
      }
      res.json(child);
    } catch (error) {
      console.error("Error fetching child:", error);
      res.status(500).json({ message: "Failed to fetch child" });
    }
  });

  // PATCH /api/children/:childId
  app.patch("/api/children/:childId", isAuthenticated, async (req, res) => {
    try {
      const child = await storage.updateChild(req.params.childId, req.body);
      res.json(child);
    } catch (error) {
      console.error("Error updating child:", error);
      res.status(500).json({ message: "Failed to update child" });
    }
  });

  // ------- Adult Family Members (spec v2.1) -------
  // GET (canonical) + legacy /guardians alias
  const listAdults = async (req: any, res: any) => {
    try {
      const adults = await storage.getFamilyAdults(req.params.familyId);
      res.json(adults);
    } catch (error) {
      console.error("Error fetching family adults:", error);
      res.status(500).json({ message: "Failed to fetch family adults" });
    }
  };
  app.get("/api/families/:familyId/adult-family-members", isAuthenticated, listAdults);
  app.get("/api/families/:familyId/guardians", isAuthenticated, listAdults); // legacy alias

  // POST — create adult family member (with optional inline person)
  // Whitelist allowed fields to prevent mass-assignment (e.g. attaching arbitrary personId).
  app.post("/api/families/:familyId/adult-family-members", isAuthenticated, async (req: any, res) => {
    try {
      const {
        firstName, lastName, email,
        roleInFamily, isPrimaryContact, canPickup,
        receivesBilling, receivesCommunications, notes,
      } = req.body ?? {};
      const created = await storage.createAdultFamilyMember({
        familyId: req.params.familyId, // forced from URL, never from body
        firstName, lastName, email,
        roleInFamily, isPrimaryContact, canPickup,
        receivesBilling, receivesCommunications, notes,
      });
      res.status(201).json(created);
    } catch (error) {
      console.error("Error adding adult family member:", error);
      res.status(500).json({ message: "Failed to add adult family member" });
    }
  });

  // PATCH — update membership flags / lifted identity fields
  // Whitelist fields; explicitly exclude personId / familyId to prevent reparenting.
  app.patch("/api/adult-family-members/:id", isAuthenticated, async (req: any, res) => {
    try {
      const {
        firstName, lastName,
        roleInFamily, isPrimaryContact, canPickup,
        receivesBilling, receivesCommunications, notes,
      } = req.body ?? {};
      const updated = await storage.updateAdultFamilyMember(req.params.id, {
        firstName, lastName,
        roleInFamily, isPrimaryContact, canPickup,
        receivesBilling, receivesCommunications, notes,
      });
      res.json(updated);
    } catch (error) {
      console.error("Error updating adult family member:", error);
      res.status(500).json({ message: "Failed to update adult family member" });
    }
  });

  // DELETE
  app.delete("/api/adult-family-members/:id", isAuthenticated, async (req: any, res) => {
    try {
      await storage.deleteAdultFamilyMember(req.params.id);
      res.status(204).send();
    } catch (error) {
      console.error("Error deleting adult family member:", error);
      res.status(500).json({ message: "Failed to delete adult family member" });
    }
  });

  // ------- Adult School Affiliations (spec v2.1) -------
  app.get("/api/adult-school-affiliations", isAuthenticated, async (req: any, res) => {
    try {
      const list = await storage.listAdultSchoolAffiliations({
        schoolId: req.query.schoolId as string | undefined,
        personId: req.query.personId as string | undefined,
        activeOnly: req.query.activeOnly === "true",
      });
      res.json(list);
    } catch (error) {
      console.error("Error fetching adult school affiliations:", error);
      res.status(500).json({ message: "Failed to fetch adult school affiliations" });
    }
  });
  app.post("/api/adult-school-affiliations", isAuthenticated, async (req: any, res) => {
    try {
      const created = await storage.createAdultSchoolAffiliation(req.body);
      res.status(201).json(created);
    } catch (error) {
      console.error("Error creating adult school affiliation:", error);
      res.status(500).json({ message: "Failed to create adult school affiliation" });
    }
  });
  app.patch("/api/adult-school-affiliations/:id", isAuthenticated, async (req: any, res) => {
    try {
      const updated = await storage.updateAdultSchoolAffiliation(req.params.id, req.body);
      res.json(updated);
    } catch (error) {
      console.error("Error updating adult school affiliation:", error);
      res.status(500).json({ message: "Failed to update adult school affiliation" });
    }
  });
  app.delete("/api/adult-school-affiliations/:id", isAuthenticated, async (req: any, res) => {
    try {
      await storage.deleteAdultSchoolAffiliation(req.params.id);
      res.status(204).send();
    } catch (error) {
      console.error("Error deleting adult school affiliation:", error);
      res.status(500).json({ message: "Failed to delete adult school affiliation" });
    }
  });

  // ------- Documents (polymorphic, spec v2.1) -------
  app.get("/api/documents", isAuthenticated, async (req: any, res) => {
    try {
      const list = await storage.listDocuments({
        ownerType: req.query.ownerType as string | undefined,
        ownerId: req.query.ownerId as string | undefined,
      });
      res.json(list);
    } catch (error) {
      console.error("Error fetching documents:", error);
      res.status(500).json({ message: "Failed to fetch documents" });
    }
  });
  app.post("/api/documents", isAuthenticated, async (req: any, res) => {
    try {
      const created = await storage.createDocument(req.body);
      res.status(201).json(created);
    } catch (error) {
      console.error("Error creating document:", error);
      res.status(500).json({ message: "Failed to create document" });
    }
  });
  app.delete("/api/documents/:id", isAuthenticated, async (req: any, res) => {
    try {
      await storage.deleteDocument(req.params.id);
      res.status(204).send();
    } catch (error) {
      console.error("Error deleting document:", error);
      res.status(500).json({ message: "Failed to delete document" });
    }
  });

  // GET /api/schools/:schoolId/enrollments
  app.get('/api/schools/:schoolId/enrollments', isAuthenticated, async (req: any, res) => {
    try {
      const { schoolId } = req.params;
      const enrollments = await storage.getEnrollmentsBySchool(schoolId);
      res.json(enrollments);
    } catch (error) {
      console.error("Error fetching enrollments:", error);
      res.status(500).json({ message: "Failed to fetch enrollments" });
    }
  });

  // GET /api/enrollments
  app.get('/api/enrollments', isAuthenticated, async (req: any, res) => {
    try {
      const enrollments = await storage.getAllEnrollments();
      res.json(enrollments);
    } catch (error) {
      console.error("Error fetching all enrollments:", error);
      res.status(500).json({ message: "Failed to fetch all enrollments" });
    }
  });

  // POST /api/enrollments
  app.post("/api/enrollments", isAuthenticated, async (req, res) => {
    try {
      const enrollment = await storage.createEnrollment(req.body);
      res.json(enrollment);
    } catch (error) {
      console.error("Error creating enrollment:", error);
      res.status(500).json({ message: "Failed to create enrollment" });
    }
  });

  // PATCH /api/enrollments/:id
  app.patch("/api/enrollments/:id", isAuthenticated, async (req: any, res) => {
    try {
       const enrollment = await storage.updateEnrollment(req.params.id, req.body);
       res.json(enrollment);
    } catch (error) {
       console.error("Error updating enrollment:", error);
       res.status(500).json({ message: "Failed to update enrollment" });
    }
  });

  // PATCH /api/user/demographics
  app.patch('/api/user/demographics', isAuthenticated, async (req: any, res) => {
    try {
      const userId = req.user.dbUserId || req.user.claims.sub;
      const { birthDate, genderId, genderOther, raceEthnicityIds, raceEthnicityOther, primaryLanguageIds, primaryLanguageOther } = req.body;
      
      const updatedUser = await storage.updateUser(userId, {
        birthDate: birthDate ? new Date(birthDate) : undefined,
        gender: genderId,
        genderOther,
        raceEthnicities: raceEthnicityIds,
        raceEthnicityOther,
        primaryLanguages: primaryLanguageIds,
        primaryLanguageOther,
      } as any);
      
      res.json(updatedUser);
    } catch (error) {
      console.error("Error updating user demographics:", error);
      res.status(500).json({ message: "Failed to update user demographics" });
    }
  });

  // Family channel endpoints (delegated or duplicated here if needed by family UI)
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

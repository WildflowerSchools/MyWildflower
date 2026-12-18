import type { CallToolResult } from "@modelcontextprotocol/sdk/types.js";
import { z } from "zod";
import { DUTIES } from "../../../shared/facilities/responsibilities";
import type { ConnectorModule } from "../mcp/modules";
import { assignFacility, getFacility } from "./facility";
import { addRoles } from "./roles";
import { StaffError } from "./service";

const schoolId = z.string().min(1).max(100).describe("The school id from mywildflower_my_schools");
export const staffConnector: ConnectorModule = {
  name: "staff",
  instructions: "Use staff_facility_get for the Facility holder and search responsibilities. A project name or old note about a person is never evidence of a Staff assignment.",
  register(server, ctx) {
    const who = { userId: ctx.user.id, email: ctx.user.email };
    async function run(school: string, fn: () => ReturnType<typeof getFacility>): Promise<CallToolResult> {
      try {
        const link = `${ctx.base}/school/${encodeURIComponent(school)}/staff?tab=roles`;
        return { content: [{ type: "text", text: JSON.stringify({ link, ...await fn() }) }] };
      } catch (e) {
        return { isError: true, content: [{ type: "text", text: e instanceof StaffError ? e.message : "Could not load Staff. Try again." }] };
      }
    }

    server.registerTool("staff_facility_get", {
      description: "Read the Facility holder, seven search responsibilities, their revisions and available staff for one school.",
      inputSchema: { schoolId }, annotations: { readOnlyHint: true },
    }, (a) => run(a.schoolId, () => getFacility(who, a.schoolId)));

    server.registerTool("staff_facility_setup", {
      description: "On request, add the Facility role or its missing search accountability. Leaves the current holder and assignments unchanged.",
      inputSchema: { schoolId }, annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true },
    }, (a) => run(a.schoolId, async () => {
      await addRoles(who, a.schoolId, { fromCatalog: ["Facility"], startup: true });
      return getFacility(who, a.schoolId);
    }));

    server.registerTool("staff_facility_assign", {
      description: "Assign one search responsibility to a current staff member or clear it. Use the roleId, person key and duty revision from staff_facility_get. If changed, show the newer choice and ask before replacing it.",
      inputSchema: {
        schoolId, roleId: z.string().uuid(), duty: z.enum(DUTIES), personKey: z.string().min(1).nullable(),
        expectedRevision: z.number().int().nonnegative(),
      },
      annotations: { readOnlyHint: false, destructiveHint: false },
    }, (a) => run(a.schoolId, () => assignFacility(who, a.schoolId, a)));
  },
};

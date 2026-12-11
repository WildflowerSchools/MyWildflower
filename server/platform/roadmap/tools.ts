// Claude connector tools for the roadmap, for Wildflower program staff and MyWildflower administrators.
// Same service calls (and the same database rules) as the web page at /roadmap.

import type { CallToolResult } from "@modelcontextprotocol/sdk/types.js";
import { z } from "zod";
import type { ConnectorModule } from "../mcp/modules";
import * as svc from "./service";

const ok = (data: unknown): CallToolResult => ({ content: [{ type: "text", text: JSON.stringify(data, null, 1) }] });
const fail = (message: string): CallToolResult => ({ isError: true, content: [{ type: "text", text: JSON.stringify({ error: message }) }] });
async function run(fn: () => Promise<CallToolResult>): Promise<CallToolResult> {
  try { return await fn(); } catch (e: any) {
    if (e instanceof svc.RoadmapError) return fail(e.message);
    console.error("roadmap tool failed:", e?.message ?? e);
    return fail("MyWildflower could not do that. Try again, or use the roadmap page at /roadmap.");
  }
}

const areaCodes = svc.AREAS.map((a) => a.code) as unknown as [string, ...string[]];

export const roadmapConnectorModule: ConnectorModule = {
  name: "roadmap",
  instructions: `Roadmap (Wildflower program staff and MyWildflower administrators only): roadmap_list and roadmap_get read the WildflowerOS roadmap, one item per capability (codes like A2 follow the plan's areas), with up and down votes, comments and linked app feedback. roadmap_vote and roadmap_comment act as the person you are working for: only when they ask. Administrators can also add and change items (roadmap_save), link a feedback note to an item (feedback_update with roadmapItemId), and replace the program staff list with Field Guide's program_staff users (roadmap_sync_program_staff).`,
  register(server, ctx) {
    const link = (id: string) => `${ctx.base}/roadmap?id=${id}`;
    server.registerTool("roadmap_list", {
      title: "List the roadmap",
      description: "Every roadmap item in plan order, with area, priority (now, next, later), status, vote counts, this person's own vote, and how many comments and feedback notes each has.",
      inputSchema: {},
      annotations: { readOnlyHint: true },
    }, () => run(async () => {
      const r = await svc.listItems(ctx.user.id);
      return ok({ ...r, items: r.items.map((i) => ({ ...i, link: link(i.id) })) });
    }));
    server.registerTool("roadmap_get", {
      title: "Read one roadmap item",
      description: "One roadmap item in full, with every comment and the app feedback notes linked to it.",
      inputSchema: { id: z.string().uuid() },
      annotations: { readOnlyHint: true },
    }, (a) => run(async () => ok({ ...(await svc.getItem(ctx.user.id, a.id)), link: link(a.id) })));
    server.registerTool("roadmap_vote", {
      title: "Vote on a roadmap item",
      description: "Vote a roadmap item up (1) or down (-1) as the person you are working for, or take their vote back (0). One vote per person per item.",
      inputSchema: { id: z.string().uuid(), value: z.union([z.literal(1), z.literal(-1), z.literal(0)]) },
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true },
    }, (a) => run(async () => ok(await svc.vote(ctx.user.id, a.id, a.value))));
    server.registerTool("roadmap_comment", {
      title: "Comment on a roadmap item",
      description: "Add a comment to a roadmap item, as the person you are working for. Everyone who can see the roadmap reads it.",
      inputSchema: { id: z.string().uuid(), body: z.string().min(1).max(5000) },
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false },
    }, (a) => run(async () => ok(await svc.addComment({ userId: ctx.user.id, email: ctx.user.email }, a.id, a.body))));
    server.registerTool("roadmap_save", {
      title: "Add or change a roadmap item",
      description: "Administrators only. Without id, adds an item (area and title required). With id, changes only the fields given.",
      inputSchema: {
        id: z.string().uuid().optional(),
        area: z.enum(areaCodes).optional().describe(svc.AREAS.map((x) => `${x.code} ${x.name}`).join("; ")),
        title: z.string().max(200).optional(),
        summary: z.string().max(5000).optional(),
        priority: z.enum(svc.PRIORITIES).optional(),
        status: z.enum(svc.STATUSES).optional(),
        sortOrder: z.number().int().optional(),
      },
      annotations: { readOnlyHint: false, destructiveHint: false },
    }, ({ id, ...f }) => run(async () => {
      const item = id ? await svc.updateItem(ctx.user.id, id, f) : await svc.createItem(ctx.user.id, f);
      return ok({ ...item, link: link(item.id) });
    }));
    server.registerTool("roadmap_sync_program_staff", {
      title: "Update program staff from Field Guide",
      description: "Administrators only. Replaces the list of Wildflower program staff (who can see the roadmap and the feedback queue) with Field Guide's users whose role is program_staff. Pass the whole list; an empty list is refused. Returns who was added and removed.",
      inputSchema: {
        people: z.array(z.object({ email: z.string().email(), fgUserId: z.string().max(100).optional(), name: z.string().max(200).optional() })).min(1).max(500),
      },
      annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: true },
    }, (a) => run(async () => ok(await svc.syncProgramStaff(ctx.user.id, a.people))));
  },
};

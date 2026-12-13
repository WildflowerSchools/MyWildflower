// Claude connector tools for Support@. A school's people ask for help and follow their requests; the
// support team works the queue. Same service calls (and the same database rules) as the web pages.

import type { CallToolResult } from "@modelcontextprotocol/sdk/types.js";
import { z } from "zod";
import type { ConnectorModule } from "../mcp/modules";
import * as svc from "./service";

const ok = (data: unknown): CallToolResult => ({ content: [{ type: "text", text: JSON.stringify(data, null, 1) }] });
const fail = (message: string): CallToolResult => ({ isError: true, content: [{ type: "text", text: JSON.stringify({ error: message }) }] });
async function run(fn: () => Promise<CallToolResult>): Promise<CallToolResult> {
  try { return await fn(); } catch (e: any) {
    if (e instanceof svc.SupportError) return fail(e.message);
    console.error("support tool failed:", e?.message ?? e);
    return fail("MyWildflower could not do that. Try again, or use Support@ in MyWildflower.");
  }
}
const oneOrMany = <T extends readonly [string, ...string[]]>(values: T) => z.union([z.enum(values), z.array(z.enum(values)).min(1).max(values.length)]);

export const supportConnectorModule: ConnectorModule = {
  name: "support",
  instructions: `Support@ (requests to Wildflower): support_ask opens a request for one of the person's schools (school ids come from mywildflower_my_schools); support_list and support_get show requests and where they stand; support_reply adds to one. Open or reply only when the person asks, with their words. The support team (Wildflower staff, administrators, program staff) sees every school's requests and can set status, assign and write internal notes with support_update and support_reply.`,
  register(server, ctx) {
    const who = (): svc.Person => ({ userId: ctx.user.id, email: ctx.user.email, name: null });
    const withLink = (r: svc.SupportRequest) => ({ ...r, link: svc.requestLink(r) });
    server.registerTool("support_ask", {
      title: "Ask Wildflower for help (Support@)",
      description: "Open a Support@ request for one of the person's schools. The topic's owner at Wildflower is told by email.",
      inputSchema: {
        schoolId: z.string().min(1).max(100).describe("The school's id, as mywildflower_my_schools gives it"),
        schoolName: z.string().max(300).optional(),
        topic: z.enum(svc.TOPICS),
        title: z.string().min(1).max(300).describe("A short summary"),
        body: z.string().min(1).max(20_000).describe("What the school needs, in the person's words"),
      },
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false },
    }, (a) => run(async () => ok(withLink(await svc.createRequest(who(), { schoolKey: a.schoolId, schoolName: a.schoolName, topic: a.topic, title: a.title, body: a.body })))));
    server.registerTool("support_list", {
      title: "List Support@ requests",
      description: "Requests the person can see, most recently active first: their schools' requests, or for the support team every school's. Default: not done yet.",
      inputSchema: {
        status: z.union([z.literal("all"), oneOrMany(svc.STATUSES)]).optional(),
        topic: oneOrMany(svc.TOPICS).optional(),
        schoolId: z.string().max(100).optional(),
        assigned: z.string().max(320).optional().describe('An email address, or "none" for unassigned'),
        search: z.string().max(200).optional(),
        page: z.number().int().min(1).optional(),
        limit: z.number().int().min(1).max(100).optional(),
      },
      annotations: { readOnlyHint: true },
    }, (a) => run(async () => {
      const r = await svc.listRequests(ctx.user.id, { ...a, schoolKey: a.schoolId } as svc.ListOptions);
      return ok({ ...r, items: r.items.map(withLink) });
    }));
    server.registerTool("support_get", {
      title: "Read one Support@ request",
      description: "One request with its whole conversation (internal notes only for the support team).",
      inputSchema: { id: z.string().uuid() },
      annotations: { readOnlyHint: true },
    }, (a) => run(async () => { const r = await svc.getRequest(ctx.user.id, a.id); return ok({ ...r, link: svc.requestLink(r) }); }));
    server.registerTool("support_reply", {
      title: "Reply on a Support@ request",
      description: "Add a reply to a request. The other side is told by email. internal: true writes a note only the support team sees (team only).",
      inputSchema: { id: z.string().uuid(), body: z.string().min(1).max(20_000), internal: z.boolean().optional() },
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false },
    }, (a) => run(async () => ok(await svc.addMessage(who(), a.id, { body: a.body, internal: a.internal }))));
    server.registerTool("support_update", {
      title: "Update a Support@ request",
      description: "Set a request's status and/or who at Wildflower it's assigned to (the support team). A school can only mark its own request done, or reopen it (status new).",
      inputSchema: { id: z.string().uuid(), status: z.enum(svc.STATUSES).optional(), assignedEmail: z.string().max(320).nullable().optional() },
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true },
    }, (a) => run(async () => ok(await svc.updateRequest(who(), a.id, { status: a.status, assignedEmail: a.assignedEmail }))));
  },
};

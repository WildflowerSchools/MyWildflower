// Claude connector tools for the feedback queue, for MyWildflower administrators. Same service calls
// (and the same database rules) as the web queue at /admin/feedback.

import type { CallToolResult } from "@modelcontextprotocol/sdk/types.js";
import { z } from "zod";
import type { ConnectorModule } from "../mcp/modules";
import * as svc from "./service";

const ok = (data: unknown): CallToolResult => ({ content: [{ type: "text", text: JSON.stringify(data, null, 1) }] });
const fail = (message: string): CallToolResult => ({ isError: true, content: [{ type: "text", text: JSON.stringify({ error: message }) }] });
async function run(fn: () => Promise<CallToolResult>): Promise<CallToolResult> {
  try { return await fn(); } catch (e: any) {
    if (e instanceof svc.FeedbackError) return fail(e.message);
    console.error("feedback tool failed:", e?.message ?? e);
    return fail("MyWildflower could not do that. Try again, or use the queue at /admin/feedback.");
  }
}

const oneOrMany = <T extends readonly [string, ...string[]]>(values: T) => z.union([z.enum(values), z.array(z.enum(values)).min(1).max(values.length)]);

export const feedbackConnectorModule: ConnectorModule = {
  name: "feedback",
  instructions: `App feedback: anyone can send a note about MyWildflower itself (something broken, confusing or missing) with feedback_send, the same as the "App feedback" button. Send it only when the person wants to: read back the note first. Say who sees it: MyWildflower's administrators, who work the queue; there is no automatic reply.
The queue (MyWildflower administrators; program staff can read it): feedback_list, feedback_get and feedback_update work the queue of notes people send with the "App feedback" button in MyWildflower, facilities and the board tool. A note's page and screenshot show what the person was looking at. Change only status and admin notes, and only when the person you are working for asks.`,
  register(server, ctx) {
    const link = (id: string) => `${ctx.base}/admin/feedback?id=${id}`;
    server.registerTool("feedback_send", {
      title: "Send app feedback",
      description: "Send a note about MyWildflower itself to its administrators, as the \"App feedback\" button does: something broken, a question the app or Claude could not answer, or a suggestion. Read the note back and get a yes first. Pass the page the person was on when you know it. The note is marked as sent through Claude. Use a new request_id for each new note; sending the same request_id again does not send a second note.",
      inputSchema: {
        category: z.enum(svc.CATEGORIES).describe("bug, question, suggestion or other"),
        message: z.string().trim().min(1).max(10_000).describe("The note, in the person's words where possible"),
        source: z.enum(svc.SOURCES).optional().describe("Which part of the app: mywildflower (default), facilities or board"),
        page_url: z.string().max(2000).optional().describe("The page the person was on, if known"),
        page_title: z.string().max(500).optional(),
        context: z.record(z.string(), z.unknown()).optional().describe("Anything else useful: the school, the milestone or step, what was tried"),
        request_id: z.string().regex(/^[\w.:-]{1,100}$/).optional().describe("Any short id for this note, so a retry does not send it twice"),
      },
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    }, (a) => run(async () => {
      let path: string | null = null;
      try { path = a.page_url ? new URL(a.page_url, ctx.base).pathname : null; } catch { path = null; }
      const r = await svc.createFeedback({ userId: ctx.user.id, email: ctx.user.email }, {
        source: a.source ?? "mywildflower", category: a.category, message: a.message,
        pageUrl: a.page_url, pagePath: path, pageTitle: a.page_title,
        context: { ...(a.context ?? {}), via: "claude" }, requestId: a.request_id,
      });
      return ok({ sent: true, id: r.id, whoSeesIt: "MyWildflower's administrators, in the app feedback queue. There is no automatic reply." });
    }));
    server.registerTool("feedback_list", {
      title: "List app feedback",
      description: "The app feedback queue, newest first, a page at a time, with the total that match. Default: open and in_progress notes. Screenshots are left out; read one note in full with feedback_get. Administrators only (anyone else sees only the notes they sent).",
      inputSchema: {
        status: z.union([z.literal("all"), oneOrMany(svc.STATUSES)]).optional().describe('"all", or one or more of open, in_progress, resolved, dismissed'),
        category: oneOrMany(svc.CATEGORIES).optional(),
        source: oneOrMany(svc.SOURCES).optional().describe("mywildflower, facilities or board"),
        search: z.string().max(200).optional().describe("Words in the note, page title, admin notes, or the sender's name or email"),
        page: z.number().int().min(1).optional(),
        limit: z.number().int().min(1).max(100).optional(),
      },
      annotations: { readOnlyHint: true },
    }, (a) => run(async () => {
      const r = await svc.listFeedback(ctx.user.id, a as svc.ListOptions);
      return ok({ ...r, items: r.items.map((i) => ({ ...i, link: link(i.id) })) });
    }));
    server.registerTool("feedback_get", {
      title: "Read one app feedback note",
      description: "One feedback note in full: the note, category, status, the page it was sent from and what the app recorded about it, who sent it, and the admin notes. Pass screenshot: true to see the attached screenshot as a picture.",
      inputSchema: { id: z.string().uuid(), screenshot: z.boolean().optional() },
      annotations: { readOnlyHint: true },
    }, (a) => run(async () => {
      const f = await svc.getFeedback(ctx.user.id, a.id, !!a.screenshot);
      const { screenshot, ...rest } = f;
      const out: CallToolResult = ok({ ...rest, link: link(f.id) });
      if (a.screenshot && screenshot) {
        out.content.push({ type: "image", data: screenshot.slice("data:image/jpeg;base64,".length), mimeType: "image/jpeg" });
      }
      return out;
    }));
    server.registerTool("feedback_update", {
      title: "Update app feedback",
      description: "Set a feedback note's status, admin notes and/or the roadmap item it belongs to (administrators only). Admin notes replace what is there; pass null to clear them or to unlink the roadmap item. The note itself cannot be changed.",
      inputSchema: { id: z.string().uuid(), status: z.enum(svc.STATUSES).optional(), adminNotes: z.string().max(10_000).nullable().optional(), roadmapItemId: z.string().uuid().nullable().optional().describe("A roadmap item id from roadmap_list") },
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true },
    }, (a) => run(async () => ok({ ...(await svc.updateFeedback(ctx.user.id, a.id, { status: a.status, adminNotes: a.adminNotes, roadmapItemId: a.roadmapItemId })), link: link(a.id) })));
  },
};

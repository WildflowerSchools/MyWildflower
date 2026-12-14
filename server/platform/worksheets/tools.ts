// Claude connector tools for Startup Journey worksheets (the school name proposal, the timeline reflection): read the
// questions and a school's answers, start one, save answers worked out with the person, send one to Wildflower.

import type { CallToolResult } from "@modelcontextprotocol/sdk/types.js";
import { z } from "zod";
import type { ConnectorModule } from "../mcp/modules";
import * as svc from "./service";

const ok = (data: unknown): CallToolResult => ({ content: [{ type: "text", text: JSON.stringify(data, null, 1) }] });
const fail = (message: string): CallToolResult => ({ isError: true, content: [{ type: "text", text: JSON.stringify({ error: message }) }] });
async function run(fn: () => Promise<CallToolResult>): Promise<CallToolResult> {
  try { return await fn(); } catch (e: any) {
    if (e instanceof svc.WorksheetError || typeof e?.status === "number") return fail(e.message);
    console.error("worksheets tool failed:", e?.message ?? e);
    return fail("MyWildflower could not do that. Try again, or use School documents in MyWildflower.");
  }
}

const school = z.string().min(1).max(100).describe("The school's id, as mywildflower_my_schools gives it");

export const worksheetsConnectorModule: ConnectorModule = {
  name: "worksheets",
  instructions: `Startup Journey worksheets (school name proposal, timeline reflection) are screens in MyWildflower, not Google Docs. worksheets_list shows a school's worksheets and which it can start; worksheets_get gives one with its questions; worksheets_start starts one; worksheets_save saves answers (send every answer: ones left out are cleared); worksheets_send sends one to Wildflower through Support@ (only when the person asks).`,
  register(server, ctx) {
    const who = (): svc.Person => ({ userId: ctx.user.id, email: ctx.user.email, name: null });
    const page = (k: string, id?: string) => `${ctx.base}/school/${encodeURIComponent(k)}/documents${id ? `/worksheets/${id}` : ""}`;
    server.registerTool("worksheets_list", {
      title: "List a school's worksheets",
      description: "A school's Startup Journey worksheets (with how many questions are answered) and the worksheets it can start.",
      inputSchema: { schoolId: school },
      annotations: { readOnlyHint: true },
    }, (a) => run(async () => ok({ link: page(a.schoolId), ...(await svc.list(ctx.user.id, a.schoolId)) })));
    server.registerTool("worksheets_get", {
      title: "Read a worksheet",
      description: "One worksheet: its sections, questions (ids, types, table columns) and the school's answers.",
      inputSchema: { worksheetId: z.string().uuid() },
      annotations: { readOnlyHint: true },
    }, (a) => run(async () => { const r = await svc.get(ctx.user.id, a.worksheetId); return ok({ ...r, link: page(r.worksheet.schoolKey, r.worksheet.id) }); }));
    server.registerTool("worksheets_start", {
      title: "Start a worksheet",
      description: "Start a worksheet for a school (kind from worksheets_list). The school name proposal is one per school: an existing one is returned instead.",
      inputSchema: { schoolId: school, schoolName: z.string().max(300).optional(), kind: z.string().min(1).max(60) },
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false },
    }, (a) => run(async () => { const r = await svc.start(who(), { schoolKey: a.schoolId, schoolName: a.schoolName, kind: a.kind }); return ok({ ...r, link: page(a.schoolId, r.worksheet.id) }); }));
    server.registerTool("worksheets_save", {
      title: "Save a worksheet's answers",
      description: "Save answers by question id. Text questions take a string, choices one of the options, tables an array of rows (arrays of strings). Every answer is replaced: include the ones to keep.",
      inputSchema: { worksheetId: z.string().uuid(), answers: z.record(z.string(), z.unknown()), status: z.enum(["working", "done"]).optional() },
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true },
    }, (a) => run(async () => { const r = await svc.save(ctx.user.id, a.worksheetId, { answers: a.answers, status: a.status }); return ok({ worksheet: r.worksheet, link: page(r.worksheet.schoolKey, r.worksheet.id) }); }));
    server.registerTool("worksheets_send", {
      title: "Send a worksheet to Wildflower",
      description: "Send the worksheet's answers to Wildflower as a Support@ request (for example the school name proposal, for advice or with the final name). Only when the person asks.",
      inputSchema: { worksheetId: z.string().uuid(), note: z.string().max(5000).optional() },
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false },
    }, (a) => run(async () => ok(await svc.send(who(), a.worksheetId, { note: a.note }))));
  },
};

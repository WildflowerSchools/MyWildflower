// Claude connector tools for the filing hand-offs. A teacher leader's Claude can see where each filing stands, gather
// what a form will ask, and record what came back. Same service calls (and the same database rules) as the pages.

import type { CallToolResult } from "@modelcontextprotocol/sdk/types.js";
import { z } from "zod";
import type { ConnectorModule } from "../mcp/modules";
import { HANDOFFS, STATUSES } from "./catalog";
import * as svc from "./service";

const ok = (data: unknown): CallToolResult => ({ content: [{ type: "text", text: JSON.stringify(data, null, 1) }] });
const fail = (message: string): CallToolResult => ({ isError: true, content: [{ type: "text", text: JSON.stringify({ error: message }) }] });
async function run(fn: () => Promise<CallToolResult>): Promise<CallToolResult> {
  try { return await fn(); } catch (e: any) {
    if (e instanceof svc.FilingError) return fail(e.message);
    console.error("filings tool failed:", e?.message ?? e);
    return fail("MyWildflower could not do that. Try again, or use the Filings page in MyWildflower.");
  }
}
const KEYS = HANDOFFS.map((h) => h.key) as [string, ...string[]];
const school = z.string().min(1).max(100).describe("The school's id, as mywildflower_my_schools gives it");

export const filingsConnectorModule: ConnectorModule = {
  name: "filings",
  instructions: `Government filings (incorporation, EIN, 501(c)(3) or the Wildflower group exemption, state registrations, the child care license, public funding): filings_list shows where each stands for one of the person's schools; filing_get gives one filing's questions with what MyWildflower already knows, what's missing, the government pages and the record. Help the person fill in what's missing, then walk them through filing it themselves on the government site (never ask for a Social Security number). Save answers with filing_save_answers and, when they have filed or heard back, record the date, number and certificate with filing_record, only with their words.`,
  register(server, ctx) {
    const who = (): svc.Person => ({ userId: ctx.user.id, email: ctx.user.email });
    server.registerTool("filings_list", {
      title: "List a school's government filings",
      description: "Every filing hand-off for one of the person's schools, grouped, with its status, dates and number, and which earlier filings it waits on.",
      inputSchema: { schoolId: school },
      annotations: { readOnlyHint: true },
    }, (a) => run(async () => ok(await svc.listFilings(who(), a.schoolId))));
    server.registerTool("filing_get", {
      title: "Read one government filing",
      description: "One filing: what it is, who files it and when, each question the form asks with what MyWildflower already knows (and from where), what's missing, the steps, the government pages for the school's state, and the record of what was filed.",
      inputSchema: { schoolId: school, filing: z.enum(KEYS) },
      annotations: { readOnlyHint: true },
    }, (a) => run(async () => ok(await svc.getFiling(who(), a.schoolId, a.filing))));
    server.registerTool("filing_save_answers", {
      title: "Save answers for a government filing",
      description: "Save the school's answers to a filing's questions (question ids from filing_get). An empty answer goes back to what MyWildflower knows.",
      inputSchema: { schoolId: school, filing: z.enum(KEYS), answers: z.record(z.string().max(60), z.string().max(5000)) },
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true },
    }, (a) => run(async () => ok(await svc.saveAnswers(who(), a.schoolId, a.filing, { answers: a.answers }))));
    server.registerTool("filing_record", {
      title: "Record a government filing",
      description: "Record where a filing stands and what came back: status, dates, the number the agency gave, and a link to the certificate or letter. Also saved in Field Guide when the person is one of the school's teacher leaders.",
      inputSchema: {
        schoolId: school, filing: z.enum(KEYS), status: z.enum(STATUSES),
        route: z.string().max(100).optional().describe("For the tax exemption: group, 1023ez or 1023"),
        filedOn: z.string().max(10).optional().describe("YYYY-MM-DD"), approvedOn: z.string().max(10).optional(), expiresOn: z.string().max(10).optional(),
        number: z.string().max(100).optional(), link: z.string().max(1000).optional().describe("https address of the certificate, letter or license"),
        agency: z.string().max(200).optional(), note: z.string().max(2000).optional(),
      },
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true },
    }, (a) => run(async () => { const { schoolId, filing, ...body } = a; return ok(await svc.recordFiling(who(), schoolId, filing, body)); }));
  },
};

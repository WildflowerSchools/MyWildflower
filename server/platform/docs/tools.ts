// Claude connector tools for School documents: start a school's own copy of a Wildflower template, file a document
// the person made elsewhere, and list what the school has. The writing itself happens in Claude with the person's
// Google Docs connector; these tools keep the result in the school's documents, shared with the school's people.

import type { CallToolResult } from "@modelcontextprotocol/sdk/types.js";
import { z } from "zod";
import type { ConnectorModule } from "../mcp/modules";
import { DriveError } from "./google";
import * as svc from "./service";

const ok = (data: unknown): CallToolResult => ({ content: [{ type: "text", text: JSON.stringify(data, null, 1) }] });
const fail = (message: string): CallToolResult => ({ isError: true, content: [{ type: "text", text: JSON.stringify({ error: message }) }] });
async function run(fn: () => Promise<CallToolResult>): Promise<CallToolResult> {
  try { return await fn(); } catch (e: any) {
    if (e instanceof svc.DocsError || e instanceof DriveError) return fail(e.message);
    console.error("school docs tool failed:", e?.message ?? e);
    return fail("MyWildflower could not do that. Try again, or use School documents in MyWildflower.");
  }
}

const school = z.string().min(1).max(100).describe("The school's id, as mywildflower_my_schools gives it");
const brief = (d: any) => ({ id: d.id, title: d.title, kind: d.kind, url: d.url, templateKey: d.templateKey, madeByApp: d.madeByApp, editedAt: d.editedAt, editedBy: d.editedBy });

export const docsConnectorModule: ConnectorModule = {
  name: "school_docs",
  instructions: `School documents (a school's own Google Docs, Sheets and Slides): school_docs_templates lists Wildflower's templates; school_docs_make makes the school's own copy of one in its Drive folder, shared with the school's people, and gives its link (the Visioning and Planning Albums come with the school's facts already written in; fill in the rest with the person's Google Docs connector, from the school's profile and what they tell you); school_docs_file adds a Google file the person already has to the list; school_docs_list shows what the school has. Before making a new copy, check school_docs_list for one already started.`,
  register(server, ctx) {
    const who = (): svc.Person => ({ userId: ctx.user.id, email: ctx.user.email, name: null });
    const page = (k: string) => `${ctx.base}/school/${encodeURIComponent(k)}/documents`;
    server.registerTool("school_docs_templates", {
      title: "List document templates",
      description: "Wildflower's templates a school can start a document from (albums, handbooks, policies and so on), with what each is for and the stages it fits.",
      inputSchema: {},
      annotations: { readOnlyHint: true },
    }, () => run(async () => {
      const r = await svc.listTemplates(ctx.user.id);
      return ok({ templates: r.templates.filter((t: any) => t.active).map((t: any) => ({ key: t.key, title: t.title, about: t.about, kind: t.kind, stages: t.stages })) });
    }));
    server.registerTool("school_docs_list", {
      title: "List a school's documents",
      description: "The documents in one of the person's schools' School documents, newest first, with links and who last edited each.",
      inputSchema: { schoolId: school },
      annotations: { readOnlyHint: true },
    }, (a) => run(async () => {
      const r = await svc.listDocs(ctx.user.id, a.schoolId);
      return ok({ link: page(a.schoolId), driveConnected: r.driveConnected, documents: r.documents.map(brief) });
    }));
    server.registerTool("school_docs_make", {
      title: "Start a document from a template",
      description: "Make the school's own copy of a Wildflower template in its Drive folder, shared (edit) with the school's people, and add it to School documents. Returns the new file's link.",
      inputSchema: {
        schoolId: school,
        schoolName: z.string().max(300).optional(),
        templateKey: z.string().min(1).max(80).describe("A key from school_docs_templates"),
        title: z.string().max(300).optional().describe("Defaults to the school's name and the template's title"),
      },
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false },
    }, (a) => run(async () => {
      const r = await svc.addDoc(who(), { schoolKey: a.schoolId, schoolName: a.schoolName, templateKey: a.templateKey, title: a.title });
      return ok({ document: brief(r.document), sharedWith: r.shared, notShared: r.notShared, prefilled: r.prefilled, link: page(a.schoolId) });
    }));
    server.registerTool("school_docs_file", {
      title: "File a document in School documents",
      description: "Add a Google Docs, Sheets or Slides file the person already has (for example one drafted with them) to the school's documents. MyWildflower must be able to open the file.",
      inputSchema: { schoolId: school, schoolName: z.string().max(300).optional(), link: z.string().min(10).max(500).describe("The file's Google link"), title: z.string().max(300).optional() },
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false },
    }, (a) => run(async () => {
      const r = await svc.addDoc(who(), { schoolKey: a.schoolId, schoolName: a.schoolName, link: a.link, title: a.title });
      return ok({ document: brief(r.document), link: page(a.schoolId) });
    }));
  },
};

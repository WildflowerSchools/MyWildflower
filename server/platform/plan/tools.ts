// Claude connector tools for the School profile: the founding answers a school works out (program, size, hours,
// ratios, pay, tuition, space), kept as school facts in Field Guide. A teacher leader's Claude reads them and saves
// working values; marking them decided stays in MyWildflower, where the team does it together.

import type { CallToolResult } from "@modelcontextprotocol/sdk/types.js";
import { z } from "zod";
import type { ConnectorModule } from "../mcp/modules";
import * as facts from "./facts";
import { BudgetError, type Person } from "./service";
import { EXERCISES } from "./model";

const ok = (data: unknown): CallToolResult => ({ content: [{ type: "text", text: JSON.stringify(data, null, 1) }] });
const fail = (message: string): CallToolResult => ({ isError: true, content: [{ type: "text", text: JSON.stringify({ error: message }) }] });
async function run(fn: () => Promise<CallToolResult>): Promise<CallToolResult> {
  try { return await fn(); } catch (e: any) {
    if (e instanceof BudgetError) return fail(e.message);
    console.error("school profile tool failed:", e?.message ?? e);
    return fail("MyWildflower could not do that. Try again, or open the Startup plan in MyWildflower.");
  }
}

const QUESTIONS = new Set(EXERCISES.flatMap((s) => s.questions.map((q) => q.id)));

/** What Claude needs: each question with its answer and where that answer stands, not the page's preview numbers. */
function shape(r: Awaited<ReturnType<typeof facts.profile>>, link: string) {
  const states = r.fieldGuide.facts as Record<string, facts.FactState>;
  return {
    link,
    ...(r.facilityDraft ? {
      workingSpace: {
        address: r.facilityDraft.address, appliedAt: r.facilityDraft.appliedAt,
        squareFeet: r.facilityDraft.sqft, peakStartupFundingNeed: r.fiveYear.peakStartupFundingNeed,
        assumptions: r.facilityDraft.assumptions,
        years: r.fiveYear.years.map(({ label, facility, net, cashChange }) => ({ label, facility, net, cashChange })),
        note: "The working plan uses this space. The questions below retain the original estimates. Use facilities_plan_preview before replacing it or facilities_plan_restore to return to estimates.",
      },
    } : {}),
    sections: r.sections.map((s) => ({
      key: s.key, title: s.title, intro: s.intro,
      questions: s.questions.map((q: any) => ({
        id: q.id, label: q.label, type: q.type, ...(q.options ? { options: q.options } : {}), ...(q.help ? { help: q.help } : {}),
        answer: r.answers[q.id] ?? null,
        status: states[q.id]?.status ?? (r.answers[q.id] === undefined ? null : "saved here only"),
        ...(states[q.id]?.changed ? { changedSinceDecided: true } : {}),
      })),
    })),
    fieldGuide: { connected: r.fieldGuide.connected, linked: r.fieldGuide.linked, toDecide: r.fieldGuide.toDecide, message: r.fieldGuide.message },
    updatedAt: r.updatedAt,
  };
}

export const profileConnectorModule: ConnectorModule = {
  name: "school_profile",
  instructions: `Startup plan (a school's founding answers, the first five years, kept as school facts in Field Guide): school_profile_get reads every question with its answer and status (working = still being worked out, decided, ratified by the board). school_profile_save saves the answers you give as working values, leaving the others as they are; pass null to clear one. A "multi" question (the ages served) takes its chosen options joined with "; ". Save only answers the person gave or agreed to. Marking answers decided happens in MyWildflower (the link), usually after the Planning Advice Process: say so rather than treating a working answer as settled.`,
  register(server, ctx) {
    const who = (): Person => ({ userId: ctx.user.id, email: ctx.user.email, name: null });
    const link = (school: string) => `${ctx.base}/school/${encodeURIComponent(school)}/profile`;
    server.registerTool("school_profile_get", {
      title: "Read a school's profile",
      description: "Every Startup plan question for one of the person's schools, with its answer and whether it is working, decided or ratified.",
      inputSchema: { schoolId: z.string().min(1).max(100).describe("The school's id, as mywildflower_my_schools gives it") },
      annotations: { readOnlyHint: true },
    }, (a) => run(async () => ok(shape(await facts.profile(who(), a.schoolId), link(a.schoolId)))));
    server.registerTool("school_profile_save", {
      title: "Save startup plan answers",
      description: "Save some Startup plan answers as working values (in MyWildflower and in Field Guide). Only the questions given change; null clears one. Returns the whole profile.",
      inputSchema: {
        schoolId: z.string().min(1).max(100),
        answers: z.record(z.string(), z.unknown()).describe("Question id to answer, using the ids and types school_profile_get gives"),
      },
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true },
    }, (a) => run(async () => {
      const unknown = Object.keys(a.answers).filter((k) => !QUESTIONS.has(k));
      if (unknown.length) return fail(`Not a Startup plan question: ${unknown.join(", ")}. Use the ids school_profile_get gives.`);
      const current = await facts.profile(who(), a.schoolId);
      const answers: Record<string, unknown> = { ...current.answers };
      for (const [k, v] of Object.entries(a.answers)) { if (v === null) delete answers[k]; else answers[k] = v; }
      const r = await facts.saveProfile(who(), a.schoolId, { answers });
      return ok({ ...shape(r, link(a.schoolId)), saved: Object.keys(a.answers) });
    }));
  },
};

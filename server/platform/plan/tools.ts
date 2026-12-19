// Web and connector share school authorization, revision checks and publication.
import type { CallToolResult } from "@modelcontextprotocol/sdk/types.js";
import { z } from "zod";
import type { ConnectorModule } from "../mcp/modules";
import * as facts from "./facts";
import * as working from "./working";
import { VisionError } from "./vision";
import { ConfirmationError, previewThenSend } from "../confirm";
import { BudgetError, type Person } from "./service";
import { EXERCISES } from "./model";

const ok = (data: unknown): CallToolResult => ({ content: [{ type: "text", text: JSON.stringify(data, null, 1) }] });
const fail = (message: string): CallToolResult => ({ isError: true, content: [{ type: "text", text: JSON.stringify({ error: message }) }] });
async function run(fn: () => Promise<CallToolResult>): Promise<CallToolResult> {
  try { return await fn(); } catch (e: any) {
    if (e instanceof BudgetError || e instanceof ConfirmationError || e instanceof VisionError) return fail(e.message);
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
        status: r.fieldGuide.pending.includes(q.id) ? "saved here only" : states[q.id]?.status ?? (r.answers[q.id] === undefined ? null : "saved here only"),
        ...(states[q.id]?.changed ? { changedSinceDecided: true } : {}),
      })),
    })),
    fieldGuide: { connected: r.fieldGuide.connected, linked: r.fieldGuide.linked, toDecide: r.fieldGuide.toDecide, message: r.fieldGuide.message },
    updatedAt: r.updatedAt,
  };
}

export const profileConnectorModule: ConnectorModule = {
  name: "school_profile",
  instructions: `school_profile_get reads legacy questions and school_profile_save patches only the local draft. Use null to clear an answer. For a five-year plan, use school_plan_get and pass its sourceToken and updatedAt with the proposed vision to school_plan_main. The first call previews changes only. Show all changes, then after explicit approval repeat the same call with its confirmation_key. This sets the main plan and submits the displayed working facts to Field Guide where linked. Planning Advice and ratification remain separate.`,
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
      description: "Update local answers without publishing. Pass updatedAt from school_profile_get as expectedUpdatedAt. Supply only changed answers. Use null to clear a field.",
      inputSchema: {
        schoolId: z.string().min(1).max(100),
        expectedUpdatedAt: z.string().nullable(),
        answers: z.record(z.string(), z.unknown()).describe("Question id to answer, using the ids and types school_profile_get gives"),
      },
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true },
    }, (a) => run(async () => {
      const unknown = Object.keys(a.answers).filter((k) => !QUESTIONS.has(k));
      if (unknown.length) return fail(`Not a Startup plan question: ${unknown.join(", ")}. Use the ids school_profile_get gives.`);
      const r = await facts.saveProfile(who(), a.schoolId, { answers: a.answers, expectedUpdatedAt: a.expectedUpdatedAt });
      return ok({ ...shape(r, link(a.schoolId)), saved: Object.keys(a.answers) });
    }));
    const schoolId = z.string().min(1).max(100);
    server.registerTool("school_plan_get", {
      title: "Read the five-year plan",
      description: "Read the school’s five-year plan, working assumptions, revision and any pending changes.",
      inputSchema: { schoolId },
      annotations: { readOnlyHint: true },
    }, a => run(async () => {
      const { vision, updatedAt, sourceToken, plan, cash, fieldGuide, canPublish } = await working.vision(who(), a.schoolId);
      return ok({ vision, updatedAt, sourceToken, plan, cash, fieldGuide, canPublish, link: link(a.schoolId) });
    }));
    server.registerTool("school_plan_main", {
      title: "Review or confirm the main plan",
      description: "Preview a five-year plan locally. Only after showing the changes and receiving explicit permission, repeat with confirmation_key to set this main revision and publish working school facts.",
      inputSchema: { schoolId, vision: z.record(z.string(), z.unknown()), expectedUpdatedAt: z.string().nullable(),
        sourceToken: z.string(), answers: z.record(z.string(), z.unknown()).optional(), confirmation_key: z.string().optional() },
      annotations: { readOnlyHint: false, destructiveHint: true },
    }, a => run(async () => {
      const r = await working.previewVision(who(), a.schoolId, a);
      if (!r.canPublish) return fail("Only a current teacher leader of this school can set a main plan.");
      return ok(await previewThenSend(who().userId, a.confirmation_key, {
        action: "school_plan_main", record: a.schoolId, version: r.reviewToken,
        preview: { changes: r.changes, plan: r.plan, assumptions: r.vision, fieldGuide: r.fieldGuide },
      }, async () => {
        const saved = await working.setMain(who(), a.schoolId, { ...a, confirm: true, reviewToken: r.reviewToken });
        return { updatedAt: saved.updatedAt, fieldGuide: saved.fieldGuide, link: link(a.schoolId) };
      }));
    }));
  },
};

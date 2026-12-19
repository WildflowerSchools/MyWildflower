// Financial updates share the web app's school, reviewer and meeting access
// checks. A meeting reader receives the published report only.
import type { CallToolResult } from "@modelcontextprotocol/sdk/types.js";
import { z } from "zod";
import type { ConnectorModule } from "../mcp/modules";
import {
  BoardPacketError, attachPacket, boardPacketDesk, meetingPackets, reviewPacket, schoolPacketDesk,
} from "./boardPackets";
import { attachInput, prepareInput, previewInput, reviewInput } from "@shared/board/financialInputs";
import { prepareUpdate, previewUpdate } from "./boardUpdate";

const schoolKey = z.string().trim().min(1).max(100).describe("The school key returned by mywildflower_my_schools.");
const boardId = z.string().uuid().describe("The board ID for this school.");
const previewFields = {
  ...previewInput.shape,
  period: previewInput.shape.period.describe("Reporting month in YYYY-MM."),
  booksThrough: previewInput.shape.booksThrough.describe("Last date the team confirms its books are complete. Do not infer from the sync date."),
  categoriesChecked: previewInput.shape.categoriesChecked.describe("Set true only if the person confirmed the account categories."),
  months: previewInput.shape.months.describe("Only the aggregate monthly figures the person supplied, keyed by YYYY-MM. Leave unknowns blank."),
  narrative: previewInput.shape.narrative.describe("Board-facing context and requests. Omit student, family, staff and financial account names."),
};
const read = { readOnlyHint: true, openWorldHint: false };
const write = { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false };
const confirmed = z.literal(true).describe("Only after the person explicitly confirms this exact action.");

async function run(action: () => Promise<unknown>): Promise<CallToolResult> {
  try {
    const value = await action();
    return { content: [{ type: "text", text: JSON.stringify(value) }] };
  } catch (error) {
    const message = error instanceof BoardPacketError ? error.message
      : error instanceof z.ZodError ? "Check the reporting month, details and confirmation for this update."
      : "Unable to open or save this financial update. Refresh the school or meeting in MyWildflower.";
    return { isError: true, content: [{ type: "text", text: JSON.stringify({ error: message }) }] };
  }
}

export const financeBoardConnectorModule: ConnectorModule = {
  name: "finance_board",
  instructions: `Use finance_board_meeting for a board member reading a meeting packet. Keep the finance_board_desk review notes and supporting evidence private. Use finance_board_preview before preparing an update. Show the person the school, period, figures, missing items and narrative. Ask for explicit confirmation separately before preparing, recording a review or return, and attaching that exact reviewed version to a named meeting. Never infer a bank, register or payroll check. Attaching makes the summary visible to meeting readers. These actions send no email and do not ratify a plan.`,
  register(server, ctx) {
    const userId = ctx.user.id;

    server.registerTool("finance_board_desk", {
      title: "Read the financial update workspace",
      description: "Read permitted revisions, review checks, roles and eligible meetings. Give either the school key or board ID. Keep working notes private.",
      inputSchema: { schoolKey: schoolKey.optional(), boardId: boardId.optional() },
      annotations: read,
    }, (a) => run(async () => {
      if (a.schoolKey && !a.boardId) return schoolPacketDesk(userId, a.schoolKey);
      if (a.boardId && !a.schoolKey) return boardPacketDesk(userId, a.boardId);
      throw new BoardPacketError(400, "Give exactly one school key or board ID.");
    }));

    server.registerTool("finance_board_preview", {
      title: "Preview a board financial update",
      description: "Build a private preview for a school and reporting month. Check sources and missing amounts with the person. Nothing is saved. Use the preview key only for this exact preview. Check the financial update workspace for the latest revision in this reporting month.",
      inputSchema: { schoolKey, ...previewFields },
      annotations: read,
    }, ({ schoolKey, ...body }) => run(() => previewUpdate(userId, schoolKey, previewInput.parse(body))));

    server.registerTool("finance_board_prepare", {
      title: "Prepare a financial update for review",
      description: "After the preparer explicitly confirms the preview, save its exact inputs, expected revision and preview key for review. Preview any changes again first.",
      inputSchema: {
        schoolKey, ...prepareInput.shape, ...previewFields, confirmed,
        expectedRevision: prepareInput.shape.expectedRevision.describe("Latest revision for this period in the workspace, or zero if none."),
      },
      annotations: write,
    }, ({ schoolKey, ...body }) => run(() => prepareUpdate(userId, schoolKey, prepareInput.parse(body), "claude")));

    server.registerTool("finance_board_review", {
      title: "Record a financial review or return the update",
      description: "After the authorized reviewer explicitly confirms the version, decision and their own checks, record the review or return it with a private note. Only mark checks the reviewer actually performed.",
      inputSchema: { boardId, ...reviewInput.shape, confirmed },
      annotations: write,
    }, ({ boardId, ...body }) => run(() => reviewPacket(userId, boardId, reviewInput.parse(body), "claude")));

    server.registerTool("finance_board_attach", {
      title: "Attach a reviewed update to a board meeting",
      description: "Show the school, month, reviewed revision, summary and target meeting. Attach only after explicit confirmation to share this summary with meeting readers. No email is sent.",
      inputSchema: { schoolKey, ...attachInput.shape, confirmed },
      annotations: write,
    }, ({ schoolKey, ...body }) => run(() => attachPacket(userId, schoolKey, attachInput.parse(body), "claude")));

    server.registerTool("finance_board_meeting", {
      title: "Read a meeting’s financial updates",
      description: "Read only the reviewed financial summaries attached to this board meeting. Private review notes and checks remain in the workspace.",
      inputSchema: { boardId, meetingId: z.string().uuid() },
      annotations: read,
    }, ({ boardId, meetingId }) => run(() => meetingPackets(userId, boardId, meetingId)));
  },
};

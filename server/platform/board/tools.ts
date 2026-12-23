// Claude connector tools for the board tool. Same service calls (and the same database rules) as the
// web app at /board. Claude prepares (agendas, packets, minutes drafts, resolution drafts, follow-ups) and helps set the
// board up (people and their invitations, each invitation previewed first: ../confirm.ts). The board decides: approving
// minutes, adopting a resolution, voting and recording a motion's outcome happen only in a board meeting in the web app.
// No tool here can do them, and the service refuses them from Claude (service.ts, notThroughClaude).

import type { CallToolResult } from "@modelcontextprotocol/sdk/types.js";
import { z } from "zod";
import { OFFICERS, RESOLUTION_TEMPLATES, SKILLS } from "@shared/board/content";
import type { ConnectorModule } from "../mcp/modules";
import { ConfirmationError, fingerprint, previewThenSend } from "../confirm";
import * as svc from "./service";
import { proposeMeetings } from "./schedule";
import * as share from "./share";
import { invitePreview, sendInvite } from "./signin";

const ok = (data: unknown): CallToolResult => ({ content: [{ type: "text", text: JSON.stringify(data, null, 1) }] });
const fail = (message: string): CallToolResult => ({ isError: true, content: [{ type: "text", text: JSON.stringify({ error: message }) }] });
async function run(fn: () => Promise<CallToolResult>): Promise<CallToolResult> {
  try { return await fn(); } catch (e: any) {
    if (e instanceof svc.BoardError || e instanceof ConfirmationError) return fail(e.message);
    console.error("board tool failed:", e?.message ?? e);
    return fail("MyWildflower could not do that. Try again, or use the board pages at /board.");
  }
}

const id = z.string().uuid();
const day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "a date like 2027-01-21");
const templateKeys = RESOLUTION_TEMPLATES.map((t) => t.key) as [string, ...string[]];

export const boardConnectorModule: ConnectorModule = {
  name: "board",
  instructions: `Board (a school's board of directors, at /board): the board's people, its school-year calendar of Wildflower's required decisions, meetings from agenda and packet to minutes, a resolutions log, follow-ups and key documents. Built on Wildflower's board guidance (Board Handbook, board member role description, Sensible Default Finance Roles, Secretary role, minutes and resolution samples), linked in board_guidance and on each item as a Library path. Start with board_list, then board_get for checks and what is due. Setting up: board_create (in the MyWildflower tools) starts the board for the person's school, linked to Field Guide; board_member_add adds a person without emailing them; board_member_invite emails their invitation in two calls, a preview (exactly who gets what, and a confirmation_key) and, after the person says yes, the send with that key. Help prepare: build agendas with board_agenda_save (decisions need a written motion), draft minutes with board_minutes_draft then save them with board_meeting_save (minutesStatus "draft"), draft resolutions from templates with board_resolution_draft, track follow-ups. The board decides: approving minutes, adopting a resolution, voting and recording a motion's outcome or vote count happen only in a board meeting in /board. No tool here can do them; tell the person to do it there. Self-management: note who is "closest" to each decision; the board stays out of decisions that belong to the teacher leaders. Check every resolution against the school's own bylaws. Only act when the person asks.`,
  register(server, ctx) {
    const actor = (): svc.Actor => ({ userId: ctx.user.id, email: ctx.user.email, source: "claude" });
    const link = (boardId: string, rest = "") => `${ctx.base}/board/${boardId}${rest}`;

    server.registerTool("board_list", {
      title: "List my boards",
      description: "The boards this person is on (with their access: manage, edit or view), and for Wildflower staff, boards shared with Wildflower (read only).",
      inputSchema: {}, annotations: { readOnlyHint: true },
    }, () => run(async () => {
      const r = await svc.listBoards(ctx.user.id);
      return ok({ ...r, boards: r.boards.map((b) => ({ id: b.id, name: b.name, schoolName: b.schoolName, role: b.role, stage: b.stage, kind: b.kind, state: b.state, link: link(b.id) })) });
    }));

    server.registerTool("board_get", {
      title: "Read a board",
      description: "A board's home: settings, people (officers, terms, skills, onboarding), checks (officers, terms, independence, conflict of interest disclosures, skills gaps, meeting notice and packet, quorum, minutes), the next meetings, items due in the next 45 days, and open follow-ups.",
      inputSchema: { boardId: id }, annotations: { readOnlyHint: true },
    }, (a) => run(async () => ok({ ...(await svc.getBoard(ctx.user.id, a.boardId)), link: link(a.boardId) })));

    server.registerTool("board_guidance", {
      title: "Wildflower's board guidance",
      description: "The guidance the board tool is built on: Library links (paths under the site, e.g. /library/c/post/123), the skills matrix, officer roles, the onboarding checklist, the default agenda, resolution templates and board policies with review cycles.",
      inputSchema: {}, annotations: { readOnlyHint: true },
    }, () => run(async () => ok({ base: ctx.base, ...svc.guidance() })));

    server.registerTool("board_year", {
      title: "Read the board's year",
      description: "The board's calendar for a school year (by the year it starts, e.g. 2026 for 2026-27): each required decision, review, report and task, its due date, the meeting it belongs to, and whether it is done. planned=false means the year hasn't been laid out yet (board_plan_year).",
      inputSchema: { boardId: id, schoolYear: z.number().int().min(2000).max(2100) }, annotations: { readOnlyHint: true },
    }, (a) => run(async () => ok({ ...(await svc.getYear(ctx.user.id, a.boardId, a.schoolYear)), link: link(a.boardId, "?tab=year") })));

    server.registerTool("board_plan_year", {
      title: "Lay out a school year",
      description: "Adds a school year's meetings and required items from Wildflower's calendar (quarterly meetings, or the first four for a new school; Year 1 check-ins; 990, audit, insurance, loans, monthly board review). Safe to repeat: adds only what is missing.",
      inputSchema: { boardId: id, schoolYear: z.number().int().min(2000).max(2100) },
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true },
    }, (a) => run(async () => ok(await svc.planSchoolYear(actor(), a.boardId, a.schoolYear))));

    server.registerTool("board_schedule", {
      title: "Propose or add a schedule of meetings",
      description: "For a board that wants its meetings set up. Without meetings: returns Wildflower's usual calendar for this board as a list to look over; saves nothing. When the person describes their own schedule instead (\"second Tuesdays at 6:30\"), work out the dates yourself. Show the list with weekdays, let them change it, and once they agree call again with meetings and confirm: true to add them. Meetings are added unconfirmed, with an agenda and the year's required decisions; no invitations go out. One already there with the same date and title is skipped.",
      inputSchema: {
        boardId: id, confirm: z.boolean().optional().describe("true only after the person agreed to this list"),
        meetings: z.array(z.object({ title: z.string().max(200).optional(), meetsOn: day, startTime: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/).nullable().optional() })).min(1).max(40).optional(),
      },
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true },
    }, (a) => run(async () => {
      if (!a.meetings) return ok({ saved: false, ...(await proposeMeetings(actor(), a.boardId, {})) });
      if (!a.confirm) return ok({ saved: false, meetings: a.meetings, next: "Nothing is saved yet. Show the person this list, then call again with confirm: true." });
      return ok({ saved: true, ...(await svc.acceptMeetings(actor(), a.boardId, { meetings: a.meetings })), link: link(a.boardId, "?tab=meetings") });
    }));

    server.registerTool("board_calendar_update", {
      title: "Update an item on the board's year",
      description: "Mark a calendar item done, skipped or open again, move its date or meeting, or add a note.",
      inputSchema: { boardId: id, itemId: id, status: z.enum(["open", "done", "skipped"]).optional(), dueOn: day.optional(), meetingId: id.nullable().optional(), note: z.string().max(2000).optional() },
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true },
    }, (a) => run(async () => ok(await svc.updateCalendarItem(actor(), a.boardId, a.itemId, a))));

    server.registerTool("board_meeting_get", {
      title: "Read a meeting",
      description: "One meeting: agenda with sections, motions, who is closest to each decision, outcomes and votes; attendance by member id; packet links; minutes and their status; resolutions and follow-ups; the year's items due at it; quorum; and checks.",
      inputSchema: { boardId: id, meetingId: id }, annotations: { readOnlyHint: true },
    }, (a) => run(async () => ok({ ...(await svc.getMeeting(ctx.user.id, a.boardId, a.meetingId)), link: link(a.boardId, `/meetings/${a.meetingId}`) })));

    const meetingFields = {
      title: z.string().max(200).optional(), meetsOn: day.optional(), startTime: z.string().regex(/^[0-2]\d:[0-5]\d$/).nullable().optional(),
      location: z.string().max(500).optional(), videoLink: z.string().url().startsWith("https://").nullable().optional().describe("This meeting's own video link; empty uses the board's standing link"),
      durationMinutes: z.number().int().min(15).max(600).nullable().optional(),
      confirmed: z.boolean().optional().describe("true confirms date and time and emails every member a calendar invitation; only when the person asks"),
      rawNotes: z.string().max(300000).optional().describe("The secretary's notes or a meeting transcript, kept as the source for the minutes"),
      kind: z.enum(["regular", "special", "annual"]).optional(), topic: z.string().max(500).optional(),
      status: z.enum(["planned", "held", "cancelled"]).optional(),
      noticeSentOn: day.nullable().optional(), packetSentOn: day.nullable().optional(), booksReconciledThrough: day.nullable().optional(),
      packetLinks: z.array(z.object({ title: z.string().max(200), url: z.string().url().startsWith("https://") })).max(30).optional().describe("Replaces the whole list"),
      attendance: z.record(z.string(), z.enum(["present", "remote", "absent"])).optional().describe("Member id to present, remote or absent; replaces the whole map"),
      guests: z.string().max(2000).optional(),
      minutes: z.string().max(100000).optional(), minutesStatus: z.enum(["none", "draft"]).optional().describe("Only the board approves minutes, in /board"),
    };
    server.registerTool("board_meeting_save", {
      title: "Add or change a meeting",
      description: "Without meetingId, adds a meeting (meetsOn required) with the board's agenda template. With meetingId, changes only the fields given: date, time, place, video link, notice and packet dates, packet links, attendance, the secretary's notes or a transcript (rawNotes), minutes text (as a draft). Confirming a meeting, or changing a confirmed meeting's time or place, emails calendar invitations or updates to every member; cancelling sends a cancellation. Approved minutes are locked.",
      inputSchema: { boardId: id, meetingId: id.optional(), ...meetingFields },
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false },
    }, (a) => run(async () => {
      const { boardId, meetingId, ...input } = a;
      return ok(meetingId ? await svc.updateMeeting(actor(), boardId, meetingId, input) : await svc.createMeeting(actor(), boardId, input));
    }));

    server.registerTool("board_agenda_save", {
      title: "Add or change an agenda item",
      description: "Without itemId, adds an item before the closing items. With itemId, changes it. Decision items need a motion (the exact words the board votes on) and should say who is closest to the decision. A motion's outcome, who moved and seconded it, recusals and the vote are recorded by the board in the meeting, in /board: this tool cannot record them.",
      inputSchema: {
        boardId: id, meetingId: id, itemId: id.optional(),
        section: z.enum(["opening", "consent", "report", "discussion", "decision", "closing"]).optional(),
        title: z.string().max(300).optional(), minutes: z.number().int().min(0).max(600).nullable().optional(), presenter: z.string().max(200).optional(),
        notes: z.string().max(20000).optional(), motion: z.string().max(5000).optional(), closest: z.string().max(500).optional(),
        position: z.number().int().min(0).optional(),
      },
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false },
    }, (a) => run(async () => {
      const { boardId, meetingId, itemId, ...input } = a;
      return ok(await svc.saveAgendaItem(actor(), boardId, meetingId, { ...input, id: itemId }));
    }));

    server.registerTool("board_minutes_draft", {
      title: "Start the minutes",
      description: "A first draft of a meeting's minutes from its agenda, attendance, motions, votes and follow-ups, with [brackets] where the secretary fills in. Returns text only. When the meeting has rawNotes (the secretary's notes or a Zoom transcript; read them with board_meeting_get), fill the brackets from them: decisions, motions word for word, votes, recusals and follow-ups, not a transcript. Edit it with the person, then save it with board_meeting_save (minutes, minutesStatus \"draft\").",
      inputSchema: { boardId: id, meetingId: id }, annotations: { readOnlyHint: true },
    }, (a) => run(async () => ok(await svc.minutesDraft(ctx.user.id, a.boardId, a.meetingId))));

    server.registerTool("board_rsvp", {
      title: "Say whether I'll come to a meeting",
      description: "For the person you are working for, if they are on the board: yes, no or maybe for a planned meeting, with an optional note.",
      inputSchema: { boardId: id, meetingId: id, answer: z.enum(["yes", "no", "maybe"]), note: z.string().max(500).optional() },
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true },
    }, (a) => run(async () => ok(await svc.rsvp(actor(), a.boardId, a.meetingId, a))));

    server.registerTool("board_attendance", {
      title: "Attendance",
      description: "Each member's plans to attend (yes, no, maybe) and actual attendance (present, remote, absent) meeting by meeting, with totals and attendance rate; for one member with memberId, or a date range for the yearly board evaluation.",
      inputSchema: { boardId: id, memberId: id.optional(), from: day.optional(), to: day.optional() }, annotations: { readOnlyHint: true },
    }, (a) => run(async () => ok(await svc.attendance(ctx.user.id, a.boardId, a))));

    server.registerTool("board_calendar_add", {
      title: "Add to the board's year",
      description: "Add the board's own item to its calendar (a decision, approval, review, report or task), optionally tied to a meeting. Items can also be taken off (board_calendar_remove) or changed (board_calendar_update).",
      inputSchema: { boardId: id, title: z.string().max(300), dueOn: day, kind: z.enum(["decision", "approval", "review", "report", "task"]).optional(), detail: z.string().max(5000).optional(), meetingId: id.nullable().optional() },
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false },
    }, (a) => run(async () => ok(await svc.addCalendarItem(actor(), a.boardId, a))));
    server.registerTool("board_calendar_remove", {
      title: "Take an item off the board's year",
      description: "Removes one calendar item. To keep a record that the board chose not to do it, prefer board_calendar_update with status \"skipped\".",
      inputSchema: { boardId: id, itemId: id },
      annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: true },
    }, (a) => run(async () => ok(await svc.deleteCalendarItem(actor(), a.boardId, a.itemId))));

    server.registerTool("board_settings_save", {
      title: "Change board settings",
      description: "Board managers only. Bylaws facts (quorum, notice days, term length, minimum directors, written consent), the role description (traditional, teal, or custom with roleText), the acting treasurer (a member id, when no treasurer is named; otherwise the chair acts), the agenda template every new meeting starts from, how many months ahead meetings are planned (default 18), time zone, the standing video link, automatic invitations, and the public page.",
      inputSchema: {
        boardId: id, name: z.string().max(200).optional(), quorumNumber: z.number().int().min(1).max(50).nullable().optional(),
        noticeDays: z.number().int().min(0).max(60).optional(), termYears: z.number().int().min(1).max(6).optional(), minDirectors: z.number().int().min(1).max(50).optional(),
        writtenConsent: z.enum(["unanimous", "majority", "not_allowed"]).optional(), roleDescription: z.enum(["traditional", "teal", "custom"]).optional(),
        roleText: z.string().max(20000).optional(), actingTreasurerId: id.nullable().optional(),
        agendaTemplate: z.array(z.object({ section: z.enum(["opening", "consent", "report", "discussion", "decision", "closing"]), title: z.string().max(300), minutes: z.number().int().min(0).max(600).nullable() })).min(1).max(40).nullable().optional().describe("null goes back to Wildflower's default agenda"),
        planMonths: z.number().int().min(6).max(36).optional(), timeZone: z.string().max(60).optional(),
        videoLink: z.string().url().startsWith("https://").nullable().optional(), autoInvites: z.boolean().optional(),
        hasAudit: z.boolean().optional(), hasLoans: z.boolean().optional(), insuranceRenewalMonth: z.number().int().min(1).max(12).nullable().optional(),
      },
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true },
    }, (a) => run(async () => { const { boardId, ...input } = a; return ok((await svc.updateBoard(actor(), boardId, input)).board); }));

    server.registerTool("board_resolutions", {
      title: "List resolutions",
      description: "The board's resolutions log: drafts, adopted (with number, date and vote), failed and rescinded.",
      inputSchema: { boardId: id }, annotations: { readOnlyHint: true },
    }, (a) => run(async () => ok(await svc.listResolutions(ctx.user.id, a.boardId))));

    server.registerTool("board_resolution_draft", {
      title: "Draft a resolution",
      description: `Draft a resolution from a template (fill in every [bracket] with the person) or from your own text, or change a draft (resolutionId). With meetingId it goes on that meeting's agenda as a decision (a planned meeting); on a draft, a new meetingId moves it and its agenda item there, and null takes it off its meeting. Templates: ${RESOLUTION_TEMPLATES.map((t) => `${t.key} (${t.title})`).join("; ")}. The board adopts it in /board.`,
      inputSchema: {
        boardId: id, resolutionId: id.optional(), templateKey: z.enum(templateKeys).optional(), title: z.string().max(300).optional(),
        body: z.string().max(50000).optional(), method: z.enum(["meeting", "written_consent"]).optional(), meetingId: id.nullable().optional(),
      },
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false },
    }, (a) => run(async () => {
      const { boardId, resolutionId, ...input } = a;
      return ok(await svc.saveResolution(actor(), boardId, { ...input, id: resolutionId }));
    }));

    server.registerTool("board_action_save", {
      title: "Add or change a follow-up",
      description: "A follow-up from a meeting (who does what by when). Without actionId, adds one; with it, changes it or marks it done.",
      inputSchema: { boardId: id, actionId: id.optional(), title: z.string().max(500).optional(), owner: z.string().max(200).optional(), dueOn: day.nullable().optional(), done: z.boolean().optional(), meetingId: id.nullable().optional() },
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false },
    }, (a) => run(async () => {
      const { boardId, actionId, ...input } = a;
      return ok(await svc.saveAction(actor(), boardId, { ...input, id: actionId }));
    }));

    server.registerTool("board_documents", {
      title: "List board documents",
      description: "The board's key documents (links), the Library's board policies with their review dates, and which foundational documents are missing (articles, bylaws, IRS letter, membership agreement).",
      inputSchema: { boardId: id }, annotations: { readOnlyHint: true },
    }, (a) => run(async () => ok(await share.listDocuments(actor(), a.boardId))));

    server.registerTool("board_document_share", {
      title: "Share a board document with the network (preview, then share)",
      description: "Puts one of the board's documents in the Library, where every Wildflower school can see it straight away; Wildflower staff look it over afterwards. Only Google files work. Two calls: first without confirmation_key, which shares nothing and answers what would be shared, who will see it and a confirmation_key that lasts 10 minutes; show that to the person, remind them to check it for private details, and only after a clear yes call again with the same boardId, documentId and the key. To take it back, call with stop: true (no key needed).",
      inputSchema: { boardId: id, documentId: id, stop: z.boolean().optional().describe("true stops sharing it: it leaves the Library and stays on the board's list"), confirmation_key: z.string().max(200).optional().describe("Leave out to preview; the key from the preview to share") },
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: true },
    }, (a) => run(async () => {
      if (a.stop) return ok(await share.unshareDocument(actor(), a.boardId, a.documentId));
      const { doc, boardName, ...preview } = await share.sharePreview(actor(), a.boardId, a.documentId);
      return ok(await previewThenSend(ctx.user.id, a.confirmation_key, { action: "board_document_share", record: `${a.boardId}:${a.documentId}`, version: fingerprint({ title: doc.title, url: doc.url, kind: doc.kind, boardName }), preview },
        async () => { const r = await share.shareDocument(actor(), a.boardId, a.documentId); return { ...r, link: `${ctx.base}${r.path}` }; }));
    }));

    server.registerTool("board_member_update", {
      title: "Update a board member's record",
      description: `Board managers only. Change a person's officer role (${OFFICERS.join(", ")}), term dates, skills (${SKILLS.join(", ")}), conflict of interest disclosure date, signed commitments date, onboarding steps done, or notes. Add people with board_member_add and email their invitation with board_member_invite (preview, then send with the confirmation key). Read back the change and get a yes first.`,
      inputSchema: {
        boardId: id, memberId: id, name: z.string().max(200).optional(), officer: z.enum(OFFICERS).nullable().optional(),
        termStart: day.nullable().optional(), termEnd: day.nullable().optional(), skills: z.array(z.enum(SKILLS)).optional(), roleNote: z.string().max(5000).optional(),
        coiDisclosedOn: day.nullable().optional(), commitmentsSignedOn: day.nullable().optional(), onboarding: z.array(z.string()).optional(), notes: z.string().max(5000).optional(),
      },
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true },
    }, (a) => run(async () => {
      const { boardId, memberId, ...input } = a;
      return ok(await svc.updateMember(actor(), boardId, memberId, input));
    }));

    server.registerTool("board_member_add", {
      title: "Add a person to the board",
      description: "Board managers only. Add a director, a teacher leader or an advisor (not voting) to the board's people. Nobody is emailed: they are added as a prospect, and board_member_invite emails their invitation (preview first). If the address is already on the board, it is refused. Read back the name, address and role and get a yes first.",
      inputSchema: {
        boardId: id, email: z.string().email(), name: z.string().max(200).optional(),
        kind: z.enum(["director", "teacher_leader", "advisor"]).optional().describe("Default director"),
        officer: z.enum(OFFICERS).nullable().optional(), termStart: day.nullable().optional(), termEnd: day.nullable().optional(),
        skills: z.array(z.enum(SKILLS)).optional(), notes: z.string().max(5000).optional(),
      },
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false },
    }, (a) => run(async () => {
      const { boardId, ...input } = a;
      // As a prospect, so adding sends nothing; the invitation (board_member_invite) is previewed and confirmed first.
      return ok({ member: await svc.addMember(actor(), boardId, { ...input, status: "prospect" }), next: "Nobody was emailed. To invite them, call board_member_invite to preview the invitation.", link: link(boardId, "?tab=people") });
    }));

    server.registerTool("board_member_invite", {
      title: "Invite a board member (preview, then send)",
      description: "Board managers only. Email a person on the board an invitation with a one-time sign-in link, as Invite in /board does. Two calls: first without confirmation_key, which sends nothing and answers exactly who gets what and a confirmation_key that lasts 10 minutes; show that to the person, and only after a clear yes call again with the same boardId, memberId and the key. The send is refused if the key is missing, expired, already used or someone else's, or if the person's record changed since the preview.",
      inputSchema: { boardId: id, memberId: id, confirmation_key: z.string().max(200).optional().describe("Leave out to preview; the key from the preview to send") },
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: true },
    }, (a) => run(async () => {
      const p = await invitePreview(actor(), a.boardId, a.memberId, ctx.base);
      const version = fingerprint({ email: p.member.email, name: p.member.name, status: p.member.status, invitedAt: p.member.invitedAt, board: p.member.boardName });
      return ok(await previewThenSend(ctx.user.id, a.confirmation_key, { action: "board_member_invite", record: `${a.boardId}:${a.memberId}`, version, preview: { emails: [p.email] } },
        async () => ({ ...(await sendInvite(actor(), a.boardId, a.memberId, ctx.base)), link: link(a.boardId, "?tab=people") })));
    }));
  },
};

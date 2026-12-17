// The tools Claude gets when someone connects MyWildflower.
//
// Tools before screens: each tool is a thin call into the same service the web app uses
// (../facilities/service.ts), as the person who connected, so Claude sees and changes exactly what that
// person could on the site, under the same database rules. Amy's formulas run on this side
// (@shared/facilities/calc): Claude reads results, it never recomputes them.

import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { CallToolResult } from "@modelcontextprotocol/sdk/types.js";
import { z } from "zod";
import { computeAll, LICENSING_BLANK, type Computed } from "@shared/facilities/calc";
import { applyChanges, ChangeError } from "@shared/facilities/changes";
import { CONTENT } from "@shared/facilities/content";
import { tab } from "@shared/facilities/steps";
import { blankState, MAX_SPACES, type FacilitiesState } from "@shared/facilities/model";
import * as svc from "../facilities/service";
import * as deal from "../facilities/deal";
import * as support from "../facilities/support";
import * as terms from "../facilities/terms";
import { LOI_STATUSES } from "@shared/facilities/letter";
import { ConfirmationError, fingerprint, previewThenSend } from "../confirm";

import { connectorContext, connectorModules, type ConnectorUser } from "./modules";
export type { ConnectorUser } from "./modules";

export const SERVER_INSTRUCTIONS = `MyWildflower holds a Wildflower school's working tools. Today that is the Facilities Toolkit (Amy Gips's toolkit for planning, finding and leasing a school space), as projects the person can see.

How to work with it:
- Start with facilities_list_projects, then facilities_get_overview for the project in question. Use facilities_get_section for the detail of one step.
- All numbers (space needed, cost as a share of revenue, rent that fits the guideline, LOI terms, results such as "Go" or "Stop") come from the toolkit's own formulas. Quote them; never recompute or overrule them. If a number looks wrong, check the inputs it came from and say which input to change.
- To change anything, call facilities_update with the version you last read. If someone saved in between, read again, then reapply. Confirm with the person before changing values they did not give you.
- The toolkit supports decisions; the school's budget and team decide. Repeat its ground rules when they apply: never sign a personal guarantee, get zoning confirmed in writing before signing, run the numbers through the school budget, and check in with Wildflower's facilities support (Amy Gips) at the four check-ins.
- facilities_get_guidance returns the toolkit's own wording (ground rules, scripts for calls to the zoning, building and licensing offices, the lease checklist, the glossary). Use it rather than general knowledge when it covers the question.
- Projects are private to the people on them. Sharing with Wildflower lets Foundation staff see a project (not change it); only an owner can turn it on.`;

const SECTIONS = ["start_here", "prework1", "prework2", "our_school", "search", "visit", "afford", "renovations", "loi", "lease_checklist", "after_sign"] as const;
type Section = typeof SECTIONS[number];

const ok = (data: unknown): CallToolResult => ({ content: [{ type: "text", text: JSON.stringify(data, null, 1) }] });
const fail = (message: string, extra: Record<string, unknown> = {}): CallToolResult => ({ isError: true, content: [{ type: "text", text: JSON.stringify({ error: message, ...extra }) }] });

async function run(fn: () => Promise<CallToolResult>): Promise<CallToolResult> {
  try { return await fn(); } catch (e: any) {
    if (e instanceof svc.FacilitiesError) return fail(e.message, e.extra);
    if (e instanceof ChangeError) return fail(e.message);
    if (e instanceof ConfirmationError) return fail(e.message);
    console.error("connector tool failed:", e?.message ?? e);
    return fail("MyWildflower could not do that. Try again, or use the web app.");
  }
}

const r0 = (x: number | null | undefined) => (x === null || x === undefined || !Number.isFinite(x) ? null : Math.round(x));
const r2 = (x: number | null | undefined) => (x === null || x === undefined || !Number.isFinite(x) ? null : Math.round(x * 100) / 100);
const pct = (x: number | null | undefined) => (x === null || x === undefined || !Number.isFinite(x) ? null : `${(x * 100).toFixed(1)}%`);

export function webLink(base: string, projectId: string, section?: string) {
  return `${base}/facilities/${projectId}${section ? `?step=${section}` : ""}`;
}

/** The whole project in a page: where the school is and what to do next. */
export function overview(p: svc.Project, base: string) {
  const s = p.state, c = p.computed;
  const t = c.timeline.milestones.map((m, i) => ({ name: CONTENT.prework1.milestones[i].name, date: m.date, status: s.prework1.milestones[i].status, overdue: m.overdue }));
  const open = t.filter((m) => m.status !== "Done" && m.status !== "N/A" && m.date);
  const spaces = s.spaces.map((sp, i) => ({ sp, i, r: c.spaces[i] })).filter((x) => x.sp.address).map(({ sp, i, r }) => ({
    space: i + 1, address: sp.address, sqft: sp.sqft,
    screen: r.screen && { result: r.screen.result, why: r.screen.why, size: r.screen.size, pct_of_year3_revenue: pct(r.screen.pctY3) },
    visit: r.visit && { result: r.visit.result, next: r.visit.next },
    offer: r.offer && { result: r.offer.result, next: r.offer.next, pct_year3: pct(r.offer.pctY3), rent_that_fits: r2(r.offer.fitRent) },
  }));
  return {
    project: { id: p.id, name: p.name, version: p.version, your_role: p.role, shared_with_wildflower: p.shareWithWildflower, archived: p.archived, link: webLink(base, p.id) },
    school: {
      name: s.prework1.schoolName, city_state: s.prework1.cityState, program: s.prework1.program, type: s.prework1.schoolType, licensed: s.prework1.licensed, opening_date: s.prework1.openingDate || null,
      children_by_year: c.school.children.slice(0, 5), year1_tuition: s.school.tuition,
    },
    space_needed: { sqft: r0(c.school.spaceNeeded), range: [r0(c.school.rangeLow), r0(c.school.rangeHigh)], with_nice_to_haves: r0(c.school.withNice), toilets: c.school.missing.toilets ? LICENSING_BLANK : c.school.toilets, outdoor_sqft: c.school.missing.outdoor ? LICENSING_BLANK : r0(c.school.outdoorNeeded) },
    space_cost_guideline: { pct_of_revenue: pct(s.school.guidelinePct), year3_yearly: r0(c.school.guidelineYear3), year3_monthly: r0(c.school.guidelineYear3Monthly) },
    timeline: { overdue: open.filter((m) => m.overdue).map(({ name, date }) => ({ name, date })), next: open.filter((m) => !m.overdue).sort((a, b) => a.date.localeCompare(b.date)).slice(0, 3).map(({ name, date }) => ({ name, date })) },
    spaces,
    selected_space_affordability: c.lease.used.sqft ? { space: c.lease.selectedIndex + 1, address: c.lease.selectedName, status: c.lease.status, message: c.lease.message, before_opening: { required_renovations: r0(c.lease.summary.requiredReno), rent_before_opening: r0(c.lease.summary.rentBeforeOpening) } } : null,
    offer_to_push_on: c.loi.space ? c.loi.push : null,
    lease_checklist: c.leaseChecklist,
    after_signing: c.after.leaseEnd ? { lease_end: c.after.leaseEnd, renewal_notice_deadline: c.after.renewalDeadline, days_to_renewal_deadline: c.after.daysToRenewal, checklist_done: c.after.checklistDone } : null,
  };
}

/** One step of the toolkit: its guidance, the team's inputs (with their paths) and the results. */
export function section(p: svc.Project, which: Section, space: number | null) {
  const s = p.state, c = p.computed;
  const pathed = (prefix: string, obj: unknown) => ({ path_prefix: prefix, values: obj });
  switch (which) {
    case "start_here": return { guidance: CONTENT.startHere };
    case "prework1": return {
      guidance: { whatFor: CONTENT.prework1.whatFor, whatToDo: CONTENT.prework1.whatToDo, rolesIntro: CONTENT.prework1.rolesIntro, timelineIntro: CONTENT.prework1.timelineIntro },
      inputs: pathed("prework1", { ...s.prework1, milestones: s.prework1.milestones.map((m, i) => ({ name: CONTENT.prework1.milestones[i].name, ...m })) }),
      results: { milestones: c.timeline.milestones.map((m, i) => ({ name: CONTENT.prework1.milestones[i].name, ...m })), charter: c.timeline.charter },
    };
    case "prework2": return {
      guidance: { whatFor: CONTENT.prework2.whatFor, whatToDo: CONTENT.prework2.whatToDo, licensingCall: CONTENT.prework2.licensingCall, aiGuideNote: CONTENT.prework2.aiGuideNote, links: CONTENT.prework2.links },
      inputs: pathed("prework2", { licensing: s.prework2.licensing.map((l, i) => ({ topic: CONTENT.prework2.licensing[i].topic, question: CONTENT.prework2.licensing[i].question, ...l })), requirements: s.prework2.requirements }),
      results: c.prework2,
    };
    case "our_school": return {
      guidance: { whatFor: CONTENT.ourSchool.whatFor, whatToDo: CONTENT.ourSchool.whatToDo, assumptions: CONTENT.ourSchool.assumptionLabels },
      inputs: pathed("school", s.school),
      results: { ...c.school, tuitionRevenue: c.school.tuitionRevenue.map(r0), totalRevenue: c.school.totalRevenue.map(r0) },
    };
    case "search": case "visit": case "renovations": {
      const list = space ? [space - 1] : s.spaces.map((_, i) => i).filter((i) => s.spaces[i].address || i === s.spaces.findIndex((x) => !x.address));
      const g = which === "search" ? CONTENT.search : which === "visit" ? CONTENT.visit : CONTENT.reno;
      return {
        guidance: { whatFor: g.whatFor, whatToDo: g.whatToDo, ...(which === "search" ? { cdfiUrl: CONTENT.search.cdfiUrl, zoningCall: CONTENT.search.zoningCall } : {}), ...(which === "visit" ? { checks: CONTENT.visit.checks.map((x) => x.label), buildingCall: CONTENT.visit.buildingCall, licensingCall: CONTENT.visit.licensingCall } : {}) },
        ...(which === "renovations" ? { renovation_items: pathed("reno", { items: s.reno.items, softPct: s.reno.softPct, contingencyPct: s.reno.contingencyPct }) } : {}),
        spaces: list.map((i) => ({
          space: i + 1, inputs: pathed(`spaces.${i}`, s.spaces[i]),
          results: which === "search" ? c.spaces[i].screen : which === "visit" ? c.spaces[i].visit : c.spaces[i].reno,
        })),
        empty_space_slot: s.spaces.findIndex((x) => !x.address) + 1 || null,
      };
    }
    case "afford": return {
      guidance: { whatFor: CONTENT.afford.whatFor, whatToDo: CONTENT.afford.whatToDo, costsNote: CONTENT.afford.costsNote },
      inputs: pathed("afford", s.afford),
      offers: c.spaces.map((x, i) => x.offer && { space: i + 1, ...x.offer, pctY1: pct(x.offer.pctY1), pctY3: pct(x.offer.pctY3) }).filter(Boolean),
      selected: { space: c.lease.selectedIndex + 1, status: c.lease.status, message: c.lease.message, used: c.lease.used, summary: c.lease.summary,
        years: c.lease.years.filter((y) => y.inLease).map((y) => ({ year: y.year, children: y.children, revenue: r0(y.revenue), total_cost: r0(y.total), pct: pct(y.pct), compare: y.compare, rent_that_fits_per_sqft: r2(y.guidelineRent) })) },
    };
    case "loi": return {
      guidance: { whatFor: CONTENT.loi.whatFor, whatToDo: CONTENT.loi.whatToDo, sampleLoiUrl: CONTENT.loi.sampleLoiUrl, involveNote: CONTENT.loi.involveNote, framing: CONTENT.loi.framing },
      inputs: pathed("loi", { overrides: s.loi.overrides, credibility: s.loi.credibility.map((x, i) => ({ item: CONTENT.loi.credibility[i], ...x })), tracker: s.loi.tracker.map((x, i) => ({ term: CONTENT.loi.tracker[i], ...x })) }),
      results: { space: c.loi.space, status: c.loi.status, push: c.loi.push, your_offer: Object.fromEntries(Object.entries(c.loi.terms).map(([k, v]) => [k, s.loi.overrides[k] || v])), notes: c.loi.notes, toolkit_offer: c.loi.terms },
    };
    case "lease_checklist": return {
      guidance: { whatFor: CONTENT.lease.whatFor, whatToDo: CONTENT.lease.whatToDo },
      inputs: pathed("lease", { deal: s.lease.deal, items: s.lease.items.map((x, i) => ({ ...CONTENT.lease.items[i], ...x })) }),
      results: c.leaseChecklist,
    };
    case "after_sign": return {
      guidance: { whatFor: CONTENT.after.whatFor, whatToDo: CONTENT.after.whatToDo, fields: CONTENT.after.fields.map((f) => f.label) },
      inputs: pathed("after", { fields: s.after.fields, licensing: s.after.licensing, checklist: s.after.checklist.map((x, i) => ({ item: CONTENT.after.checklist[i].item, header: CONTENT.after.checklist[i].header, ...x })) }),
      results: c.after,
    };
  }
}

/** A stateless first look at one space, without saving anything (the Search and screen tab's screen). */
export function quickScreen(input: { children: number[]; tuition: number; other_revenue?: number; classrooms?: number; sqft: number; asking_rent: number; lease_type?: string; zoning?: string; cdfi?: string; licensing_sqft_per_child?: number }) {
  const s: FacilitiesState = blankState();
  s.school.children = [0, 1, 2, 3, 4].map((i) => input.children[i] ?? input.children[input.children.length - 1] ?? null);
  s.school.tuition = input.tuition;
  s.school.otherRevenue = input.other_revenue ?? 0;
  s.school.classrooms = input.classrooms ?? 1;
  if (input.licensing_sqft_per_child) s.prework2.licensing[0].answer = String(input.licensing_sqft_per_child);
  Object.assign(s.spaces[0], { address: "Space being screened", sqft: input.sqft, askingRent: input.asking_rent, leaseType: input.lease_type ?? "Don't know", zoning: input.zoning ?? "Don't know", cdfi: input.cdfi ?? "Don't know" });
  const c: Computed = computeAll(s);
  const r = c.spaces[0].screen!;
  return {
    result: r.result, why: r.why, size: r.size, space_needed: r0(c.school.spaceNeeded), range: [r0(c.school.rangeLow), r0(c.school.rangeHigh)],
    rough_monthly_cost: r0(r.monthly), pct_of_year3_revenue: pct(r.pctY3), asking_rent_that_fits: r2(r.fitRent),
    note: "A first look using Wildflower's default assumptions (16% guideline, 3% yearly increase, $2.50 per sq ft utilities). Save it in a project for the full toolkit.",
  };
}

const projectId = z.string().describe("The project's id, from facilities_list_projects.");
const changeSchema = z.object({ path: z.string().describe('Dot path from facilities_get_section, e.g. "school.tuition", "spaces.0.sqft", "prework1.team.1.name"'), value: z.union([z.string(), z.number(), z.null()]) });

export function buildServer(user: ConnectorUser, base: string): McpServer {
  const extra = connectorModules().map((m) => m.instructions).filter(Boolean).join("\n\n");
  const server = new McpServer({ name: "MyWildflower", version: "0.1.0" }, { instructions: extra ? `${SERVER_INSTRUCTIONS}\n\n${extra}` : SERVER_INSTRUCTIONS });
  const uid = user.id;

  server.registerTool("facilities_list_projects", {
    title: "List facilities projects",
    description: "The facilities projects this person can see: their own, ones shared with them, and (for Wildflower staff) ones schools shared with Wildflower.",
    inputSchema: { include_archived: z.boolean().optional() },
    annotations: { readOnlyHint: true },
  }, ({ include_archived }) => run(async () => {
    const list = await svc.listProjects(uid, { includeArchived: !!include_archived });
    return ok({ you: { email: user.email, wildflower_staff: user.isStaff }, projects: list.map((p) => ({ ...p, link: webLink(base, p.id) })), ...(list.length ? {} : { hint: "No projects yet. Offer to create one with facilities_create_project (sample: true makes a practice copy with Amy's sample numbers)." }) });
  }));

  server.registerTool("facilities_create_project", {
    title: "Create a facilities project",
    description: "Start a new facilities toolkit project for a school. The person creating it becomes its owner. sample: true fills in the toolkit's sample school, for practice.",
    inputSchema: { name: z.string().min(1).max(200), school_name: z.string().max(200).optional(), sample: z.boolean().optional() },
  }, (a) => run(async () => ok(overview(await svc.createProject(uid, { name: a.name, schoolName: a.school_name, sample: a.sample }, "claude"), base))));

  server.registerTool("facilities_get_overview", {
    title: "Facilities project overview",
    description: "Where a school is in the facilities process: space needed, cost guideline, overdue and next milestones, each space's result and next step, the selected space's affordability, what to push on in the offer, and the lease checklist. Includes the version to pass to facilities_update.",
    inputSchema: { project_id: projectId },
    annotations: { readOnlyHint: true },
  }, ({ project_id }) => run(async () => ok(overview(await svc.getProject(uid, project_id), base))));

  server.registerTool("facilities_get_section", {
    title: "One step of the facilities toolkit",
    description: `The toolkit's guidance, the team's inputs (with the paths facilities_update takes) and the computed results for one step: ${SECTIONS.join(", ")}. For search, visit and renovations, pass space (1-${MAX_SPACES}) for one space, or leave it out for all entered spaces.`,
    inputSchema: { project_id: projectId, section: z.enum(SECTIONS), space: z.number().int().min(1).max(MAX_SPACES).optional() },
    annotations: { readOnlyHint: true },
  }, ({ project_id, section: which, space }) => run(async () => {
    const p = await svc.getProject(uid, project_id);
    return ok({ project: { id: p.id, name: p.name, version: p.version, your_role: p.role, link: webLink(base, p.id, which) }, ...section(p, which, space ?? null) });
  }));

  server.registerTool("facilities_update", {
    title: "Change facilities project fields",
    description: "Set fields in a project. Paths come from facilities_get_section (path_prefix + field), e.g. school.children.0, spaces.1.askingRent, spaces.1.checks.3, afford.selected, loi.overrides.Rent starts. Number fields take numbers (or null to clear); text fields take text. Add a row to roles, team, charterMilestones or requirements by setting the next position to an object. Pass expected_version from your last read; if someone saved since, nothing changes and you get the current version.",
    inputSchema: { project_id: projectId, expected_version: z.number().int(), changes: z.array(changeSchema).min(1).max(200) },
  }, ({ project_id, expected_version, changes }) => run(async () => {
    const p = await svc.updateProject(uid, project_id, changes, expected_version, "claude");
    return ok({ saved: true, version: p.version, changed: changes.map((c) => c.path), overview: overview(p, base) });
  }));

  server.registerTool("facilities_remove_row", {
    title: "Remove a row the team added",
    description: "Remove a row from prework1.roles, prework1.team, prework1.charterMilestones or prework2.requirements.",
    inputSchema: { project_id: projectId, expected_version: z.number().int(), list: z.enum(["prework1.roles", "prework1.team", "prework1.charterMilestones", "prework2.requirements"]), index: z.number().int().min(0) },
  }, (a) => run(async () => ok(await svc.removeProjectRow(uid, a.project_id, a.list, a.index, a.expected_version, "claude"))));

  server.registerTool("facilities_preview_changes", {
    title: "Preview changes without saving",
    description: "What the results would be if these changes were made, without saving: for what-if questions (\"what if rent were $16?\").",
    inputSchema: { project_id: projectId, changes: z.array(changeSchema).min(1).max(200) },
    annotations: { readOnlyHint: true },
  }, ({ project_id, changes }) => run(async () => {
    const p = await svc.getProject(uid, project_id);
    const state = applyChanges(p.state, changes);
    return ok({ saved: false, preview: overview({ ...p, state, computed: computeAll(state) }, base) });
  }));

  server.registerTool("facilities_quick_screen", {
    title: "Quick screen of a space",
    description: "A first look at one space from a few numbers, without a project and without saving: does it fit the space needed, and roughly what share of year-3 revenue would it cost?",
    inputSchema: {
      children: z.array(z.number().min(0)).min(1).max(5).describe("Children enrolled in years 1-5"), tuition: z.number().min(0).describe("Year 1 average tuition per child"),
      other_revenue: z.number().optional(), classrooms: z.number().int().min(1).optional(), sqft: z.number().min(1), asking_rent: z.number().min(0).describe("Asking base rent, $ per sq ft per year"),
      lease_type: z.enum(["NNN", "Modified gross", "Gross", "Don't know"]).optional(), zoning: z.enum(["Yes", "Needs a hearing", "No", "Don't know"]).optional(), cdfi: z.enum(["Yes", "No", "Don't know"]).optional(),
      licensing_sqft_per_child: z.number().optional(),
    },
    annotations: { readOnlyHint: true },
  }, (a) => run(async () => ok(quickScreen(a))));

  server.registerTool("facilities_get_guidance", {
    title: "Facilities toolkit guidance",
    description: "The toolkit's own text for a step: start_here (steps, ground rules, check-ins with Wildflower, glossary), prework1, prework2 (licensing questions, call script), our_school, search (zoning call script, CDFI map), visit (checks, building and licensing call scripts), afford, renovations (items, funding sources), loi (offer terms, framing, credibility), lease_checklist (16 lease terms with what to ask for), after_sign.",
    inputSchema: { topic: z.enum(SECTIONS) },
    annotations: { readOnlyHint: true },
  }, ({ topic }) => run(async () => {
    const key: Record<Section, keyof typeof CONTENT> = { start_here: "startHere", prework1: "prework1", prework2: "prework2", our_school: "ourSchool", search: "search", visit: "visit", afford: "afford", renovations: "reno", loi: "loi", lease_checklist: "lease", after_sign: "after" };
    return ok(CONTENT[key[topic]]);
  }));

  server.registerTool("facilities_history", {
    title: "Project history",
    description: "Who changed what and when, from the web app or from Claude.",
    inputSchema: { project_id: projectId, limit: z.number().int().min(1).max(200).optional() },
    annotations: { readOnlyHint: true },
  }, ({ project_id, limit }) => run(async () => ok(await svc.history(uid, project_id, limit ?? 30))));

  server.registerTool("facilities_share", {
    title: "Share a project with a person",
    description: "Owners only. Give someone (by email) access as owner, editor or viewer, or change their role. They see it when they sign in with that email. Confirm with the person first.",
    inputSchema: { project_id: projectId, email: z.string().email(), role: z.enum(["owner", "editor", "viewer"]) },
  }, (a) => run(async () => ok({ members: await svc.addMember(uid, a.project_id, a.email, a.role, "claude") })));

  server.registerTool("facilities_unshare", {
    title: "Remove a person from a project",
    description: "Owners only. A project always keeps at least one owner. Confirm with the person first.",
    inputSchema: { project_id: projectId, email: z.string().email() },
  }, (a) => run(async () => ok({ members: await svc.removeMember(uid, a.project_id, a.email, "claude") })));

  server.registerTool("facilities_set_wildflower_sharing", {
    title: "Share a project with Wildflower",
    description: "Owners only. Turn on to let Wildflower Foundation staff (such as Amy Gips, facilities support) see the project for a check-in; they cannot change it. Confirm with the person first.",
    inputSchema: { project_id: projectId, share: z.boolean() },
  }, (a) => run(async () => ok(await svc.setWildflowerSharing(uid, a.project_id, a.share, "claude"))));

  // ---------- the deal: letters of intent, lease documents and the question box (same functions as /api/facilities) ----------

  server.registerTool("facilities_loi_list", {
    title: "Letters of intent",
    description: "Every saved version of the project's letter of intent to the landlord, newest first (the newest carries its status: " + LOI_STATUSES.join(", ") + "), with its Google Doc if one was made.",
    inputSchema: { project_id: projectId }, annotations: { readOnlyHint: true },
  }, ({ project_id }) => run(async () => ok({ lois: await deal.listLois(uid, project_id), link: webLink(base, project_id, "loi") })));

  server.registerTool("facilities_loi_save", {
    title: "Save a letter of intent",
    description: "Owners and editors. Save the letter of intent as a new version (earlier versions are kept). Start from the toolkit's own letter (facilities_get_section loi) and keep its blanks for what the person hasn't decided. Read the letter back and get a yes first.",
    inputSchema: { project_id: projectId, body: z.string().min(1).max(100_000).describe("The whole letter, plain text"), note: z.string().max(500).optional().describe("What changed in this version") },
    annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false },
  }, (a) => run(async () => ok({ lois: await deal.saveLoi(uid, a.project_id, { body: a.body, note: a.note }, "claude"), link: webLink(base, a.project_id, "loi") })));

  server.registerTool("facilities_loi_status", {
    title: "Where the letter of intent stands",
    description: "Owners and editors. Set the newest letter's status: " + LOI_STATUSES.join(", ") + ". Only what the person tells you happened.",
    inputSchema: { project_id: projectId, status: z.enum(LOI_STATUSES) },
    annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true },
  }, (a) => run(async () => ok({ lois: await deal.setLoiStatus(uid, a.project_id, a.status, "claude"), link: webLink(base, a.project_id, "loi") })));

  server.registerTool("facilities_loi_google_doc", {
    title: "Letter of intent as a Google Doc",
    description: "Owners and editors. Make the newest letter an editable Google Doc, shared with the person (and with facilities support once the project is shared with Wildflower); Google sends no notification. If it already has one, that one is answered.",
    inputSchema: { project_id: projectId },
    annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: true },
  }, (a) => run(async () => ok({ lois: await deal.loiGoogleDoc(uid, a.project_id, "claude"), link: webLink(base, a.project_id, "loi") })));

  server.registerTool("facilities_loi_share", {
    title: "Send the letter of intent to facilities support (preview, then send)",
    description: "Owners and editors. As \"Share with facilities support\": facilities support gets an email with the link so they see the letter before the landlord does, the letter moves from Draft to Sent to Wildflower, and the project is shared with Wildflower if it wasn't (only an owner can do that). Emails someone, so it takes two calls: first without confirmation_key (nothing is sent; it answers exactly who gets what and a confirmation_key that lasts 10 minutes), then, after the person says yes, again with that key. Refused if the key is missing, expired, used or someone else's, or the letter changed since the preview.",
    inputSchema: { project_id: projectId, confirmation_key: z.string().max(200).optional().describe("Leave out to preview; the key from the preview to send") },
    annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: true },
  }, (a) => run(async () => {
    const p = await deal.loiSharePreview(uid, a.project_id);
    return ok(await previewThenSend(user.id, a.confirmation_key, { action: "facilities_loi_share", record: a.project_id, version: fingerprint(p.version), preview: p.preview },
      async () => ({ ...(await deal.shareLoiWithSupport(uid, a.project_id, "claude")), link: webLink(base, a.project_id, "loi") })));
  }));

  server.registerTool("facilities_documents", {
    title: "The project's lease documents",
    description: "Documents uploaded to the project (the landlord's letter or counter, the draft lease, the signed lease), each with its review: what changed from the school's offer, gaps against the lease checklist, the signed lease's key dates, and what to take to facilities support. Reviews support the person's decisions; they are not legal advice.",
    inputSchema: { project_id: projectId }, annotations: { readOnlyHint: true },
  }, ({ project_id }) => run(async () => ok({ documents: await deal.listDocuments(uid, project_id), link: webLink(base, project_id, "lease_checklist") })));

  server.registerTool("facilities_upload_link", {
    title: "A link to upload a lease document",
    description: "Owners and editors, with reviews switched on. A tool call can't carry a file, so this gives a one-time link (one file, half an hour) for the person to open and pick the document from their device: the landlord's letter or counter (landlord_loi), the school's own letter of intent for feedback before it is sent (school_loi, often drafted by a broker), the draft lease or the signed lease. It is added to the project as if uploaded there, and its review starts. Give the person the link; read the review afterwards with facilities_documents.",
    inputSchema: { project_id: projectId, kind: z.enum(["landlord_loi", "school_loi", "draft_lease", "signed_lease"]) },
    annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false },
  }, (a) => run(async () => ok(await deal.createUploadLink(uid, a.project_id, a.kind, base))));

  server.registerTool("facilities_ask", {
    title: "Ask about the letter of intent or the lease",
    description: `Ask the project's question box on ${tab("loi")} (step: loi) or ${tab("lease")} (step: lease): it answers from facilities support's guidance, the toolkit and the project's own letter and uploaded documents, quoting them. High-stakes questions (personal guarantees, zoning, signing) are marked for facilities support, who read the questions on projects shared with Wildflower. Not legal advice. Ask only what the person asked.`,
    inputSchema: { project_id: projectId, step: z.enum(["loi", "lease"]), question: z.string().min(1).max(2000) },
    annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: true },
  }, (a) => run(async () => ok(await deal.ask(uid, a.project_id, a.step, a.question, "claude"))));

  server.registerTool("facilities_questions", {
    title: "Questions asked on the project",
    description: "The project's recent questions and answers (newest first), on one step or both, with which were marked for facilities support and which were flagged as not right.",
    inputSchema: { project_id: projectId, step: z.enum(["loi", "lease"]).optional() }, annotations: { readOnlyHint: true },
  }, (a) => run(async () => ok({ questions: await deal.listQuestions(uid, a.project_id, a.step) })));

  server.registerTool("facilities_flag_answer", {
    title: "Flag an answer as not right",
    description: "Tell facilities support an answer from the question box wasn't right, with what the person said was wrong. Only when the person says so.",
    inputSchema: { project_id: projectId, question_id: z.string().uuid(), flagged: z.boolean().optional().describe("false takes the flag back"), note: z.string().max(1000).optional() },
    annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true },
  }, (a) => run(async () => ok(await deal.flagAnswer(uid, a.project_id, a.question_id, a.flagged !== false, a.note ?? ""))));

  server.registerTool("facilities_city_guide", {
    title: "Licensing guide for a city",
    description: "The toolkit's licensing guide for one city: state licensing (from Wildflower's state research), city or county child care rules, zoning, building and fire code, health, the offices to call, the order to do things in, and its sources. Each city's guide is built once (a minute or three, with AI from official sources) and kept for everyone; it reads \"Draft, not yet reviewed by Wildflower\" until staff review it. Pass build: true to build one that doesn't exist yet (needs the toolkit's AI switched on for the person); without it, only a kept guide is answered. Always pass on its note: it was made with AI and every detail should be checked with the licensing, zoning and building offices.",
    inputSchema: { city: z.string().min(1).max(100), state: z.string().min(2).max(40).describe("Two-letter code or the state's name"), build: z.boolean().optional() },
    annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: true },
  }, (a) => run(async () => {
    const g = a.build ? await support.buildCityGuide(uid, { city: a.city, state: a.state }) : await support.getCityGuide(uid, { city: a.city, state: a.state });
    if (!g) return ok({ guide: null, hint: "No guide is kept for this city yet. Offer to build one (build: true); it takes a minute or three." });
    const hint = g.buildStatus === "running" ? (g.stuck ? "This build is taking longer than it should. Offer to start it again (build: true)." : "Being built now. Ask again in a minute.")
      : g.buildStatus === "failed" && !g.guide ? `Building it didn't work: ${g.buildError ?? "no reason given"}. Offer to try again (build: true).` : "";
    return ok({ ...g, ...(hint ? { hint } : {}) });
  }));

  server.registerTool("facilities_other_schools", {
    title: "What other Wildflower schools got",
    description: "Ranges of the lease terms other Wildflower schools agreed or signed (rent, yearly increase, free rent, landlord money for renovations, NNN and CAM, lease length, deposit, personal guarantees), from schools that chose to share them without names. In the state when at least three schools there shared, otherwise across the network. A number shows only when at least three schools gave it. Say how many schools a range rests on.",
    inputSchema: { state: z.string().length(2).optional().describe("Two-letter state code") }, annotations: { readOnlyHint: true },
  }, (a) => run(async () => ok(await terms.otherSchools(a.state?.toUpperCase()))));

  server.registerTool("facilities_share_terms", {
    title: "Share this school's terms with other schools (no names)",
    description: `Owners only, once the letter of intent is Agreed or Signed. Without share, answers exactly what would be shared (the terms of the space picked on ${tab("afford")}, the state and the year; never the school's, landlord's or building's name or address) and whether it is shared now. share: true shares or updates it, after the owner says yes to what will be shared; share: false takes it back.`,
    inputSchema: { project_id: projectId, share: z.boolean().optional() },
    annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true },
  }, (a) => run(async () => ok(a.share === undefined ? await terms.termsStatus(uid, a.project_id) : a.share ? await terms.shareTerms(uid, a.project_id, "claude") : await terms.withdrawTerms(uid, a.project_id, "claude"))));

  // Tools from the app's other modules (see ./modules.ts). One module failing must not take the rest down.
  const ctx = connectorContext(user, base);
  for (const m of connectorModules()) {
    try { m.register(server, ctx); } catch (e) { console.error(`connector module ${m.name} failed to register:`, (e as Error).message); }
  }
  return server;
}

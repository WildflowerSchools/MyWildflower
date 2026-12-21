/**
 * More of MyWildflower's tools on the host's Claude connector (host.ts registers them with the rest):
 *  - administrators (users.is_admin, checked here on every call): beta switches for a person, inviting a new school,
 *    starting a checklist for a school, and the directory link to Field Guide;
 *  - a school's own people (the "may act for this school" check, api/access.ts, through schoolInFieldGuide): school
 *    facts, the staffing check and starting the school's board;
 *  - anyone signed in: the state rules and the provider cards (read only).
 * Each calls the same function as the site's route. Anything that emails other people goes through the two-step
 * preview and send of server/platform/confirm.ts: the first call answers who gets what and a confirmation key, the
 * second needs the key.
 */
import { z } from "zod";
import { fingerprint, previewThenSend } from "../platform/confirm";
import { fieldGuide } from "../platform/fieldguide";
import { getCard, loadEntries, STATES, TOPICS } from "../platform/statecards/service";
import { GROUPS, currentServices, lastCheckedYear, loadProviders, providerGroups, type Provider } from "../platform/providers/service";
import { connector, connectorActions, CreateError, mailError, createWorkflowForSchool, inviteSchool, newWorkflowMail, setFeatureFor, ssjInviteMail, type Mail, type MwOptions } from "./api";
import { transaction } from "./api/records";

type Me = connector.Me;
type Tool = <A>(name: string, title: string, description: string, inputSchema: Record<string, z.ZodTypeAny>, run: (me: Me, args: A) => Promise<unknown>, annotations?: Record<string, boolean>) => void;

export interface MoreToolsEnv {
  tool: Tool;
  readOnly: Record<string, boolean>;
  change: Record<string, boolean>;
  opts: MwOptions;
  /** The connector's person: the app user id (confirmation keys are bound to it) and their sign-in address. */
  ctx: { user: { id: string; email: string } };
  site: (path: string) => string;
}

const ConnectorError = connector.ConnectorError;
const SOURCE = "MyWildflower (through Claude)";
const day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "a date like 2027-01-21");
const sendNote = "Emails other people, so it takes two calls: first without confirmation_key (nothing is sent; it answers exactly who gets what and a confirmation_key that lasts 10 minutes), then, after the person says yes, again with the same arguments and that key.";
const keyField = { confirmation_key: z.string().max(200).optional().describe("Leave out to preview. Give the key from the preview to send, only after the person said yes.") };

/** Only MyWildflower administrators (users.is_admin), checked on the server for every call. */
function mustBeAdmin(me: Me) {
  if (!me.isAdmin) throw new ConnectorError("Only MyWildflower administrators can do this. Nothing was changed.");
}

/** A mail as the preview shows it: who gets it and what it says, with one-time sign-in links masked (they change each time). */
const shown = (m: Mail) => ({
  to: m.to, cc: m.cc?.length ? m.cc : undefined, bcc: m.bcc || undefined, subject: m.subject,
  text: m.text.replace(/\/token\?token=[^\s)"'<]+/g, "/token?token=[one-time sign-in link]"),
});

/** The two-letter code for a state written either way ("MN" or "Minnesota"). */
function stateCode(v: unknown): string | null {
  const s = String(v ?? "").trim();
  if (!s) return null;
  if (STATES[s.toUpperCase()]) return s.toUpperCase();
  const hit = Object.entries(STATES).find(([, name]) => name.toLowerCase() === s.toLowerCase());
  return hit ? hit[0] : null;
}

export function registerMoreTools(env: MoreToolsEnv): void {
  const { tool, readOnly, change, opts, ctx, site } = env;
  // Changes that send email or start things: not repeatable by accident (the key is used up), never a deletion.
  const sends = { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: true };
  const userEmail = async (me: Me) => String((await opts.pool.query("SELECT email FROM users WHERE id = $1", [me.userId])).rows[0]?.email ?? "");

  // ---------------------------------------------------------------- administrators

  tool<{ feature: string; email: string; on: boolean }>(
    "mywildflower_admin_set_feature",
    "Admin: turn a beta switch on or off for a person",
    "MyWildflower administrators only. Put a person on a beta switch's list (on) or take them off it (off), by the address they sign in with, as Admin > Beta access does. Switches include library, board and facilities_ai. Answers every switch with who has it. Read back the switch, the person and on or off, and get a yes first. Switching a feature on for everyone stays in the web app.",
    {
      feature: z.string().min(1).max(60).describe("The switch's key, for example library or board"),
      email: z.string().email(),
      on: z.boolean().describe("true puts them on the list, false takes them off"),
    },
    async (me, a) => {
      mustBeAdmin(me);
      const r = await setFeatureFor(opts.pool, a.feature, a.email, a.on, me.userId);
      return { changed: { feature: a.feature, email: a.email.toLowerCase(), on: a.on }, flags: r.flags, link: site("/admin/beta-access") };
    },
    change,
  );

  type InviteArgs = { ops_guide_id: string; rgl_id: string; journey_definition_id: number; founders: { email: string; first_name?: string; last_name?: string }[]; fg_school_id?: string; confirmation_key?: string };
  tool<InviteArgs>(
    "mywildflower_admin_invite_school",
    "Admin: invite a new emerging school",
    `MyWildflower administrators only. Start a new emerging school as Admin > Invite a school does: its founders (emerging teacher leaders), its startup team with the Operations Guide and Regional Growth Lead, its School Startup Journey, and a welcome email to each founder (copied to the Operations Guide and Wildflower support). On sending, the school is found in Field Guide (a not-yet-open school the founders already lead there; a founder of an open school gets a new one) or added to it, and linked; if the founders lead more than one school there, it says which, and you invite again with fg_school_id. ${sendNote}`,
    {
      ops_guide_id: z.string().max(80).describe("The Operations Guide's person id (mywildflower_find_person)"),
      rgl_id: z.string().max(80).describe("The Regional Growth Lead's person id"),
      journey_definition_id: z.number().int().positive().describe("The published, latest School Startup Journey definition's id"),
      founders: z.array(z.object({ email: z.string().email(), first_name: z.string().max(100).optional(), last_name: z.string().max(100).optional() })).min(1).max(6),
      fg_school_id: z.string().uuid().optional().describe("Only when Field Guide said the founders lead more than one school: the Field Guide school to link"),
      ...keyField,
    },
    async (me, a) => {
      mustBeAdmin(me);
      const params = {
        ops_guide_id: a.ops_guide_id, rgl_id: a.rgl_id, workflow_id: a.journey_definition_id,
        etl_people_params: a.founders.map((f) => ({ email: f.email.trim().toLowerCase(), first_name: f.first_name, last_name: f.last_name })),
        ...(a.fg_school_id ? { fg_school_id: a.fg_school_id } : {}),
      };
      const actingFor = (await userEmail(me)) || undefined;
      const appName = opts.appName ?? "My Wildflower";
      // The preview runs the invitation itself in a transaction that is rolled back, so it shows exactly the school
      // and the emails that sending would make, and refuses what sending would refuse.
      const dryRun = new Error("preview only");
      let preview: Record<string, unknown> | null = null;
      try {
        await transaction(opts, async (db) => {
          // The preview leaves Field Guide alone: it is rolled back, and Field Guide's school would not be.
          const inv = await inviteSchool(db, opts, params, { preview: true });
          preview = {
            school: { name: inv.school.name, status: inv.school.status },
            emails: inv.users.map(({ user, person }) => shown(ssjInviteMail(user, person as never, inv.opsGuideUser.email, opts.frontendUrl, appName))),
          };
          throw dryRun;
        });
      } catch (err) {
        if (err !== dryRun) throw err instanceof CreateError ? new ConnectorError(`MyWildflower refused this: ${err.message}. Nothing was changed.`) : err;
      }
      return previewThenSend(ctx.user.id, a.confirmation_key, { action: "mywildflower_admin_invite_school", record: `new-school:${fingerprint(params)}`, version: fingerprint(preview), preview: preview! }, async () => {
        let inv;
        try {
          inv = await transaction(opts, (db) => inviteSchool(db, opts, params, { actingFor }));
        } catch (err) {
          if (err instanceof CreateError) throw new ConnectorError(`MyWildflower refused this: ${err.message}. Nothing was changed.`);
          throw err;
        }
        const sent: string[] = [];
        const notSent: string[] = [];
        for (const { user, person } of inv.users) {
          try {
            await opts.sendMail({ ...ssjInviteMail(user, person as never, inv.opsGuideUser.email, opts.frontendUrl, appName), schoolId: inv.school.id });
            sent.push(user.email);
          } catch (err) {
            notSent.push(user.email);
            console.error("[mw] invite mail failed", user.email, mailError(err));
          }
        }
        const fgs = inv.fieldGuide;
        return {
          school: { id: inv.school.external_identifier, name: inv.school.name }, emailed: sent,
          ...(notSent.length ? { emailFailed: notSent, warning: `The invite email did not go out to ${notSent.join(", ")}. The school was added; resend the invitation from the school's page.` } : {}), link: site(`/school/${inv.school.external_identifier}`),
          fieldGuide: fgs
            ? { schoolId: fgs.school.id, name: fgs.school.name, added: fgs.created, supportNotFound: fgs.supports.filter((x) => !x.added).map((x) => `${x.type}: ${x.email}`) }
            : null,
        };
      });
    },
    sends,
  );

  tool<{ school_id: string; checklist_definition_id: number; confirmation_key?: string }>(
    "mywildflower_admin_start_checklist",
    "Admin: start a checklist for a school",
    `MyWildflower administrators only. Give an existing school a new checklist from a definition (for example the open school checklist), as the admin page does, and email the school's current teacher leaders that it is there (copied to Wildflower support). Editing checklist and journey definitions stays in the web app. ${sendNote}`,
    {
      school_id: z.string().max(80).describe("The school's id (mywildflower_find_school)"),
      checklist_definition_id: z.number().int().positive().describe("The checklist definition's id"),
      ...keyField,
    },
    async (me, a) => {
      mustBeAdmin(me);
      const appName = opts.appName ?? "My Wildflower";
      const dryRun = new Error("preview only");
      let preview: Record<string, unknown> | null = null;
      try {
        await transaction(opts, async (db) => {
          const made = await createWorkflowForSchool(db, opts, a.checklist_definition_id, a.school_id);
          const def = (await db.query("SELECT name FROM workflow_definition_workflows WHERE id = $1", [a.checklist_definition_id])).rows[0];
          preview = {
            school: { id: made.school.external_identifier, name: made.school.name }, checklist: def?.name ?? null,
            emails: made.partners.length ? [shown(newWorkflowMail(made.partners as never, opts.frontendUrl, appName))] : [],
            note: made.partners.length ? undefined : "The school has no current teacher leaders, so nobody is emailed.",
          };
          throw dryRun;
        });
      } catch (err) {
        if (err !== dryRun) throw err instanceof CreateError ? new ConnectorError(`MyWildflower refused this: ${err.message}. Nothing was changed.`) : err;
      }
      return previewThenSend(ctx.user.id, a.confirmation_key, { action: "mywildflower_admin_start_checklist", record: `${a.school_id}:${a.checklist_definition_id}`, version: fingerprint(preview), preview: preview! }, async () => {
        let made;
        try {
          made = await transaction(opts, (db) => createWorkflowForSchool(db, opts, a.checklist_definition_id, a.school_id));
        } catch (err) {
          if (err instanceof CreateError) throw new ConnectorError(`MyWildflower refused this: ${err.message}. Nothing was changed.`);
          throw err;
        }
        if (made.partners.length) await opts.sendMail(newWorkflowMail(made.partners as never, opts.frontendUrl, appName)).catch((err) => console.error("[mw] mail failed", err));
        return { checklist: { id: made.workflow.external_identifier }, school: { id: made.school.external_identifier, name: made.school.name }, emailed: made.partners.map((p: any) => p.email), link: site(`/school/${made.school.external_identifier}`) };
      });
    },
    sends,
  );

  tool<{ action: "status" | "link" | "refresh" | "send"; dry_run?: boolean; full?: boolean }>(
    "mywildflower_admin_directory_sync",
    "Admin: the directory's link to Field Guide",
    "MyWildflower administrators only. The directory (people and schools) is linked to Field Guide and refreshed from it, as Admin > Directory sync does. status: counts linked, edits waiting for Field Guide, the last runs and any run going now. link: match people and schools to Field Guide. refresh: copy Field Guide's directory in. send: send waiting directory edits to Field Guide. link and refresh are dry runs (report only) unless dry_run is false; read the report back and get a yes before a real run. A run goes on in the background: call status to follow it.",
    {
      action: z.enum(["status", "link", "refresh", "send"]),
      dry_run: z.boolean().optional().describe("link and refresh: false makes the changes (default true, report only)"),
      full: z.boolean().optional().describe("refresh: read everything, not only what changed since the last run"),
    },
    async (me, a) => {
      mustBeAdmin(me);
      const dir = await import("../platform/directory/index");
      if (a.action === "status") return { ...(await dir.directoryStatus()), link: site("/admin/directory-sync") };
      try {
        const job = dir.startDirectoryJob({ action: a.action, dryRun: a.dry_run !== false, full: a.full === true });
        return { started: job, note: "The run goes on in the background. Call again with action status to see how it went." };
      } catch (err) {
        if (err instanceof dir.DirectoryJobError) throw new ConnectorError(err.message);
        throw err;
      }
    },
    { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: true },
  );

  // ---------------------------------------------------------------- the school's facts in Field Guide

  const schoolFor = (me: Me, id: string) => connectorActions.schoolInFieldGuide(opts, me, id);
  tool<{ school_id: string; history?: boolean; keys?: string[] }>(
    "mywildflower_get_school_facts",
    "My school's facts",
    "The school's facts Field Guide keeps (startup facts such as advice process dates and licensing, filings, the board's adopted plan, and the rest), each with the value in force (decided or ratified by the board, from when, and its source) and any working value still being worked out. Field Guide shows them to the school's current teacher leaders.",
    {
      school_id: z.string().describe("The school's id, from mywildflower_my_schools"),
      history: z.boolean().optional().describe("Also earlier values, newest first"),
      keys: z.array(z.string().max(80)).max(80).optional().describe("Only these facts"),
    },
    async (me, a) => {
      const s = await schoolFor(me, a.school_id);
      const got = await fieldGuide<any>("GET", `/schools/${s.fgSchoolId}/facts${a.history ? "?history=1" : ""}`, { actingFor: s.email });
      const want = a.keys?.length ? new Set(a.keys) : null;
      const facts = want && got && typeof got === "object" && got.facts
        ? Array.isArray(got.facts) ? got.facts.filter((f: any) => want.has(f?.key)) : Object.fromEntries(Object.entries(got.facts).filter(([k]) => want.has(k)))
        : got?.facts ?? got;
      return { school: { id: s.ext, name: s.name }, facts, link: site(`/school/${s.ext}`) };
    },
  );
  tool<{ school_id: string; facts: Record<string, unknown>; note?: string }>(
    "mywildflower_save_school_facts",
    "Save working values of my school's facts",
    "Save working values (still being worked out, not yet decided) for some of the school's facts in Field Guide. A value equal to the one in force drops the working value; null proposes removing a fact in force. Read the facts and values back and get a yes first. Only the school's current teacher leaders; facts Wildflower staff keep (such as the confirmed school name) are refused. Deciding is mywildflower_decide_school_facts; the board's ratification happens in a board meeting in the app.",
    {
      school_id: z.string(),
      facts: z.record(z.string(), z.unknown()).describe("Fact key to its new working value (1 to 80 facts), keys as mywildflower_get_school_facts names them"),
      note: z.string().max(500).optional(),
    },
    async (me, a) => {
      const n = Object.keys(a.facts ?? {}).length;
      if (n < 1 || n > 80) throw new ConnectorError("Give between 1 and 80 facts.");
      const s = await schoolFor(me, a.school_id);
      const r = await fieldGuide("PUT", `/schools/${s.fgSchoolId}/facts`, { body: { facts: a.facts, source: a.note ? `${SOURCE}: ${a.note}` : SOURCE }, actingFor: s.email });
      return { ...(r as object), school: { id: s.ext, name: s.name }, link: site(`/school/${s.ext}`) };
    },
    change,
  );
  tool<{ school_id: string; keys: string[]; effective_from?: string; note?: string }>(
    "mywildflower_decide_school_facts",
    "Decide my school's facts",
    "Settle working values as decided: they come into force from effective_from (default today) and the values they replace end the day before. Name each fact to decide; only when the person tells you the school has decided them (for example at the end of an advice process), after reading back the facts and values and getting a yes. Only the school's current teacher leaders. The board's ratification and what the board adopts are recorded in a board meeting in the app, never here.",
    {
      school_id: z.string(),
      keys: z.array(z.string().max(80)).min(1).max(80).describe("The facts to decide, by key"),
      effective_from: day.optional(),
      note: z.string().max(500).optional(),
    },
    async (me, a) => {
      const s = await schoolFor(me, a.school_id);
      const r = await fieldGuide("POST", `/schools/${s.fgSchoolId}/facts/settle`, {
        body: { status: "decided", keys: a.keys, source: SOURCE, ...(a.effective_from ? { effectiveFrom: a.effective_from } : {}), ...(a.note ? { note: a.note } : {}) },
        actingFor: s.email,
      });
      return { ...(r as object), school: { id: s.ext, name: s.name }, link: site(`/school/${s.ext}`) };
    },
    change,
  );

  // ---------------------------------------------------------------- staffing check

  tool<{ school_id: string; state?: string; on?: string; staff?: { person_id: string; role: "director" | "lead_teacher" | "assistant_teacher" | "aide" }[] }>(
    "mywildflower_staffing_check",
    "Staffing check",
    "Who at the school qualifies for which classroom role under the state's child care staffing rules (Field Guide reads each person's qualifications): for each person, whether they qualify, the option they meet or the closest one with what is missing, certificates expired or expiring within 60 days, and first aid and CPR. Without staff, answers the school's current people and the state's rules (age groups, ratios, the ways to qualify for each role), so you can ask which role to check each person for. Only people at this school can be checked.",
    {
      school_id: z.string(),
      state: z.string().max(30).optional().describe("Two letters; defaults to the school's state"),
      on: day.optional().describe("Check as of this day (default today)"),
      staff: z.array(z.object({ person_id: z.string().max(80).describe("Field Guide person id, from the school's people"), role: z.enum(["director", "lead_teacher", "assistant_teacher", "aide"]) })).max(60).optional(),
    },
    async (me, a) => {
      const s = await schoolFor(me, a.school_id);
      const addr = (await opts.pool.query("SELECT state FROM addresses WHERE addressable_type = 'School' AND addressable_id = $1 AND deleted_at IS NULL ORDER BY id LIMIT 1", [s.id])).rows[0];
      const state = stateCode(a.state ?? addr?.state);
      if (!state) throw new ConnectorError("Which state's rules? The school has no state on record; give state as two letters.");
      const people = await fieldGuide<any>("GET", `/schools/${s.fgSchoolId}/staff`, { actingFor: s.email });
      const list: any[] = Array.isArray(people) ? people : people?.staff ?? people?.people ?? [];
      if (!a.staff?.length) {
        const rules = await fieldGuide<any>("GET", `/staffing-rules/${state}`);
        return { school: { id: s.ext, name: s.name }, state, people: list, rules, note: "Say which role to check each person for (director, lead_teacher, assistant_teacher or aide), then call again with staff." };
      }
      const here = new Set(list.map((p) => String(p?.personId ?? "")));
      const strangers = a.staff.filter((x) => !here.has(x.person_id));
      if (strangers.length) throw new ConnectorError(`Only people at this school can be checked; these are not among its current people: ${strangers.map((x) => x.person_id).join(", ")}.`);
      const result = await fieldGuide("POST", "/staffing-check", { body: { state, ...(a.on ? { on: a.on } : {}), staff: a.staff.map((x) => ({ personId: x.person_id, role: x.role })) }, actingFor: s.email });
      return { school: { id: s.ext, name: s.name }, state, result, note: "Field Guide reads the qualifications people reported (and staff checked). Licensing decides in the end; the state rules tool has the sources." };
    },
  );

  // ---------------------------------------------------------------- state rules (read only)

  const RULE_TOPICS = { ...Object.fromEntries(Object.entries(TOPICS).map(([k, t]) => [k, { collection: t.collection, title: t.title, description: t.description }])),
    child_care_staffing: { collection: "child_care_staffing", title: "Child care staffing", description: "Who may hold each classroom role (director, lead teacher, assistant teacher, aide) under the state's licensing rules, with the age groups and ratios, read into numbers." } };
  tool<{ state?: string; topic?: string }>(
    "mywildflower_state_rules",
    "What a state requires",
    `A state's rules as Wildflower keeps them in Field Guide's State policy research, with their sources and when they were checked: ${Object.entries(RULE_TOPICS).map(([k, t]) => `${k} (${t.title})`).join("; ")}. Card topics add what Wildflower teacher leaders learned and a paperwork checklist. With no topic, lists the topics; with no state, the states. Read only. Quote it and give its sources; when it does not cover the question, say so, and point to Wildflower staff or the person's Operations Guide.`,
    {
      state: z.string().max(30).optional().describe("Two letters or the state's name"),
      topic: z.enum(Object.keys(RULE_TOPICS) as [string, ...string[]]).optional(),
    },
    async (_me, a) => {
      const topics = Object.entries(RULE_TOPICS).map(([key, t]) => ({ key, title: t.title, description: t.description, fieldGuideCollection: t.collection }));
      if (!a.topic || !a.state) return { topics, states: a.state ? undefined : STATES, note: "Give a topic and a state." };
      const state = stateCode(a.state);
      if (!state) throw new ConnectorError("No such state. Give two letters, for example MN.");
      if (a.topic === "child_care_staffing") {
        const [rules, entries] = await Promise.all([fieldGuide<any>("GET", `/staffing-rules/${state}`), loadEntries("child_care_staffing", state).catch(() => null)]);
        return {
          topic: a.topic, state, rules,
          sources: entries?.entries.flatMap((e: any) => (e?.data?.Sources ? [String(e.data.Sources)] : [])) ?? [],
          checked: entries?.entries.map((e: any) => e.updatedAt).filter(Boolean) ?? [],
          note: rules?.entry === null ? "Field Guide has no staffing rules for this state yet." : undefined,
        };
      }
      try {
        const card = await getCard(a.topic, state);
        return { topic: a.topic, state, card, link: site(`/library/state/${state}/${a.topic}`) };
      } catch (err: any) {
        if (err?.status === 404) throw new ConnectorError(err.message);
        throw err;
      }
    },
  );

  // ---------------------------------------------------------------- providers (read only)

  tool<{ query?: string; group?: string; state?: string; limit?: number }>(
    "mywildflower_find_providers",
    "Find coaches, consultants and vendors",
    `Coaches, consultants, trainers and vendors schools can turn to, from the provider cards Field Guide keeps: what each offers, how to engage them, rates and any Wildflower discount, where they work, and when the information was last checked. Groups: ${Object.entries(GROUPS).map(([k, g]) => `${k} (${g.title})`).join("; ")}. Read only; Wildflower lists them, it does not endorse or contract them.`,
    {
      query: z.string().max(200).optional().describe("Words to look for: a name, a service such as payroll or coaching, a language"),
      group: z.enum(Object.keys(GROUPS) as [string, ...string[]]).optional(),
      state: z.string().max(30).optional().describe("Those who serve this state first"),
      limit: z.number().int().min(1).max(25).optional(),
    },
    async (_me, a) => {
      const got = await loadProviders();
      const words = String(a.query ?? "").toLowerCase().split(/\s+/).filter(Boolean);
      const text = (p: Provider) => [p.name, p.headline, p.about, p.howToEngage, p.basedIn, ...(p.languages ?? []), ...currentServices(p).flatMap((s) => [s.service, s.label, s.detail ?? ""])].join(" ").toLowerCase();
      const state = a.state ? stateCode(a.state) : null;
      let list = got.providers.filter((p) => (!a.group || providerGroups(p).includes(a.group)) && words.every((w) => text(p).includes(w)));
      if (state) list = [...list.filter((p) => !p.servesStates.length || p.servesStates.includes(state)), ...list.filter((p) => p.servesStates.length && !p.servesStates.includes(state))];
      const limit = a.limit ?? 10;
      return {
        total: list.length,
        providers: list.slice(0, limit).map((p) => ({
          id: p.id, name: p.name, kind: p.kind, headline: p.headline, groups: providerGroups(p), services: currentServices(p).map((s) => s.label),
          about: p.about, howToEngage: p.howToEngage, website: p.website, contactEmail: p.contactEmail, contactPhone: p.contactPhone,
          basedIn: p.basedIn, servesStates: p.servesStates, delivery: p.delivery, languages: p.languages, rates: p.rates,
          wildflowerDiscount: p.wildflowerDiscount, networkPartner: p.networkPartner || undefined,
          lastChecked: p.lastCheckedOn ?? p.infoAsOf, oldInformation: lastCheckedYear(p) ? `Last checked in ${lastCheckedYear(p)}; confirm details with them.` : undefined,
          link: site(`/library/provider/${p.id}`),
        })),
        stale: got.stale || undefined,
      };
    },
  );

  // ---------------------------------------------------------------- the school's board

  tool<{ school_id: string; name?: string }>(
    "board_create",
    "Start my school's board",
    "Start the board tool for one of the person's schools (a teacher leader or on its startup team, or Wildflower staff), linked to the school in Field Guide as the web app does: the school's details, its teacher leaders and current board members come from Field Guide (nobody is emailed), and the person becomes the board's first manager. If the school already has a board, it is answered instead of a second. Needs the board tool switched on for the person. Read back the school and get a yes first. Then add people with board_member_add and invite them with board_member_invite.",
    {
      school_id: z.string().describe("The school's id, from mywildflower_my_schools"),
      name: z.string().max(200).optional().describe("The board's name (default: the school's name)"),
    },
    async (me, a) => {
      const s = await schoolFor(me, a.school_id);
      const board = await import("../platform/board/service");
      const { asSystem } = await import("../platform/db");
      const [existing] = await asSystem((q) => q<{ id: string }>("SELECT id FROM board_boards WHERE fg_school_id = $1 AND archived_at IS NULL ORDER BY created_at LIMIT 1", [s.fgSchoolId]));
      if (existing) {
        const mine = (await board.listBoards(ctx.user.id)).boards.find((b: any) => b.id === existing.id);
        if (!mine) throw new ConnectorError("This school already has a board in MyWildflower. Ask one of its managers to add you; nothing was changed.");
        return { created: false, note: "The school already has this board; nothing was changed.", board: { id: mine.id, name: mine.name, role: mine.role }, link: site(`/board/${mine.id}`) };
      }
      const actor = { userId: ctx.user.id, email: ctx.user.email || (await userEmail(me)), name: me.name, source: "claude" as const };
      try {
        const home: any = await board.createBoard(actor, { name: a.name || s.name, schoolName: s.name, fgSchoolId: s.fgSchoolId });
        const id = home?.board?.id ?? home?.id;
        return { created: true, board: { id, name: home?.board?.name ?? a.name ?? s.name }, people: home?.members?.map?.((m: any) => ({ id: m.id, name: m.name, email: m.email, kind: m.kind, status: m.status })), link: site(`/board/${id}`) };
      } catch (err) {
        if (err instanceof board.BoardError) throw new ConnectorError(`MyWildflower refused this: ${err.message}`);
        throw err;
      }
    },
    { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: true },
  );
}

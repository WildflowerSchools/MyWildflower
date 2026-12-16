/**
 * Changes an assistant connector may make for the signed-in person, and "what to do next". Every change goes through
 * the same function the site's REST route uses (workflow/service.ts, directory.ts), so the same rules apply: the
 * person must be someone who may act for the school (access.ts), a milestone that waits on earlier ones refuses
 * completion (409 waiting_on), and the protected email rules hold. Each answers the changed record and a link to its page.
 *
 * The connector's instructions ask Claude to read back what it will change and get a yes first; nothing here relies on
 * that. The server refuses whatever the rules refuse.
 */
import { mayActForSchool, NOT_YOUR_SCHOOL } from "./access";
import { ConnectorError, day, describeWorkflow, myWorkflows, processesOf, rows, site, statusOf, workflowFor, type Me } from "./connector";
import { Refused, updatePersonAs, updateSchoolAs } from "./directory";
import { newCtx, type Row } from "./jsonapi";
import type { MwOptions, UserRow } from "./types";
import { NotAllowed, waitingOn } from "./workflow/actions";
import { FINISHED, T } from "./workflow/data";
import * as data from "./workflow/data";
import * as service from "./workflow/service";

/** Resources the Library holds for some links (a step's documents), by link. Given by the host when the Library is on for the person. */
export type LibraryLinks = (urls: string[]) => Promise<Record<string, { id: string; title: string; link: string }>>;

async function userRow(opts: MwOptions, me: Me): Promise<UserRow> {
  const [u] = await rows(opts, "SELECT * FROM users WHERE id = $1 AND deleted_at IS NULL", [me.userId]);
  if (!u) throw new ConnectorError("This MyWildflower account could not be found.");
  return u as UserRow;
}

/** The page of a milestone on the site, as the site's own links build it. */
export function milestoneLink(opts: MwOptions, m: Row): string {
  if (!m.school_ext) return site(opts, "/your-schools");
  if (m.recurring === true) {
    const due = day(m.due_date);
    return site(opts, due
      ? `/school/${m.school_ext}/open-school/${m.wf_ext}/checklist/${Number(due.slice(0, 4))}/${Number(due.slice(5, 7))}/${m.process_ext}`
      : `/school/${m.school_ext}/open-school/${m.wf_ext}`);
  }
  return site(opts, m.phase ? `/school/${m.school_ext}/ssj/${m.wf_ext}/${String(m.phase).toLowerCase()}/${m.process_ext}` : `/school/${m.school_ext}/ssj/${m.wf_ext}/milestones`);
}

const MILESTONE_SQL = `SELECT p.id AS process_id, p.external_identifier AS process_ext, p.title AS process_title, p.due_date, p.completion_status,
       p.dependency_cache, p.steps_count, p.completed_steps_count, w.external_identifier AS wf_ext, d.recurring,
       sc.external_identifier AS school_ext, sc.name AS school_name,
       (SELECT t.name FROM taggings tg JOIN tags t ON t.id = tg.tag_id
         WHERE tg.taggable_type = '${T.process}' AND tg.taggable_id = p.id AND tg.context = 'phase' ORDER BY tg.id LIMIT 1) AS phase
  FROM workflow_instance_processes p
  JOIN workflow_instance_workflows w ON w.id = p.workflow_id
  LEFT JOIN workflow_definition_workflows d ON d.id = w.definition_id
  LEFT JOIN schools sc ON sc.deleted_at IS NULL AND (sc.id = w.school_id OR sc.workflow_id = w.id)`;

/** A step's documents as the site shows them (its own, else those of the step it was made from), with Library matches. */
async function documentsView(ctx: ReturnType<typeof newCtx>, step: Row, library: Record<string, { id: string; title: string; link: string }>) {
  const docs = await data.documentsOf(ctx, step);
  return docs.map((d) => ({
    title: d.title ?? null,
    link: d.link ?? null,
    inLibrary: d.link && library[d.link] ? library[d.link] : undefined,
  }));
}

/** One step as it stands, for the person: done or not, the decision's options, who is on it, its documents and page. */
async function stepView(opts: MwOptions, me: Me, stepExt: string, library?: LibraryLinks) {
  const ctx = newCtx(opts, { personId: me.personId });
  const step = await data.stepByExt(ctx, stepExt);
  if (!step) throw new ConnectorError("No step with that id.");
  await data.preloadSteps(ctx, [step]);
  const [m] = await rows(opts, `${MILESTONE_SQL} WHERE p.id = $1`, [step.process_id]);
  const assignments = await data.assignmentsOf(ctx, step);
  const people = assignments.length
    ? await rows(opts, "SELECT id, external_identifier, first_name, last_name FROM people WHERE id = ANY($1)", [assignments.map((a) => a.assignee_id)])
    : [];
  const byId = new Map(people.map((p) => [p.id, p]));
  const options = await data.decisionOptionsOf(ctx, step);
  const mine = assignments.filter((a) => a.assignee_id === me.personId);
  const done = step.completion_type === "each_person" ? mine.some((a) => a.completed_at != null) : step.completed === true;
  const chosen = assignments.find((a) => a.completed_at != null && a.selected_option_id != null);
  const docs = await data.documentsOf(ctx, step);
  const found = library && docs.some((d) => d.link) ? await library(docs.map((d) => d.link).filter(Boolean)).catch(() => ({})) : {};
  const waits = m ? await waitingOn(opts.pool, m.process_id) : [];
  return {
    id: step.external_identifier,
    title: step.title,
    done,
    decision: step.kind === "decision" ? true : undefined,
    decisionQuestion: step.kind === "decision" ? (step.decision_question ?? step.def_decision_question ?? undefined) : undefined,
    options: step.kind === "decision" ? options.map((o) => ({ id: o.external_identifier, text: o.description })) : undefined,
    decided: chosen ? (options.find((o) => o.id === chosen.selected_option_id)?.description ?? true) : undefined,
    eachPersonDoesThis: step.completion_type === "each_person" ? true : undefined,
    teamsOwnStep: step.def_id == null ? true : undefined,
    assignees: assignments.map((a) => {
      const p = byId.get(a.assignee_id);
      return { id: p?.external_identifier ?? null, name: p ? [p.first_name, p.last_name].filter(Boolean).join(" ") : null, done: a.completed_at != null };
    }),
    documents: (await documentsView(ctx, step, found)).filter((d) => d.link || d.title),
    milestone: m
      ? {
          id: m.process_ext,
          title: m.process_title,
          status: statusOf(m),
          steps: `${m.completed_steps_count ?? 0} of ${m.steps_count ?? 0} done`,
          waitsOn: waits.length ? waits.map((w) => w.title) : undefined,
          school: m.school_ext ? { id: m.school_ext, name: m.school_name } : undefined,
        }
      : undefined,
    link: m ? milestoneLink(opts, m) : site(opts, "/your-schools"),
  };
}

/** The server's refusal, in words Claude can pass on. */
function explain(err: unknown): never {
  if (err instanceof service.NotFound) throw new ConnectorError("No step, person or option with that id. Read the checklist again with mywildflower_get_workflow for the current ids.");
  if (err instanceof NotAllowed) {
    const waits = err.details?.waiting_on as { id: string; title: string }[] | undefined;
    if (waits?.length) {
      throw new ConnectorError(
        `MyWildflower refused this: the milestone waits on earlier milestones that are not finished yet: ${waits.map((w) => w.title).join("; ")}. ` +
          "Finish those first; nothing was changed.",
      );
    }
    throw new ConnectorError(`MyWildflower refused this: ${err.message} Nothing was changed.`);
  }
  if (err instanceof Refused) {
    throw new ConnectorError(`MyWildflower refused this: ${err.message}. Nothing was changed.`);
  }
  throw err;
}

// ---- steps

export type StepChange = "complete" | "uncomplete" | "select_option" | "assign" | "unassign";

/** Run one step change through the site's own path (workflow/service.ts) and answer the step as it is afterwards. */
export async function changeStep(
  opts: MwOptions,
  me: Me,
  change: StepChange,
  args: { step_id: string; option_id?: string; person_id?: string },
  library?: LibraryLinks,
) {
  const user = await userRow(opts, me);
  let result: { changed: boolean };
  try {
    result = await service.runStepAction(opts, user, String(args.step_id ?? ""), change, {
      optionId: args.option_id,
      personId: change === "assign" ? args.person_id : undefined,
      assigneeId: change === "unassign" ? (args.person_id ?? undefined) : undefined,
    });
  } catch (err) {
    explain(err);
  }
  const step = await stepView(opts, me, String(args.step_id), library);
  return {
    changed: result.changed,
    note: result.changed ? undefined : change === "complete" ? "It was already done; nothing changed." : "It was already so; nothing changed.",
    step,
  };
}

/** A team's own step on one of its milestones. A step with the same title already there is answered instead of a second. */
export async function addStep(opts: MwOptions, me: Me, args: { milestone_id: string; title: string; description?: string; each_person?: boolean }) {
  const user = await userRow(opts, me);
  const title = String(args.title ?? "").trim();
  if (!title) throw new ConnectorError("Give the step a title.");
  let out: { step: Row; added: boolean };
  try {
    out = await service.addStep(
      opts,
      user,
      String(args.milestone_id ?? ""),
      { title, description: args.description?.trim() || undefined, completion_type: args.each_person ? "each_person" : "one_per_group" },
      { ifAbsent: true },
    );
  } catch (err) {
    if (err instanceof service.NotFound) throw new ConnectorError("No milestone with that id. Read the checklist with mywildflower_get_workflow for the ids.");
    explain(err);
  }
  return {
    added: out.added,
    note: out.added ? undefined : "A step with this title was already on the milestone; it was not added again.",
    step: await stepView(opts, me, out.step.external_identifier),
  };
}

// ---- what to do next

/**
 * The few best things to do now: milestones not finished whose earlier milestones are all done (the server's own
 * rule, waitingOn, the same check that refuses completing a step), in progress first, then by due date. Each with
 * what it unlocks, its open steps and their documents, and the Library's copy of a document when it has one.
 */
export async function nextSteps(opts: MwOptions, me: Me, args: { school_id?: string; workflow_id?: string; limit?: number }, library?: LibraryLinks) {
  const limit = Math.min(Math.max(Math.trunc(Number(args.limit)) || 5, 1), 15);
  let workflows = args.workflow_id ? [await workflowFor(opts, me, args.workflow_id)] : await myWorkflows(opts, me);
  if (args.school_id) {
    workflows = workflows.filter((w) => w.school_ext === args.school_id);
    if (!workflows.length) throw new ConnectorError("This person has no checklist or startup journey at that school.");
  }
  if (!workflows.length) return { next: [], note: "This person has no school checklist or startup journey in MyWildflower." };

  const all = await processesOf(opts, workflows.map((w) => w.id));
  const rank = (p: Row) => (p.completion_status !== FINISHED && statusOf(p) === "in progress" ? 0 : 1);
  const open = all
    .filter((p) => p.completion_status !== FINISHED)
    .sort((a, b) => rank(a) - rank(b) || (day(a.due_date) ?? "9999").localeCompare(day(b.due_date) ?? "9999") || (a.position ?? 0) - (b.position ?? 0));

  // Only what the server would accept now: nothing left to wait on, read with the same function that refuses.
  const ready: Row[] = [];
  let waiting = 0;
  for (const p of open.slice(0, 300)) {
    if (ready.length >= limit) break;
    if ((await waitingOn(opts.pool, p.id)).length) { waiting++; continue; }
    ready.push(p);
  }

  const ctx = newCtx(opts, { personId: me.personId });
  const ids = ready.map((p) => p.id);
  const steps = ids.length ? await data.findSteps(ctx, "s.process_id = ANY($1)", [ids], "ORDER BY coalesce(s.position, d.position) ASC NULLS LAST, s.id") : [];
  await data.preloadSteps(ctx, steps);
  const unlocks = ids.length
    ? await rows(
        opts,
        `SELECT dep.prerequisite_workable_id AS pre, p.title FROM workflow_instance_dependencies dep
           JOIN workflow_instance_processes p ON p.id = dep.workable_id AND p.deleted_at IS NULL
          WHERE dep.deleted_at IS NULL AND dep.workable_type = $1 AND dep.prerequisite_workable_type = $1
            AND dep.prerequisite_workable_id = ANY($2) AND p.completion_status IS DISTINCT FROM $3 ORDER BY p.position, p.id`,
        [T.process, ids, FINISHED],
      )
    : [];
  const meta = ids.length ? await rows(opts, `${MILESTONE_SQL} WHERE p.id = ANY($1)`, [ids]) : [];
  const metaOf = new Map(meta.map((m) => [m.process_id, m]));

  const isDone = async (s: Row) => {
    const a = await data.assignmentsOf(ctx, s);
    return s.completion_type === "each_person" ? a.some((x) => x.assignee_id === me.personId && x.completed_at != null) : s.completed === true;
  };
  const openSteps = new Map<number, Row[]>();
  for (const s of steps) if (!(await isDone(s))) openSteps.set(s.process_id, [...(openSteps.get(s.process_id) ?? []), s]);
  const allDocs = (await Promise.all(Array.from(openSteps.values()).flat().map((s) => data.documentsOf(ctx, s)))).flat();
  const urls = Array.from(new Set(allDocs.map((d) => d.link).filter((l): l is string => typeof l === "string" && !!l)));
  const found = library && urls.length ? await library(urls).catch(() => ({})) : {};

  const workflowOf = new Map(workflows.map((w) => [w.id, w]));
  const next = [];
  for (const p of ready) {
    const w = workflowOf.get(p.workflow_id)!;
    const m = metaOf.get(p.id);
    const opened = unlocks.filter((u) => u.pre === p.id).map((u) => u.title);
    const list = openSteps.get(p.id) ?? [];
    next.push({
      // Nothing is left to wait on, so a stale "up next" mark reads as "to do" (the server corrects the mark on the next change).
      milestone: { id: p.external_identifier, title: p.title, status: statusOf(p) === "up next" ? "to do" : statusOf(p), dueDate: day(p.due_date) ?? undefined, steps: `${p.completed_steps_count ?? 0} of ${p.steps_count ?? 0} done` },
      checklist: { id: w.external_identifier, kind: describeWorkflow(opts, w).kind, school: w.school_ext ? { id: w.school_ext, name: w.school_name } : undefined },
      why: [
        statusOf(p) === "in progress" ? "Already started." : "Ready to start: nothing it waits on is left.",
        p.due_date ? `Due ${day(p.due_date)}.` : null,
        opened.length ? `Finishing it lets these start: ${opened.join("; ")}.` : null,
      ].filter(Boolean).join(" "),
      unlocks: opened.length ? opened : undefined,
      openSteps: await Promise.all(
        list.map(async (s) => ({
          id: s.external_identifier,
          title: s.title,
          decision: s.kind === "decision" ? true : undefined,
          options: s.kind === "decision" ? (await data.decisionOptionsOf(ctx, s)).map((o) => ({ id: o.external_identifier, text: o.description })) : undefined,
          documents: (await documentsView(ctx, s, found)).filter((d) => d.link || d.title),
        })),
      ),
      link: m ? milestoneLink(opts, m) : describeWorkflow(opts, w).link,
    });
  }
  return {
    next,
    waitingNotShown: waiting || undefined,
    library: library ? undefined : "The Library is not on for this person, so no Library matches are shown.",
    note: next.length
      ? "Only milestones that can be worked on now are listed: everything they wait on is finished. Mark a step done only when the person says it is."
      : "Nothing can be started right now: every open milestone waits on an earlier one. mywildflower_get_workflow shows what each waits on.",
  };
}

// ---- the person's own profile

/** Fields of a person's own directory profile Claude may change (PUT /v1/people/:id). */
export const PROFILE_FIELDS = [
  "first_name", "last_name", "email", "phone", "pronouns", "pronouns_other", "primary_language", "primary_language_other",
  "preferred_language", "about", "montessori_certified", "montessori_certified_year",
] as const;

export async function updateMyProfile(opts: MwOptions, me: Me, args: Partial<Record<(typeof PROFILE_FIELDS)[number], unknown>> & { city?: string; state?: string }) {
  if (me.personId == null) throw new ConnectorError("This account has no directory profile.");
  const user = await userRow(opts, me);
  const [person] = await rows(opts, "SELECT external_identifier FROM people WHERE id = $1", [me.personId]);
  const params: Row = {};
  for (const k of PROFILE_FIELDS) if (args[k] !== undefined) params[k] = args[k];
  if (args.city !== undefined || args.state !== undefined) {
    params.address_attributes = { ...(args.city !== undefined ? { city: args.city } : {}), ...(args.state !== undefined ? { state: args.state } : {}) };
  }
  if (!Object.keys(params).length) throw new ConnectorError("Nothing to change: give at least one field.");
  let saved: Row;
  try {
    saved = await updatePersonAs(opts, user, person.external_identifier, params);
  } catch (err) {
    explain(err);
  }
  const [addr] = await rows(opts, "SELECT city, state FROM addresses WHERE addressable_type = 'Person' AND addressable_id = $1 AND deleted_at IS NULL ORDER BY id LIMIT 1", [me.personId]);
  const profile: Row = {};
  for (const k of PROFILE_FIELDS) profile[k] = saved[k] ?? null;
  return {
    person: { id: saved.external_identifier, ...profile, city: addr?.city ?? null, state: addr?.state ?? null },
    link: site(opts, `/network/people/${saved.external_identifier}`),
  };
}

// ---- a school's profile

export const SCHOOL_PROFILE_FIELDS = [
  "about", "about_es", "website", "phone", "email", "facebook", "instagram", "expected_start_date", "opened_on", "max_enrollment", "num_classrooms",
] as const;

export async function updateSchoolProfile(
  opts: MwOptions,
  me: Me,
  args: { school_id: string; ages_served?: string[]; city?: string; state?: string } & Partial<Record<(typeof SCHOOL_PROFILE_FIELDS)[number], unknown>>,
) {
  const user = await userRow(opts, me);
  const params: Row = {};
  for (const k of SCHOOL_PROFILE_FIELDS) if (args[k] !== undefined) params[k] = args[k];
  if (args.ages_served !== undefined) params.ages_served_list = args.ages_served;
  if (args.city !== undefined || args.state !== undefined) {
    params.address_attributes = { ...(args.city !== undefined ? { city: args.city } : {}), ...(args.state !== undefined ? { state: args.state } : {}) };
  }
  if (!Object.keys(params).length) throw new ConnectorError("Nothing to change: give at least one field.");
  let saved: Row;
  try {
    saved = await updateSchoolAs(opts, user, String(args.school_id ?? ""), params);
  } catch (err) {
    if (err instanceof Refused && err.status === 404) throw new ConnectorError("No school with that id. mywildflower_my_schools lists the person's schools.");
    explain(err);
  }
  const [s] = await rows(
    opts,
    `SELECT s.*, a.city, a.state,
            (SELECT coalesce(array_agg(t.name ORDER BY tg.id), '{}') FROM taggings tg JOIN tags t ON t.id = tg.tag_id
              WHERE tg.taggable_type = 'School' AND tg.taggable_id = s.id AND tg.context = 'ages_served') AS ages
       FROM schools s LEFT JOIN LATERAL (SELECT city, state FROM addresses WHERE addressable_type = 'School' AND addressable_id = s.id
         AND deleted_at IS NULL ORDER BY id LIMIT 1) a ON true WHERE s.id = $1`,
    [saved.id],
  );
  const school: Row = { id: s.external_identifier, name: s.name };
  for (const k of SCHOOL_PROFILE_FIELDS) school[k] = k in s ? (s[k] instanceof Date ? day(s[k]) : s[k]) ?? null : undefined;
  return {
    school: { ...school, agesServed: s.ages, city: s.city ?? null, state: s.state ?? null },
    note: s.fg_school_id ? "Contact details and About text are sent on to Field Guide, Wildflower's record of schools." : undefined,
    link: site(opts, `/school/${s.external_identifier}`),
    directoryLink: site(opts, `/network/schools/${s.external_identifier}`),
  };
}

/** A school the person may act for, with its Field Guide id (for the school team, which Field Guide keeps). */
export async function schoolInFieldGuide(opts: MwOptions, me: Me, schoolId: string): Promise<{ id: number; ext: string; name: string; fgSchoolId: string; email: string }> {
  const user = await userRow(opts, me);
  const [s] = await rows(opts, "SELECT * FROM schools WHERE external_identifier = $1 AND deleted_at IS NULL", [String(schoolId ?? "")]);
  if (!s) throw new ConnectorError("No school with that id. mywildflower_my_schools lists the person's schools.");
  if (!(await mayActForSchool(opts, user, s.id))) throw new ConnectorError(`MyWildflower refused this: ${NOT_YOUR_SCHOOL.error}`);
  if (!s.fg_school_id) throw new ConnectorError("This school is not linked to Field Guide yet, so its team cannot be read or changed here. Wildflower staff can link it.");
  return { id: s.id, ext: s.external_identifier, name: s.name, fgSchoolId: s.fg_school_id, email: user.email };
}

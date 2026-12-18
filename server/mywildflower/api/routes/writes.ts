/** Creating and changing people, schools and school relationships. */
import { Router, type Request } from "express";
import { mayActForSchool, NOT_YOUR_SCHOOL } from "../access";
import { requireAdmin } from "../auth/middleware";
import { ts } from "../db";
import { newCtx, serialize, viewerParams, type Row } from "../jsonapi";
import { addPartnerMail, mailError, networkInviteMail, openTlInvitePartnerMail, ssjInviteMail, ssjInvitePartnerMail } from "../mail";
import { inviteSchool } from "../workflow/create";
import * as rec from "../records";
import { Invalid } from "../records";
import { PersonSerializer, SchoolRelationshipSerializer, SchoolSerializer } from "../serializers";
import { ROLES, personByExt, schoolByExt, schoolPeopleWithRole, taggedWith } from "../store";
import type { Mail, MwOptions, PersonRow, UserRow } from "../types";
import { SCHOOL_INCLUDE } from "./schools";
import { Refused, updatePersonAs, updateSchoolAs } from "../directory";
import { NOT_FOUND, wrap } from "./util";

const obj = (v: unknown): Row => (v && typeof v === "object" && !Array.isArray(v) ? (v as Row) : {});
const pick = (src: Row, keys: string[]): Row => Object.fromEntries(keys.filter((k) => k in src).map((k) => [k, src[k]]));
const message = (err: unknown) => (err instanceof Error ? err.message : String(err));

export function writeRoutes(opts: MwOptions): { people: Router; schools: Router; relationships: Router } {
  const appName = opts.appName ?? "My Wildflower";
  const ctx = () => newCtx(opts);

  /**
   * Mail goes out after the data is saved; a failed send does not undo the change (Rails queued it).
   * It is logged with SendGrid's reason and returns false, so the response can tell the admin
   * the invitation did not go out (they can resend it once the cause is fixed).
   */
  const send = async (mail: Mail): Promise<boolean> => {
    try {
      await opts.sendMail(mail);
      return true;
    } catch (err) {
      console.error("[mw] mail failed", mail.subject, "to", mail.to, mailError(err));
      return false;
    }
  };
  const failedTo = (mail: Mail) => (Array.isArray(mail.to) ? mail.to : [mail.to]);
  /** Sends and returns the addresses that did not get it. */
  const sendAll = async (mails: Mail[]): Promise<string[]> => {
    const failed: string[] = [];
    for (const m of mails) if (!(await send(m))) failed.push(...failedTo(m));
    return failed;
  };
  const withEmailFailed = (body: unknown, failed: string[]) =>
    failed.length && body && typeof body === "object" ? { ...(body as Row), meta: { ...obj((body as Row).meta), email_failed: failed } } : body;
  const removed = async (user: UserRow | null) => {
    if (!user || !opts.onUserRemoved) return;
    try {
      await opts.onUserRemoved(user.email);
    } catch (err) {
      console.error("[mw] onUserRemoved failed", err);
    }
  };
  const personOfUser = async (user: UserRow): Promise<PersonRow | null> =>
    user.person_id == null
      ? null
      : ((await opts.pool.query("SELECT * FROM people WHERE id = $1 AND deleted_at IS NULL", [user.person_id])).rows[0] ?? null);
  const inviterOf = async (req: Request) => {
    const user = req.mwUser!;
    return { email: user.email, name: rec.userName(await personOfUser(user)) };
  };

  // ---------------- people ----------------
  const people = Router();

  people.post(
    "/",
    requireAdmin,
    wrap(async (req, res) => {
      const params = obj(req.body?.person);
      let created: { person: Row; user: UserRow };
      try {
        created = await rec.transaction(opts, async (db) => {
          const values = { ...params, active: params.active ?? false };
          // An email whose account was removed brings that account back instead of being refused as taken.
          const gone = await rec.removedAccount(db, params.email);
          const made = gone
            ? await rec.restoreAccount(db, opts, gone, values)
            : await (async () => {
                const person = await rec.createPerson(db, opts, values);
                return { person, user: await rec.findOrCreateUser(db, opts, person) };
              })();
          return { person: made.person, user: await rec.newEmailToken(db, opts, made.user) };
        });
      } catch (err) {
        if (err instanceof Invalid) return res.status(422).json({ errors: err.messages });
        throw err;
      }
      const failed = await sendAll([networkInviteMail(created.user, created.person as PersonRow, opts.frontendUrl, appName)]);
      res.status(201).json(withEmailFailed(await serialize(PersonSerializer, created.person, newCtx(opts, viewerParams(req))), failed));
    }),
  );

  const updatePerson = wrap(async (req, res) => {
    try {
      await updatePersonAs(opts, req.mwUser!, String(req.params.id), obj(req.body?.person));
    } catch (err) {
      if (err instanceof Refused) return res.status(err.status).json(err.body);
      throw err;
    }
    res.json(await serialize(PersonSerializer, await personByExt(ctx(), String(req.params.id)), newCtx(opts, viewerParams(req))));
  });
  people.put("/:id", updatePerson);
  people.patch("/:id", updatePerson);

  // ---------------- email delivery ----------------
  // Every email is logged by the host with what SendGrid reported about it (server/platform/emaillog). Administrators
  // and the ops guide of the person's school or startup team see the latest ones on the person's page, and can send a
  // bounced or dropped invitation again. Nobody else sees them, not even the person.
  const INVITE_KINDS = ["network_invite", "school_added", "startup_invite", "startup_partner_invite", "school_partner_invite"];
  const PROBLEMS = ["bounced", "dropped", "spam_report", "failed"];

  /** Administrators, and the ops guide of a school or startup team this person belongs to. */
  const mayWatchEmailsOf = async (viewer: UserRow | undefined, person: Row): Promise<boolean> => {
    if (!viewer) return false;
    if (viewer.is_admin === true) return true;
    if (viewer.person_id == null) return false;
    const r = await opts.pool.query(
      `SELECT (
         EXISTS (SELECT 1 FROM ssj_teams t
                  WHERE t.deleted_at IS NULL AND t.ops_guide_id = $2
                    AND (EXISTS (SELECT 1 FROM ssj_team_members m WHERE m.ssj_team_id = t.id AND m.person_id = $1 AND m.deleted_at IS NULL)
                         OR EXISTS (SELECT 1 FROM school_relationships sr JOIN schools s ON s.id = sr.school_id
                                     WHERE sr.person_id = $1 AND sr.deleted_at IS NULL AND s.deleted_at IS NULL
                                       AND (s.workflow_id = t.workflow_id
                                            OR EXISTS (SELECT 1 FROM workflow_instance_workflows tw WHERE tw.id = t.workflow_id AND tw.school_id = s.id)))))
         OR EXISTS (SELECT 1 FROM school_relationships guide
                     WHERE guide.person_id = $2 AND guide.deleted_at IS NULL AND guide.end_date IS NULL
                       AND ${taggedWith("Person", "guide.person_id", "$3")}
                       AND (EXISTS (SELECT 1 FROM school_relationships mine
                                     WHERE mine.school_id = guide.school_id AND mine.person_id = $1 AND mine.deleted_at IS NULL)
                            OR EXISTS (SELECT 1 FROM ssj_team_members m JOIN ssj_teams t ON t.id = m.ssj_team_id AND t.deleted_at IS NULL
                                         JOIN schools s ON s.id = guide.school_id AND s.deleted_at IS NULL
                                        WHERE m.person_id = $1 AND m.deleted_at IS NULL
                                          AND (s.workflow_id = t.workflow_id
                                               OR EXISTS (SELECT 1 FROM workflow_instance_workflows tw WHERE tw.id = t.workflow_id AND tw.school_id = s.id)))))
       ) AS ok`,
      [person.id, viewer.person_id, [ROLES.OPS_GUIDE.toLowerCase()]],
    );
    return r.rows[0]?.ok === true;
  };
  const emailsOf = async (person: Row): Promise<string[]> => {
    const users = await opts.pool.query("SELECT email FROM users WHERE person_id = $1 AND deleted_at IS NULL", [person.id]);
    return [person.email, ...users.rows.map((u) => u.email)].filter((e): e is string => typeof e === "string" && e.trim() !== "");
  };
  const NOT_WATCHER = { status: 403, error: "Only administrators and the school's ops guide can see this person's emails." };
  const asTime = (v: unknown) => (v == null ? null : v instanceof Date ? v.toISOString() : String(v));

  people.get(
    "/:id/email_status",
    wrap(async (req, res) => {
      if (!opts.emailLog) return res.status(404).json(NOT_FOUND);
      const person = await personByExt(ctx(), String(req.params.id));
      if (!person) return res.status(404).json(NOT_FOUND);
      if (!(await mayWatchEmailsOf(req.mwUser, person))) return res.status(403).json(NOT_WATCHER);
      const rows = await opts.emailLog.recentFor(await emailsOf(person), 10);
      const emails = rows.map((r) => ({
        id: r.id, email: r.email, kind: r.kind, subject: r.subject, status: r.status, status_at: asTime(r.status_at),
        detail: r.status_detail, opened_at: asTime(r.opened_at), sent_at: asTime(r.sent_at),
        is_invite: INVITE_KINDS.includes(String(r.kind)), problem: PROBLEMS.includes(r.status),
      }));
      const invite = emails.find((e) => e.is_invite) ?? null;
      res.json({ data: emails, latest_invite: invite, can_resend_invite: !!invite?.problem });
    }),
  );

  // Sends the person's latest invitation again (a new sign-in link), the same kind and for the same school.
  people.post(
    "/:id/resend_invite",
    wrap(async (req, res) => {
      if (!opts.emailLog) return res.status(404).json(NOT_FOUND);
      const person = await personByExt(ctx(), String(req.params.id));
      if (!person) return res.status(404).json(NOT_FOUND);
      if (!(await mayWatchEmailsOf(req.mwUser, person))) return res.status(403).json(NOT_WATCHER);
      const last = (await opts.emailLog.recentFor(await emailsOf(person), 50)).find((r) => INVITE_KINDS.includes(String(r.kind)));
      if (!last) return res.status(422).json({ error: "There is no invitation on record for this person. Invite them from their school's page." });
      const school = last.school_id == null
        ? null
        : ((await opts.pool.query("SELECT * FROM schools WHERE id = $1 AND deleted_at IS NULL", [last.school_id])).rows[0] ?? null);
      let user: UserRow;
      try {
        user = await rec.transaction(opts, async (db) => rec.newEmailToken(db, opts, await rec.findOrCreateUser(db, opts, person)));
      } catch (err) {
        return res.status(422).json({ error: message(err) });
      }
      let mail: Mail;
      if (school && last.kind === "startup_invite") {
        const guide = (await opts.pool.query(
          `SELECT p.email FROM ssj_teams t JOIN people p ON p.id = t.ops_guide_id
            WHERE t.deleted_at IS NULL AND (t.workflow_id = $2
                  OR EXISTS (SELECT 1 FROM workflow_instance_workflows tw WHERE tw.id = t.workflow_id AND tw.school_id = $1))
            ORDER BY t.id DESC LIMIT 1`,
          [school.id, school.workflow_id ?? null],
        )).rows[0]?.email ?? (await schoolPeopleWithRole(ctx(), school.id, [ROLES.OPS_GUIDE], "active"))[0]?.email ?? "";
        mail = { ...ssjInviteMail(user, person as PersonRow, guide, opts.frontendUrl, appName), schoolId: school.id };
      } else if (school && last.kind === "school_added") {
        mail = { ...addPartnerMail(user, person as PersonRow, school.name, opts.frontendUrl, appName), schoolId: school.id };
      } else if (school && (last.kind === "startup_partner_invite" || last.kind === "school_partner_invite") && school.status) {
        mail = await invitationMail(school, user, person, req);
      } else {
        mail = networkInviteMail(user, person as PersonRow, opts.frontendUrl, appName);
      }
      if (!(await send(mail))) {
        return res.status(502).json({ error: `The invitation did not go out to ${user.email}. Check the address and try again.` });
      }
      res.json({ sent: true, to: user.email });
    }),
  );

  // People::Offboard
  people.delete(
    "/:id",
    requireAdmin,
    wrap(async (req, res) => {
      const person = await personByExt(ctx(), String(req.params.id));
      if (!person) return res.status(404).json(NOT_FOUND);
      try {
        const user = await rec.transaction(opts, async (db) => {
          const end = rec.today(opts);
          await rec.update(db, opts, "people", person.id, { active: false, end_date: person.end_date ?? end });
          await rec.dropIncompleteAssignments(db, person.id);
          const srs = await db.query("SELECT * FROM school_relationships WHERE person_id = $1 AND deleted_at IS NULL", [person.id]);
          for (const sr of srs.rows) {
            if (sr.end_date == null) await rec.update(db, opts, "school_relationships", sr.id, { end_date: end });
            await rec.touchRelationshipOwners(db, opts, sr);
          }
          const u = await rec.userOfPerson(db, person.id);
          if (u) await rec.removeUser(db, opts, u);
          return u;
        });
        await removed(user);
      } catch (err) {
        return res.status(422).json({ error: message(err) });
      }
      res.json({ message: "Person removed" });
    }),
  );

  // ---------------- school relationships ----------------
  const relationships = Router();
  const include = ["school", "person"];
  const SR_COLUMNS = ["name", "description", "start_date", "end_date", "title"];
  const findSr = async (ext: string) =>
    (await opts.pool.query("SELECT * FROM school_relationships WHERE external_identifier = $1 AND deleted_at IS NULL", [ext])).rows[0] ?? null;

  // SchoolRelationship::Create
  relationships.post(
    "/",
    wrap(async (req, res) => {
      const params = obj(req.body?.school_relationship);
      let out: { sr: Row; user: UserRow; person: Row; school: Row };
      try {
        const school = await schoolByExt(ctx(), String(params.school_id ?? ""));
        const person = await personByExt(ctx(), String(params.person_id ?? ""));
        if (!school) throw new Error("Couldn't find School");
        if (!person) throw new Error("Couldn't find Person");
        if (!(await mayActForSchool(opts, req.mwUser, school.id))) return res.status(403).json(NOT_YOUR_SCHOOL);
        out = await rec.transaction(opts, async (db) => {
          const sr = await rec.createRelationship(db, opts, school, person, pick(params, SR_COLUMNS.filter((c) => c !== "name")));
          if (Array.isArray(params.role_list)) await rec.setTags(db, opts, "SchoolRelationship", sr.id, "roles", params.role_list);
          await rec.copyRolesToPerson(db, opts, sr);
          const user = await rec.newEmailToken(db, opts, await rec.findOrCreateUser(db, opts, person));
          return { sr, user, person, school };
        });
      } catch (err) {
        return res.status(422).json({ error: message(err) });
      }
      const failed = await sendAll([{ ...addPartnerMail(out.user, out.person as PersonRow, out.school.name, opts.frontendUrl, appName), schoolId: out.school.id }]);
      res.status(201).json(withEmailFailed(await serialize(SchoolRelationshipSerializer, await findSr(out.sr.external_identifier), ctx(), { include }), failed));
    }),
  );

  const updateSr = wrap(async (req, res) => {
    const sr = await findSr(String(req.params.id));
    if (!sr) return res.status(404).json(NOT_FOUND);
    if (!(await mayActForSchool(opts, req.mwUser, sr.school_id))) return res.status(403).json(NOT_YOUR_SCHOOL);
    const params = obj(req.body?.school_relationship);
    await rec.transaction(opts, async (db) => {
      const updated = await rec.update(db, opts, "school_relationships", sr.id, pick(params, SR_COLUMNS));
      if (Array.isArray(params.role_list)) await rec.setTags(db, opts, "SchoolRelationship", sr.id, "roles", params.role_list);
      await rec.copyRolesToPerson(db, opts, updated);
      await rec.touchRelationshipOwners(db, opts, updated);
    });
    res.json(await serialize(SchoolRelationshipSerializer, await findSr(sr.external_identifier), ctx(), { include }));
  });
  relationships.put("/:id", updateSr);
  relationships.patch("/:id", updateSr);

  relationships.delete(
    "/:id",
    wrap(async (req, res) => {
      const sr = await findSr(String(req.params.id));
      if (!sr) return res.status(404).json(NOT_FOUND);
      if (!(await mayActForSchool(opts, req.mwUser, sr.school_id))) return res.status(403).json(NOT_YOUR_SCHOOL);
      await rec.transaction(opts, async (db) => {
        await db.query("UPDATE school_relationships SET deleted_at = $2 WHERE id = $1", [sr.id, ts(rec.nowOf(opts))]);
        await rec.touchRelationshipOwners(db, opts, sr);
      });
      res.status(204).end();
    }),
  );

  // ---------------- schools ----------------
  const schools = Router();

  const updateSchool = wrap(async (req, res) => {
    let saved: Row;
    try {
      saved = await updateSchoolAs(opts, req.mwUser, String(req.params.id), obj(req.body?.school));
    } catch (err) {
      if (err instanceof Refused) return res.status(err.status).json(err.body);
      throw err;
    }
    res.json(await serialize(SchoolSerializer, await schoolByExt(ctx(), saved.external_identifier), ctx()));
  });
  // SSJ::InviteSchool: a new emerging school, its team and startup journey, and the founders' invitations.
  schools.post(
    "/",
    requireAdmin,
    wrap(async (req, res) => {
      let invited;
      try {
        // Field Guide records the inviting administrator with the school it finds or adds (workflow/create.ts).
        invited = await rec.transaction(opts, (db) => inviteSchool(db, opts, obj(req.body?.school), { actingFor: String(req.mwUser?.email ?? "") || undefined }));
      } catch (err) {
        return res.status(422).json({ message: message(err) });
      }
      const failed = await sendAll(
        invited.users.map(({ user, person }) => ({ ...ssjInviteMail(user, person as never, invited.opsGuideUser.email, opts.frontendUrl, appName), schoolId: invited.school.id })),
      );
      const id = invited.school.external_identifier;
      res.json(
        failed.length
          ? { message: `school ${id} was added, but the invite email did not go out to ${failed.join(", ")}. Resend it from the school's page.`, email_failed: failed, school_id: id }
          : { message: `school ${id} invite emails sent`, email_failed: [], school_id: id },
      );
    }),
  );

  schools.put("/:id", updateSchool);
  schools.patch("/:id", updateSchool);

  // School::Remove
  schools.delete(
    "/:id",
    requireAdmin,
    wrap(async (req, res) => {
      const school = await schoolByExt(ctx(), String(req.params.id));
      if (!school) return res.status(404).json(NOT_FOUND);
      try {
        const users = await rec.transaction(opts, async (db) => {
          const gone: (UserRow | null)[] = [];
          const srs = await db.query(
            `SELECT p.* FROM school_relationships sr JOIN people p ON p.id = sr.person_id
              WHERE sr.school_id = $1 AND sr.end_date IS NULL AND sr.deleted_at IS NULL AND p.deleted_at IS NULL ORDER BY sr.id`,
            [school.id],
          );
          for (const person of srs.rows) gone.push(await rec.removePartner(db, opts, person, school, rec.today(opts)));
          await rec.update(db, opts, "schools", school.id, { affiliated: false, directory_visible: false, status: "Abandoned" });
          return gone;
        });
        for (const u of users) await removed(u);
      } catch (err) {
        return res.status(422).json({ message: message(err) });
      }
      res.json({ message: `school ${school.external_identifier} deleted` });
    }),
  );

  const schoolResponse = async (ext: string) =>
    serialize(SchoolSerializer, await schoolByExt(ctx(), ext), ctx(), { include: SCHOOL_INCLUDE });

  const invitationMail = async (school: Row, user: UserRow, person: Row, req: Request): Promise<Mail> => {
    const inviter = await inviterOf(req);
    if (school.status === "Emerging") {
      const guide = (await schoolPeopleWithRole(ctx(), school.id, [ROLES.OPS_GUIDE], "active"))[0];
      return { ...ssjInvitePartnerMail(user, person as PersonRow, inviter, guide?.email ?? null, opts.frontendUrl, appName), schoolId: school.id };
    }
    return { ...openTlInvitePartnerMail(user, person as PersonRow, inviter, school.name, opts.frontendUrl, appName), schoolId: school.id };
  };

  // School::InvitePartner
  schools.put(
    "/:school_id/invite_partner",
    wrap(async (req, res) => {
      const school = await schoolByExt(ctx(), String(req.params.school_id));
      if (!school) return res.status(404).json(NOT_FOUND);
      if (!(await mayActForSchool(opts, req.mwUser, school.id))) return res.status(403).json(NOT_YOUR_SCHOOL);
      const p = pick(obj(req.body?.person), ["email", "first_name", "last_name", "end_date"]);
      const srParams = req.body?.school_relationship ? pick(obj(req.body.school_relationship), ["title", "start_date", "end_date"]) : null;
      let out: { user: UserRow; person: Row };
      try {
        if (!school.status) throw new Error("School must have status");
        out = await rec.transaction(opts, async (db) => {
          const emerging = school.status === "Emerging";
          const role = emerging ? ROLES.ETL : ROLES.TL;
          const found = await db.query("SELECT * FROM people WHERE email = $1 AND deleted_at IS NULL", [String(p.email ?? "")]);
          let person: Row = found.rows[0] ?? (await rec.createPerson(db, opts, { email: p.email }));
          person = await rec.updatePerson(db, opts, person, { ...p, active: !emerging });
          if ("end_date" in p) person = await rec.update(db, opts, "people", person.id, { end_date: p.end_date });
          await rec.addTag(db, opts, "Person", person.id, "roles", role);
          const existing = await db.query("SELECT * FROM school_relationships WHERE person_id = $1 AND deleted_at IS NULL ORDER BY id", [person.id]);
          const firstRelationship = existing.rows.length === 0;
          let sr = existing.rows.find((r) => r.school_id === school.id) ?? (await rec.createRelationship(db, opts, school, person));
          await rec.addTag(db, opts, "SchoolRelationship", sr.id, "roles", role);
          const changes: Row = { ...(srParams ?? {}) };
          if (!firstRelationship && !person.is_onboarded && !("start_date" in changes)) changes.start_date = rec.today(opts);
          sr = await rec.update(db, opts, "school_relationships", sr.id, changes);
          await rec.copyRolesToPerson(db, opts, sr);
          await rec.touchRelationshipOwners(db, opts, sr);
          const user = await rec.newEmailToken(db, opts, await rec.findOrCreateUser(db, opts, person));
          return { user, person };
        });
      } catch (err) {
        console.error("[mw] invite_partner", err);
        return res.status(422).json({ error: message(err) });
      }
      const failed = await sendAll([await invitationMail(school, out.user, out.person, req)]);
      res.json(withEmailFailed(await schoolResponse(school.external_identifier), failed));
    }),
  );

  // School::ReinvitePartner
  schools.put(
    "/:school_id/reinvite_partner",
    wrap(async (req, res) => {
      const school = await schoolByExt(ctx(), String(req.params.school_id));
      const person = await personByExt(ctx(), String(obj(req.body?.person).id ?? ""));
      if (!school || !person) return res.status(404).json(NOT_FOUND);
      if (!(await mayActForSchool(opts, req.mwUser, school.id))) return res.status(403).json(NOT_YOUR_SCHOOL);
      let user: UserRow;
      try {
        if (!school.status) throw new Error("School must have status");
        user = await rec.transaction(opts, async (db) => rec.newEmailToken(db, opts, await rec.findOrCreateUser(db, opts, person)));
      } catch (err) {
        return res.status(422).json({ error: message(err) });
      }
      const failed = await sendAll([await invitationMail(school, user, person, req)]);
      res.json(withEmailFailed(await schoolResponse(school.external_identifier), failed));
    }),
  );

  // School::RemovePartner
  schools.put(
    "/:school_id/remove_partner",
    wrap(async (req, res) => {
      const school = await schoolByExt(ctx(), String(req.params.school_id));
      const body = obj(req.body?.person);
      const person = await personByExt(ctx(), String(body.id ?? ""));
      if (!school || !person) return res.status(404).json(NOT_FOUND);
      if (!(await mayActForSchool(opts, req.mwUser, school.id))) return res.status(403).json(NOT_YOUR_SCHOOL);
      try {
        const user = await rec.transaction(opts, (db) => rec.removePartner(db, opts, person, school, body.end_date ? String(body.end_date).slice(0, 10) : null));
        await removed(user);
      } catch (err) {
        return res.status(422).json({ error: message(err) });
      }
      res.json(await schoolResponse(school.external_identifier));
    }),
  );

  return { people, schools, relationships };
}

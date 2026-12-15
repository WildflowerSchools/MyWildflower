/** Creating and changing people, schools and school relationships. */
import { Router, type Request } from "express";
import { mayActForSchool, NOT_YOUR_SCHOOL } from "../access";
import { requireAdmin } from "../auth/middleware";
import { ts } from "../db";
import { newCtx, serialize, viewerParams, type Row } from "../jsonapi";
import { addPartnerMail, networkInviteMail, openTlInvitePartnerMail, ssjInviteMail, ssjInvitePartnerMail } from "../mail";
import { inviteSchool } from "../workflow/create";
import * as rec from "../records";
import { Invalid } from "../records";
import { PersonSerializer, SchoolRelationshipSerializer, SchoolSerializer } from "../serializers";
import { ROLES, personByExt, schoolByExt, schoolPeopleWithRole } from "../store";
import type { Mail, MwOptions, PersonRow, UserRow } from "../types";
import { SCHOOL_INCLUDE } from "./schools";
import { attach } from "./files";
import { NOT_FOUND, wrap } from "./util";

const obj = (v: unknown): Row => (v && typeof v === "object" && !Array.isArray(v) ? (v as Row) : {});
const pick = (src: Row, keys: string[]): Row => Object.fromEntries(keys.filter((k) => k in src).map((k) => [k, src[k]]));
const message = (err: unknown) => (err instanceof Error ? err.message : String(err));

export function writeRoutes(opts: MwOptions): { people: Router; schools: Router; relationships: Router } {
  const appName = opts.appName ?? "My Wildflower";
  const ctx = () => newCtx(opts);

  /** Mail goes out after the data is saved; a failed send is logged and does not undo the change (Rails queued it). */
  const send = async (mail: Mail) => {
    try {
      await opts.sendMail(mail);
    } catch (err) {
      console.error("[mw] mail failed", mail.subject, err);
    }
  };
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
  /** Tell the host a directory row was saved (it sends Field Guide's facts there). A failure there never fails the save. */
  const directoryEdited = async (table: "people" | "schools", before: Row, after: Row, actingFor: string) => {
    if (!opts.onDirectoryEdited || !after) return;
    try {
      await opts.onDirectoryEdited({ table, before, after, actingFor });
    } catch (err) {
      console.error("[mw] onDirectoryEdited failed", err);
    }
  };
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
          const person = await rec.createPerson(db, opts, { ...params, active: params.active ?? false });
          const user = await rec.newEmailToken(db, opts, await rec.findOrCreateUser(db, opts, person));
          return { person, user };
        });
      } catch (err) {
        if (err instanceof Invalid) return res.status(422).json({ errors: err.messages });
        throw err;
      }
      await send(networkInviteMail(created.user, created.person as PersonRow, opts.frontendUrl, appName));
      res.status(201).json(await serialize(PersonSerializer, created.person, newCtx(opts, viewerParams(req))));
    }),
  );

  const updatePerson = wrap(async (req, res) => {
    const person = await personByExt(ctx(), String(req.params.id));
    if (!person) return res.status(404).json(NOT_FOUND);
    const me = req.mwUser!;
    if (me.person_id !== person.id && !me.is_admin) return res.status(401).json({ status: 401, message: "Must be signed in" });
    // Nobody checks that a person owns a new address, so only an admin may move someone to an
    // address in a domain the host app treats as proof of who they are (for example staff).
    const newEmail = String(obj(req.body?.person).email ?? "").trim().toLowerCase();
    const domain = newEmail.split("@")[1] ?? "";
    const changingEmail = !me.is_admin && newEmail && newEmail !== String(person.email ?? "").toLowerCase();
    if (changingEmail && (opts.protectedEmailDomains ?? []).includes(domain)) {
      return res.status(422).json({ errors: [`Email at ${domain} can only be set by an administrator`] });
    }
    // An address on the Wildflower staff list makes its owner staff, so the same applies to it.
    if (changingEmail && opts.isStaff && (await opts.isStaff(newEmail))) {
      return res.status(422).json({ errors: ["This email can only be set by an administrator"] });
    }
    try {
      const after = await rec.transaction(opts, async (db) => {
        const saved = await rec.updatePerson(db, opts, person, obj(req.body?.person));
        await attach(db, opts, "Person", person.id, "profile_image", obj(req.body?.person).profile_image);
        return saved;
      });
      await directoryEdited("people", person, after, me.email);
    } catch (err) {
      if (err instanceof Invalid) return res.status(422).json({ errors: err.messages });
      throw err;
    }
    res.json(await serialize(PersonSerializer, await personByExt(ctx(), String(req.params.id)), newCtx(opts, viewerParams(req))));
  });
  people.put("/:id", updatePerson);
  people.patch("/:id", updatePerson);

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
      await send(addPartnerMail(out.user, out.person as PersonRow, out.school.name, opts.frontendUrl, appName));
      res.status(201).json(await serialize(SchoolRelationshipSerializer, await findSr(out.sr.external_identifier), ctx(), { include }));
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
  const SCHOOL_COLUMNS = [
    "name", "about", "opened_on", "status", "expected_start_date", "governance_type", "max_enrollment",
    "num_classrooms", "charter_string", "directory_visible", "affiliated", "affiliation_date",
  ];

  const updateSchool = wrap(async (req, res) => {
    const school = await schoolByExt(ctx(), String(req.params.id));
    if (!school) return res.status(404).json(NOT_FOUND);
    if (!(await mayActForSchool(opts, req.mwUser, school.id))) return res.status(403).json(NOT_YOUR_SCHOOL);
    const params = obj(req.body?.school);
    const after = await rec.transaction(opts, async (db) => {
      const saved = await rec.update(db, opts, "schools", school.id, pick(params, SCHOOL_COLUMNS));
      if (Array.isArray(params.ages_served_list)) await rec.setTags(db, opts, "School", school.id, "ages_served", params.ages_served_list);
      if (params.address_attributes) await rec.saveAddress(db, opts, "School", school.id, obj(params.address_attributes));
      await attach(db, opts, "School", school.id, "logo_image", params.logo_image);
      await attach(db, opts, "School", school.id, "banner_image", params.banner_image);
      return saved;
    });
    await directoryEdited("schools", school, after, req.mwUser?.email ?? "");
    res.json(await serialize(SchoolSerializer, await schoolByExt(ctx(), school.external_identifier), ctx()));
  });
  // SSJ::InviteSchool: a new emerging school, its team and startup journey, and the founders' invitations.
  schools.post(
    "/",
    requireAdmin,
    wrap(async (req, res) => {
      let invited;
      try {
        invited = await rec.transaction(opts, (db) => inviteSchool(db, opts, obj(req.body?.school)));
      } catch (err) {
        return res.status(422).json({ message: message(err) });
      }
      for (const { user, person } of invited.users) {
        await send(ssjInviteMail(user, person as never, invited.opsGuideUser.email, opts.frontendUrl, appName));
      }
      res.json({ message: `school ${invited.school.external_identifier} invite emails sent` });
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
      return ssjInvitePartnerMail(user, person as PersonRow, inviter, guide?.email ?? null, opts.frontendUrl, appName);
    }
    return openTlInvitePartnerMail(user, person as PersonRow, inviter, school.name, opts.frontendUrl, appName);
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
      await send(await invitationMail(school, out.user, out.person, req));
      res.json(await schoolResponse(school.external_identifier));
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
      await send(await invitationMail(school, user, person, req));
      res.json(await schoolResponse(school.external_identifier));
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

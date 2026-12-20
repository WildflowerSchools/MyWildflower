// Wildflower staff: one list for the whole app (decided Dec 15 2026).
//
// A person is Wildflower staff when they have an active row in Field Guide's central service table. Field Guide
// answers GET /api/integrations/mywildflower/v1/staff with { staff: [{ personId, name, emails: [string] }] }, and
// this file copies every address of every person into platform.program_staff (the table keeps its older name).
// Postgres reads the list in wf_is_staff() and wf_is_program_staff() (sql/038_staff_list.sql); the Library's Staff
// tab, the Claude connector and MyWildflower's "may act for this school" check read it through the helpers below.
//
// The copy runs at startup and every hour. A failed call, an unreadable answer or an empty list is logged and the
// list already in the database is kept, so a Field Guide outage never takes anyone's access away.

import { isStaging, stagingFieldGuideTarget } from "../staging";
import { asSystem } from "./db";
import { fieldGuide, fieldGuideConfigured } from "./fieldguide";

export interface StaffPerson { personId: string; name: string | null; emails: string[] }

export class StaffListError extends Error {
  constructor(public status: number, message: string) { super(message); }
}

const EMAIL = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;
const MAX_PEOPLE = 2000;

/** Check Field Guide's answer. Anything other than a non-empty list of people with addresses is refused. */
export function parseStaffList(body: unknown): StaffPerson[] {
  const list = (body as { staff?: unknown } | null)?.staff;
  if (!Array.isArray(list)) throw new StaffListError(502, "Field Guide's staff list was not in the expected form; nothing was changed.");
  if (!list.length) throw new StaffListError(502, "Field Guide's staff list was empty; nothing was changed.");
  if (list.length > MAX_PEOPLE) throw new StaffListError(502, `Field Guide's staff list is too long (${list.length}); nothing was changed.`);
  const people: StaffPerson[] = [];
  for (const p of list as any[]) {
    const personId = p?.personId != null ? String(p.personId).slice(0, 100) : "";
    const emails = Array.isArray(p?.emails)
      ? Array.from(new Set<string>(p.emails.filter((e: unknown) => typeof e === "string").map((e: string) => e.trim().toLowerCase()).filter((e: string) => EMAIL.test(e))))
      : [];
    if (!personId || !emails.length) continue; // a person without a usable address cannot sign in as staff anyway
    people.push({ personId, name: typeof p?.name === "string" ? p.name.slice(0, 200) : null, emails });
  }
  if (!people.length) throw new StaffListError(502, "Field Guide's staff list had no usable addresses; nothing was changed.");
  return people;
}

/** Replace the whole list at once, in one transaction. An empty list is refused. Returns who was added and removed. */
export async function replaceStaffList(people: StaffPerson[]) {
  const rows = new Map<string, StaffPerson>();
  for (const p of people) for (const e of p.emails) if (!rows.has(e)) rows.set(e, p);
  if (!rows.size) throw new StaffListError(400, "The staff list is empty; nothing was changed.");
  return asSystem(async (q) => {
    const before = (await q<{ email: string }>("SELECT email FROM program_staff")).map((r) => r.email);
    await q("DELETE FROM program_staff");
    for (const [email, p] of Array.from(rows)) {
      await q(
        "INSERT INTO program_staff (email, fg_person_id, name, source, synced_at) VALUES ($1, $2, $3, 'field_guide', now())",
        [email, p.personId, p.name],
      );
    }
    const now = Array.from(rows.keys());
    return { count: now.length, people: people.length, added: now.filter((e) => !before.includes(e)), removed: before.filter((e) => !rows.has(e)) };
  });
}

/** Read the list from Field Guide and replace ours with it. Throws (and changes nothing) when that fails. */
export async function syncStaffFromFieldGuide() {
  const body = await fieldGuide("GET", "/staff");
  return replaceStaffList(parseStaffList(body));
}

/** Whether this app user (users.id) is on the staff list, by any of their verified sign-in addresses. */
export async function isStaffUser(userId: string | null | undefined): Promise<boolean> {
  if (!userId || !/^[0-9a-f-]{36}$/i.test(userId)) return false;
  const [r] = await asSystem((q) => q<{ ok: boolean }>("SELECT wf_is_staff_user($1::uuid) AS ok", [userId]));
  return r?.ok === true;
}

/** Whether this address is on the staff list. For sign-ins that have already proved the address (MyWildflower's). */
export async function isStaffEmail(email: string | null | undefined): Promise<boolean> {
  const e = (email ?? "").trim().toLowerCase();
  if (!e) return false;
  const rows = await asSystem((q) => q("SELECT 1 FROM program_staff WHERE email = $1 LIMIT 1", [e]));
  return rows.length > 0;
}

let timer: NodeJS.Timeout | null = null;
let running = false;

/** One copy from Field Guide; failures are logged and leave the current list in place. */
export async function runStaffSync(): Promise<void> {
  if (running) return;
  running = true;
  try {
    // The dedicated sandbox intentionally has no Foundation staff. Confirm the
    // authenticated read without replacing the tester list with an empty roster.
    const body = await fieldGuide("GET", "/staff");
    if (isStaging() && stagingFieldGuideTarget()?.instanceId && Array.isArray(body?.staff) && body.staff.length === 0) {
      console.info("[staging] Field Guide verified. Empty demo roster, existing staff access preserved.");
      return;
    }
    const r = await replaceStaffList(parseStaffList(body));
    console.log(`[staff] staff list copied from Field Guide: ${r.people} people, ${r.count} addresses (+${r.added.length} -${r.removed.length})`);
  } catch (e: any) {
    console.error("[staff] staff list not updated; keeping the current list:", e?.message ?? e);
  } finally {
    running = false;
  }
}

/**
 * Copy the staff list at startup (once the database is ready) and every hour. It is a read from Field Guide, so it
 * also runs on the staging copy, which needs the same list to know who is staff.
 */
export function startStaffSync(ready: () => boolean, everyMs = 60 * 60_000): void {
  if (timer || !fieldGuideConfigured()) return;
  const first = setInterval(() => {
    if (!ready()) return;
    clearInterval(first);
    void runStaffSync();
  }, 5_000);
  first.unref?.();
  timer = setInterval(() => { if (ready()) void runStaffSync(); }, everyMs);
  timer.unref?.();
}

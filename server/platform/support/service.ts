// Support@: a school asks Wildflower for help, and the request is tracked until it is done. The web
// routes (./routes.ts) and Claude's tools (./tools.ts) both call these functions as the signed-in
// person; who may see or change what is decided in Postgres (sql/010_support.sql).

import { asSystem, asUser, type Q } from "../db";
import { escapeHtml, sendMail } from "../mail";

export const TOPICS = ["finance", "enrollment", "facilities", "compliance", "people", "board", "technology", "startup", "bookkeeping", "other"] as const;
export const TOPIC_LABEL: Record<(typeof TOPICS)[number], string> = {
  finance: "Finance, budget and the books", enrollment: "Enrollment and families", facilities: "Facilities and space",
  compliance: "Licensing, compliance and filings", people: "Hiring, payroll and staff", board: "Board and governance",
  technology: "Technology and accounts", startup: "Startup Journey", bookkeeping: "Ask a bookkeeper", other: "Something else",
};
export const STATUSES = ["new", "in_progress", "waiting_on_school", "done"] as const;
export type Topic = (typeof TOPICS)[number];
export type Status = (typeof STATUSES)[number];

export class SupportError extends Error {
  constructor(public status: number, message: string) { super(message); }
}
export interface Person { userId: string; email: string; name?: string | null }

const isId = (v: unknown): v is string => typeof v === "string" && /^[0-9a-f-]{36}$/i.test(v);
const text = (v: unknown, field: string, max: number, required = true): string | null => {
  const t = typeof v === "string" ? v.trim() : "";
  if (!t) { if (required) throw new SupportError(400, `${field} is needed.`); return null; }
  if (t.length > max) throw new SupportError(400, `${field} is too long (${max.toLocaleString("en-US")} characters at most).`);
  return t;
};
const email = (v: unknown, field: string): string | null => {
  if (v === null || v === "" || v === undefined) return null;
  const t = typeof v === "string" ? v.trim().toLowerCase() : "";
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(t) || t.length > 320) throw new SupportError(400, `${field} must be an email address.`);
  return t;
};

function explain(e: any): never {
  if (e instanceof SupportError) throw e;
  const msg = e?.message ?? "";
  if (e?.code === "42501" || /row-level security/.test(msg)) {
    throw new SupportError(403, /Only the support team|A school can/.test(msg) ? msg : "You can't do that on this request.");
  }
  if (e?.code === "23514") throw new SupportError(400, "That value isn't allowed here.");
  throw e;
}
async function run<T>(userId: string, fn: (q: Q) => Promise<T>): Promise<T> {
  try { return await asUser(userId, fn); } catch (e) { explain(e); }
}

const siteBase = () => process.env.APP_BASE_URL?.replace(/\/+$/, "") || ((process.env.REPLIT_DOMAINS ?? process.env.REPLIT_DEV_DOMAIN ?? "").split(",")[0].trim() ? `https://${(process.env.REPLIT_DOMAINS ?? process.env.REPLIT_DEV_DOMAIN ?? "").split(",")[0].trim()}` : "http://localhost:5000");
export const requestLink = (r: { schoolKey: string; id: string }) => `${siteBase()}/school/${encodeURIComponent(r.schoolKey)}/support/${r.id}`;
export const queueLink = (id: string) => `${siteBase()}/admin/support?id=${id}`;

const COLUMNS = `r.id, r.number, r.school_key, r.school_name, r.created_by, r.requester_email, r.requester_name, r.topic, r.title,
  r.body, r.page_path, r.share_with_network, r.status, r.assigned_email, r.last_activity_at, r.done_at, r.created_at, r.updated_at,
  (SELECT count(*)::int FROM support_messages m WHERE m.request_id = r.id AND NOT m.internal) AS replies`;
function shape(r: any) {
  return {
    id: r.id, number: Number(r.number), schoolKey: r.school_key, schoolName: r.school_name,
    requester: { userId: r.created_by, email: r.requester_email, name: r.requester_name },
    topic: r.topic as Topic, topicLabel: TOPIC_LABEL[r.topic as Topic] ?? r.topic, title: r.title, body: r.body, pagePath: r.page_path,
    shareWithNetwork: (r.share_with_network ?? null) as Share | null, shareLabel: r.share_with_network ? SHARE_LABEL[r.share_with_network as Share] : null,
    status: r.status as Status, assignedEmail: r.assigned_email, replies: r.replies ?? 0,
    lastActivityAt: r.last_activity_at, doneAt: r.done_at, createdAt: r.created_at, updatedAt: r.updated_at,
  };
}
export type SupportRequest = ReturnType<typeof shape>;

/** What the signed-in person can do here: their schools, and whether they work the team's queue. */
export async function whoAmI(userId: string) {
  return run(userId, async (q) => {
    const [r] = await q<{ team: boolean; admin: boolean }>("SELECT wf_is_support_team() AS team, wf_is_feedback_admin() AS admin");
    const schools = await q<{ k: string }>("SELECT k FROM wf_my_school_keys() k");
    return { isTeam: !!r?.team, isAdmin: !!r?.admin, schoolKeys: schools.map((s) => s.k), topics: TOPICS.map((t) => ({ key: t, label: TOPIC_LABEL[t] })) };
  });
}

async function ownerFor(topic: string): Promise<{ email: string; name: string | null } | null> {
  const rows = await asSystem((q) => q<{ topic: string; email: string; name: string | null }>(
    "SELECT topic, email, name FROM support_owners WHERE topic IN ($1, 'default')", [topic]));
  return rows.find((r) => r.topic === topic) ?? rows.find((r) => r.topic === "default") ?? null;
}

async function notify(to: string | null | undefined, subject: string, lines: string[], link: string) {
  if (!to) return;
  const body = lines.join("\n\n");
  try {
    await sendMail({
      to, subject,
      text: `${body}\n\n${link}`,
      html: `${lines.map((l) => `<p>${escapeHtml(l).replace(/\n/g, "<br>")}</p>`).join("")}<p><a href="${escapeHtml(link)}">Open the request</a></p>`,
    });
  } catch (e: any) {
    console.error("[support] email not sent:", e?.message ?? e);
  }
}
const excerpt = (s: string) => (s.length > 1200 ? `${s.slice(0, 1200)}…` : s);

export const SHARES = ["yes", "no", "not_sure"] as const;
export type Share = (typeof SHARES)[number];
export const SHARE_LABEL: Record<Share, string> = { yes: "Yes, share it", no: "No, keep it private", not_sure: "Not sure" };
export interface NewRequest { schoolKey: unknown; schoolName?: unknown; topic: unknown; title: unknown; body: unknown; pagePath?: unknown; shareWithNetwork?: unknown }

export async function createRequest(who: Person, n: NewRequest): Promise<SupportRequest> {
  const schoolKey = text(n.schoolKey, "The school", 100)!;
  const topic = String(n.topic ?? "");
  if (!TOPICS.includes(topic as Topic)) throw new SupportError(400, "Choose what the request is about.");
  const title = text(n.title, "A short summary", 300)!;
  const body = text(n.body, "What you need", 20_000)!;
  const share = n.shareWithNetwork == null || n.shareWithNetwork === "" ? null : String(n.shareWithNetwork);
  if (share !== null && !SHARES.includes(share as Share)) throw new SupportError(400, "Choose yes, no or not sure for sharing with the network.");
  const req = await run(who.userId, async (q) => {
    const [mine] = await q<{ ok: boolean }>("SELECT $1 IN (SELECT wf_my_school_keys()) OR wf_is_support_team() AS ok", [schoolKey]);
    if (!mine?.ok) throw new SupportError(403, "You can ask for help for your own school only.");
    const [row] = await q(
      `INSERT INTO support_requests (school_key, school_name, created_by, requester_email, requester_name, topic, title, body, page_path, share_with_network)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10) RETURNING id`,
      [schoolKey, text(n.schoolName, "The school's name", 300, false), who.userId, who.email.toLowerCase(), who.name ?? null, topic, title, body, text(n.pagePath, "Page", 2000, false), share],
    );
    const [full] = await q(`SELECT ${COLUMNS} FROM support_requests r WHERE r.id = $1`, [row.id]);
    return shape(full);
  });
  const owner = await ownerFor(topic);
  await notify(owner?.email, `Support@ #${req.number}: ${req.title}`, [
    `${req.requester.name || req.requester.email}${req.schoolName ? ` (${req.schoolName})` : ""} asked for help with ${req.topicLabel.toLowerCase()}.`,
    excerpt(req.body),
    ...(req.shareLabel ? [`Share with the network: ${req.shareLabel}.`] : []),
  ], queueLink(req.id));
  return req;
}

export interface ListOptions { status?: string | string[]; topic?: string | string[]; schoolKey?: string; assigned?: string; search?: string; page?: number; limit?: number }
const listOf = (v: string | string[] | undefined, allowed: readonly string[]) => {
  if (v === undefined || v === "") return null;
  const items = (Array.isArray(v) ? v : String(v).split(",")).map((s) => s.trim()).filter(Boolean);
  const bad = items.filter((s) => !allowed.includes(s));
  if (bad.length) throw new SupportError(400, `Unknown value: ${bad.join(", ")}`);
  return items.length ? items : null;
};

/** Requests the person can see, most recently active first. The team sees every school's; others their schools'. */
export async function listRequests(userId: string, o: ListOptions = {}) {
  const status = o.status === "all" ? null : listOf(o.status ?? ["new", "in_progress", "waiting_on_school"], STATUSES);
  const topic = listOf(o.topic, TOPICS);
  const limit = Math.min(Math.max(Math.trunc(o.limit ?? 25), 1), 100);
  const page = Math.max(Math.trunc(o.page ?? 1), 1);
  const where: string[] = [];
  const params: unknown[] = [];
  const add = (sql: string, v: unknown) => { params.push(v); where.push(sql.replace("?", `$${params.length}`)); };
  if (status) add("r.status = ANY(?)", status);
  if (topic) add("r.topic = ANY(?)", topic);
  if (o.schoolKey) add("r.school_key = ?", o.schoolKey);
  if (o.assigned === "none") where.push("r.assigned_email IS NULL");
  else if (o.assigned) add("r.assigned_email = ?", o.assigned.toLowerCase());
  if (o.search?.trim()) {
    params.push(`%${o.search.trim().replace(/[\\%_]/g, (c) => `\\${c}`)}%`);
    const n = `$${params.length}`;
    where.push(`(r.title ILIKE ${n} OR r.body ILIKE ${n} OR r.school_name ILIKE ${n} OR r.requester_email ILIKE ${n} OR r.requester_name ILIKE ${n})`);
  }
  const w = where.length ? `WHERE ${where.join(" AND ")}` : "";
  return run(userId, async (q) => {
    const [{ total }] = await q<{ total: number }>(`SELECT count(*)::int AS total FROM support_requests r ${w}`, params);
    const rows = await q(`SELECT ${COLUMNS} FROM support_requests r ${w} ORDER BY r.last_activity_at DESC LIMIT ${limit} OFFSET ${(page - 1) * limit}`, params);
    const [me] = await q<{ team: boolean }>("SELECT wf_is_support_team() AS team");
    return { items: rows.map(shape), total, page, limit, isTeam: !!me?.team };
  });
}

/** One request with its conversation (internal notes only for the team). */
export async function getRequest(userId: string, id: string) {
  if (!isId(id)) throw new SupportError(404, "No such request.");
  return run(userId, async (q) => {
    const [row] = await q(`SELECT ${COLUMNS} FROM support_requests r WHERE r.id = $1`, [id]);
    if (!row) throw new SupportError(404, "No such request, or it isn't your school's.");
    const messages = await q(`SELECT id, author_email, author_name, from_team, internal, body, created_at FROM support_messages WHERE request_id = $1 ORDER BY created_at`, [id]);
    const [me] = await q<{ team: boolean }>("SELECT wf_is_support_team() AS team");
    return {
      ...shape(row), isTeam: !!me?.team,
      messages: messages.map((m: any) => ({ id: m.id, author: { email: m.author_email, name: m.author_name }, fromTeam: m.from_team, internal: m.internal, body: m.body, createdAt: m.created_at })),
    };
  });
}

/** Add a reply (or, for the team, an internal note). The other side hears about replies by email. */
export async function addMessage(who: Person, id: string, m: { body: unknown; internal?: unknown }) {
  if (!isId(id)) throw new SupportError(404, "No such request.");
  const body = text(m.body, "A reply", 20_000)!;
  const internal = m.internal === true;
  const r = await run(who.userId, async (q) => {
    const [row] = await q(`SELECT ${COLUMNS} FROM support_requests r WHERE r.id = $1`, [id]);
    if (!row) throw new SupportError(404, "No such request, or it isn't your school's.");
    const [msg] = await q<{ from_team: boolean }>(
      "INSERT INTO support_messages (request_id, created_by, author_email, author_name, internal, body) VALUES ($1, $2, $3, $4, $5, $6) RETURNING from_team",
      [id, who.userId, who.email.toLowerCase(), who.name ?? null, internal, body]);
    const [after] = await q(`SELECT ${COLUMNS} FROM support_requests r WHERE r.id = $1`, [id]);
    return { req: shape(after), fromTeam: !!msg?.from_team };
  });
  if (!internal) {
    const author = who.name || who.email;
    if (r.fromTeam) {
      await notify(r.req.requester.email, `Re: Support@ #${r.req.number}: ${r.req.title}`, [`${author} from Wildflower replied:`, excerpt(body)], requestLink(r.req));
    } else {
      const to = r.req.assignedEmail || (await ownerFor(r.req.topic))?.email;
      await notify(to, `Re: Support@ #${r.req.number}: ${r.req.title}`, [`${author}${r.req.schoolName ? ` (${r.req.schoolName})` : ""} replied:`, excerpt(body)], queueLink(r.req.id));
    }
  }
  return getRequest(who.userId, id);
}

/** Change status or who it's assigned to. A school can only mark its request done or reopen it. */
export async function updateRequest(who: Person, id: string, c: { status?: unknown; assignedEmail?: unknown }) {
  if (!isId(id)) throw new SupportError(404, "No such request.");
  const sets: string[] = [];
  const params: unknown[] = [id];
  if (c.status !== undefined) {
    if (!STATUSES.includes(c.status as Status)) throw new SupportError(400, "Status must be new, in_progress, waiting_on_school or done.");
    params.push(c.status); sets.push(`status = $${params.length}`);
  }
  if (c.assignedEmail !== undefined) { params.push(email(c.assignedEmail, "Assigned to")); sets.push(`assigned_email = $${params.length}`); }
  if (!sets.length) throw new SupportError(400, "Nothing to change.");
  const before = await getRequest(who.userId, id);
  const r = await run(who.userId, async (q) => {
    const [row] = await q(`UPDATE support_requests r SET ${sets.join(", ")} WHERE r.id = $1 RETURNING ${COLUMNS}`, params);
    if (!row) throw new SupportError(404, "No such request, or it isn't your school's.");
    return shape(row);
  });
  if (r.assignedEmail && r.assignedEmail !== before.assignedEmail && r.assignedEmail !== who.email.toLowerCase()) {
    await notify(r.assignedEmail, `Assigned to you: Support@ #${r.number}: ${r.title}`, [`${who.name || who.email} assigned you this request${r.schoolName ? ` from ${r.schoolName}` : ""}.`, excerpt(r.body)], queueLink(r.id));
  }
  return getRequest(who.userId, id);
}

/** Who owns each topic (the team can read; administrators change). */
export async function listOwners(userId: string) {
  return run(userId, async (q) => {
    const [me] = await q<{ team: boolean; admin: boolean }>("SELECT wf_is_support_team() AS team, wf_is_feedback_admin() AS admin");
    if (!me?.team) throw new SupportError(403, "Only the support team sees who owns each topic.");
    const rows = await q<{ topic: string; email: string; name: string | null }>("SELECT topic, email, name FROM support_owners ORDER BY topic");
    return {
      canEdit: !!me.admin,
      owners: ["default", ...TOPICS].map((t) => {
        const o = rows.find((r) => r.topic === t);
        return { topic: t, label: t === "default" ? "Anything without its own owner" : TOPIC_LABEL[t as Topic], email: o?.email ?? null, name: o?.name ?? null };
      }),
    };
  });
}

export async function setOwner(userId: string, topic: string, o: { email: unknown; name?: unknown }) {
  if (topic !== "default" && !TOPICS.includes(topic as Topic)) throw new SupportError(400, "Unknown topic.");
  const e = email(o.email, "Owner");
  await run(userId, async (q) => {
    const [me] = await q<{ admin: boolean }>("SELECT wf_is_feedback_admin() AS admin");
    if (!me?.admin) throw new SupportError(403, "Only MyWildflower administrators change who owns each topic.");
    if (e) {
      await q(`INSERT INTO support_owners (topic, email, name) VALUES ($1, $2, $3)
               ON CONFLICT (topic) DO UPDATE SET email = EXCLUDED.email, name = EXCLUDED.name`, [topic, e, text(o.name, "Name", 300, false)]);
    } else {
      await q("DELETE FROM support_owners WHERE topic = $1", [topic]);
    }
  });
  return listOwners(userId);
}

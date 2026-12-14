// In-app forms: answers to the Startup Journey's surveys and request forms (./defs.ts). The school's own people fill
// them in as themselves (RLS in sql/027_forms.sql); a draft saves as you go, one per person per form. Submitting a
// request form opens a Support@ request with the answers, so the team works it in its queue.

import { asUser, type Q } from "../db";
import * as support from "../support/service";
import { FORMS, formByKey, type Field, type FormDef } from "./defs";
import { blockedBy, knownAnswers, type Known } from "./known";

export type Person = { userId: string; email: string; name?: string | null };
export class FormError extends Error { constructor(public status: number, message: string) { super(message); } }

const COLS = `id, school_key AS "schoolKey", school_name AS "schoolName", form_key AS "formKey", status, answers,
  by_email AS "byEmail", by_name AS "byName", support_request_id AS "supportRequestId", submitted_at AS "submittedAt", updated_at AS "updatedAt"`;

async function mustBeAtSchool(q: Q, schoolKey: string) {
  const ok = await q<{ ok: boolean }>("SELECT $1 IN (SELECT wf_my_school_keys()) AS ok", [schoolKey]);
  if (!ok[0]?.ok) throw new FormError(403, "Only people at this school can fill in its forms.");
}
const must = (key: string): FormDef => { const f = formByKey(key); if (!f) throw new FormError(404, "No such form."); return f; };

/** Keeps only answers to the form's own questions, in the right shape. With strict, required ones must be there. */
export function clean(def: FormDef, raw: any, strict: boolean, known: Known = {}): Record<string, unknown> {
  const a = raw && typeof raw === "object" ? raw : {};
  const out: Record<string, unknown> = {};
  const str = (v: unknown, max: number, f: Field) => {
    const s = v == null ? "" : String(v).trim();
    if (s.length > max) throw new FormError(400, `"${f.label}" is too long.`);
    return s;
  };
  for (const f of def.fields) {
    // An answer kept elsewhere is that answer, whatever was typed.
    if (known[f.key]) { out[f.key] = known[f.key].value; continue; }
    const v = a[f.key];
    let val: unknown = null;
    switch (f.type) {
      case "text": case "email": case "long": {
        const s = str(v, f.type === "long" ? 5000 : 300, f);
        if (s && f.type === "email" && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(s)) throw new FormError(400, `"${f.label}" doesn't look like an email address.`);
        val = s || null; break;
      }
      case "date": {
        const s = str(v, 10, f);
        if (s && (!/^\d{4}-\d{2}-\d{2}$/.test(s) || Number.isNaN(Date.parse(s)))) throw new FormError(400, `"${f.label}" needs a date.`);
        val = s || null; break;
      }
      case "yesno": val = v === true || v === "yes" ? "yes" : v === false || v === "no" ? "no" : null; break;
      case "choice": val = f.options!.includes(String(v)) ? String(v) : null; break;
      case "multi": { const l = Array.isArray(v) ? v.map(String).filter((x) => f.options!.includes(x)) : []; val = l.length ? Array.from(new Set(l)) : null; break; }
      case "checklist": {
        const o = v && typeof v === "object" ? v : {};
        const m: Record<string, string> = {};
        for (const row of f.options!) if (f.columns!.includes(String(o[row]))) m[row] = String(o[row]);
        val = Object.keys(m).length ? m : null;
        if (strict && f.required && Object.keys(m).length < f.options!.length) throw new FormError(400, `Please answer every line of "${f.label}".`);
        break;
      }
      case "people": {
        const l = (Array.isArray(v) ? v : []).slice(0, 8).map((p: any) => ({ name: str(p?.name, 200, f), email: str(p?.email, 320, f).toLowerCase() }))
          .filter((p) => p.name || p.email);
        for (const p of l) if (p.email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(p.email)) throw new FormError(400, `${p.email} doesn't look like an email address.`);
        val = l.length ? l : null; break;
      }
    }
    if (strict && f.required && val == null) throw new FormError(400, `Please answer "${f.label}".`);
    if (val != null) out[f.key] = val;
  }
  return out;
}

/** The answers as plain text, for the Support@ request and the team. */
export function asText(def: FormDef, answers: Record<string, unknown>): string {
  const lines: string[] = [];
  for (const f of def.fields) {
    const v = answers[f.key];
    if (v == null) continue;
    let s: string;
    if (f.type === "checklist") s = "\n" + Object.entries(v as Record<string, string>).map(([k, x]) => `  - ${k}: ${x}`).join("\n");
    else if (f.type === "people") s = "\n" + (v as Array<{ name: string; email: string }>).map((p) => `  - ${[p.name, p.email].filter(Boolean).join(", ")}`).join("\n");
    else if (Array.isArray(v)) s = v.join(", ");
    else if (f.type === "yesno") s = v === "yes" ? "Yes" : "No";
    else s = String(v);
    lines.push(`${f.label}: ${s}`);
  }
  return lines.join("\n");
}

export const catalog = () => FORMS.map((f) => ({ key: f.key, title: f.title, kind: f.kind, intro: f.intro, replaces: f.replaces, fields: f.fields.map((x) => ({ key: x.key, label: x.label })) }));

/** A form, your draft of it, and what the school has sent before. */
export async function getForm(p: Person, schoolKey: string, key: string) {
  const def = must(key);
  const got = await asUser(p.userId, async (q) => {
    await mustBeAtSchool(q, schoolKey);
    const [draft] = await q(`SELECT ${COLS} FROM form_responses WHERE school_key = $1 AND form_key = $2 AND created_by = $3 AND status = 'draft'`, [schoolKey, key, p.userId]);
    const sent = await q(`SELECT ${COLS} FROM form_responses WHERE school_key = $1 AND form_key = $2 AND status = 'submitted' ORDER BY submitted_at DESC LIMIT 20`, [schoolKey, key]);
    return { form: def, draft: draft ?? null, sent };
  });
  const [known, blocked] = await Promise.all([knownAnswers(p, schoolKey, def), blockedBy(p, schoolKey, def)]);
  return { ...got, known, blockedBy: blocked };
}

export async function saveDraft(p: Person, schoolKey: string, key: string, b: any) {
  const def = must(key);
  const known = await knownAnswers(p, schoolKey, def);
  const raw = { ...(b?.answers ?? {}) };
  for (const k of Object.keys(known)) delete raw[k];
  const answers = clean(def, raw, false);
  return asUser(p.userId, async (q) => {
    await mustBeAtSchool(q, schoolKey);
    const [r] = await q(`INSERT INTO form_responses(school_key, school_name, form_key, answers, created_by, by_email, by_name)
      VALUES ($1, $2, $3, $4, $5, $6, $7)
      ON CONFLICT (school_key, form_key, created_by) WHERE status = 'draft'
      DO UPDATE SET answers = EXCLUDED.answers, school_name = coalesce(EXCLUDED.school_name, form_responses.school_name), updated_at = now()
      RETURNING ${COLS}`, [schoolKey, b?.schoolName ? String(b.schoolName).slice(0, 300) : null, key, JSON.stringify(answers), p.userId, p.email.toLowerCase(), p.name ?? null]);
    return r;
  });
}

/** Sends the form. A request form opens a Support@ request with the answers. */
export async function submit(p: Person, schoolKey: string, key: string, b: any) {
  const def = must(key);
  const blocked = await blockedBy(p, schoolKey, def);
  if (blocked) throw new FormError(409, `Not yet: ${blocked.text}`);
  const answers = clean(def, b?.answers, true, await knownAnswers(p, schoolKey, def));
  const schoolName = b?.schoolName ? String(b.schoolName).slice(0, 300) : null;
  const row = await asUser(p.userId, async (q) => {
    await mustBeAtSchool(q, schoolKey);
    await q(`DELETE FROM form_responses WHERE school_key = $1 AND form_key = $2 AND created_by = $3 AND status = 'draft'`, [schoolKey, key, p.userId]);
    const [r] = await q<any>(`INSERT INTO form_responses(school_key, school_name, form_key, status, answers, created_by, by_email, by_name, submitted_at)
      VALUES ($1, $2, $3, 'submitted', $4, $5, $6, $7, now()) RETURNING ${COLS}`,
      [schoolKey, schoolName, key, JSON.stringify(answers), p.userId, p.email.toLowerCase(), p.name ?? null]);
    return r;
  });
  if (def.kind !== "request") return { response: row, request: null };
  const req = await support.createRequest({ userId: p.userId, email: p.email, name: p.name ?? null }, {
    schoolKey, schoolName, topic: def.topic, title: def.title,
    body: `${def.title}, sent from the form in MyWildflower.\n\n${asText(def, answers)}`, pagePath: `/school/${schoolKey}/forms/${key}`,
  });
  const linked = await asUser(p.userId, async (q) => (await q(`UPDATE form_responses SET support_request_id = $2 WHERE id = $1 RETURNING ${COLS}`, [row.id, req.id]))[0]);
  return { response: linked, request: { id: req.id, number: req.number } };
}

/** For the support team: every submitted form, newest first. */
/** One submitted response, for its school's people or the support team (RLS decides). Used to prefill an agreement. */
export async function getResponse(p: Person, id: string) {
  if (!/^[0-9a-f-]{36}$/i.test(id)) throw new FormError(404, "No such response.");
  const [row] = await asUser(p.userId, (q) => q(`SELECT ${COLS} FROM form_responses WHERE id = $1 AND status = 'submitted'`, [id]));
  if (!row) throw new FormError(404, "No such response, or you can't see it.");
  return { response: row };
}

export async function teamList(p: Person, opts: { form?: string; limit?: number } = {}) {
  return asUser(p.userId, async (q) => {
    const [me] = await q<{ team: boolean }>("SELECT wf_is_support_team() AS team");
    if (!me?.team) throw new FormError(403, "Only the support team sees every school's forms.");
    const form = opts.form && formByKey(opts.form) ? opts.form : null;
    const rows = await q(`SELECT ${COLS} FROM form_responses WHERE status = 'submitted' ${form ? "AND form_key = $2" : ""} ORDER BY submitted_at DESC LIMIT $1`,
      form ? [Math.min(opts.limit ?? 100, 500), form] : [Math.min(opts.limit ?? 100, 500)]);
    return { responses: rows, forms: catalog() };
  });
}

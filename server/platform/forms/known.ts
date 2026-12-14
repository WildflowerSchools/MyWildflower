// What an in-app form's questions already have an answer to (Dec 14 2026: forms don't ask again what Field Guide or the
// Startup Journey holds). A question with a `from` shows the known answer, read-only, with where to change it; the
// server puts that answer in the response itself, so the support team sees what Field Guide says, not what was typed.

import { fgContext, type Context } from "../filings/service";
import type { Field, FormDef, KnownSource } from "./defs";

export interface KnownAnswer { value: unknown; shown: string; from: string; changeAt: { label: string; link: string } }
export type Known = Record<string, KnownAnswer>;
type Who = { userId: string; email: string };

const factValue = (ctx: Context, key: string): unknown => ctx.facts.find((f) => f.key === key)?.inForce?.value ?? null;
const sameEmail = (a?: string | null, b?: string | null) => !!a && !!b && a.trim().toLowerCase() === b.trim().toLowerCase();

/** Field Guide's program choices, as the Transparent Classroom age levels. */
const AGES: Array<[RegExp, string]> = [
  [/nido|infant/i, "Infant"], [/toddler/i, "Toddler"], [/primary|children'?s house/i, "Primary"],
  [/lower el/i, "Lower Elementary"], [/upper el/i, "Upper Elementary"], [/adolescen|junior high|middle/i, "Adolescent"],
];

function answer(src: KnownSource, f: Field, ctx: Context, who: Who, school: string): KnownAnswer | null {
  const fg = ctx.school;
  const support = { label: "Wildflower (Support@), who keep it in Field Guide", link: `${school}/support` };
  const profile = { label: "your School profile", link: `${school}/profile` };
  const journey = { label: "your Startup Journey", link: `${school}/ssj` };
  switch (src) {
    case "fg.teacherLeaders": case "fg.otherTeacherLeaders": {
      if (!fg) return null;
      const tls = fg.teacherLeaders.filter((t) => src === "fg.teacherLeaders" || !sameEmail(t.email, who.email));
      if (f.type === "people") {
        return { value: tls.map((t) => ({ name: t.name, email: (t.email ?? "").toLowerCase() })), shown: tls.map((t) => t.name).join(", ") || "None",
          from: "Field Guide (teacher leaders)", changeAt: support };
      }
      // "Have you found a co-leader?": none is an answer too, once Field Guide has the school.
      return { value: tls.map((t) => t.name).join(", ") || "No", shown: tls.map((t) => t.name).join(", ") || "Not yet", from: "Field Guide (teacher leaders)", changeAt: support };
    }
    case "fg.mailingAddress": {
      const a = fg?.school.addresses?.mailing ?? null;
      return a ? { value: a, shown: a, from: "Field Guide (school locations)", changeAt: support } : null;
    }
    case "fg.affiliated": {
      if (!fg) return null;
      const stage = String(fg.school.stage ?? "").toLowerCase(), status = String(fg.school.status ?? "").toLowerCase();
      const signed = stage === "startup" || /^year/.test(stage) || status === "open";
      if (!signed) return null; // not signed yet is the teacher leader's to say (it may be on its way)
      const value = f.type === "yesno" ? "yes" : "Yes";
      return { value, shown: "Yes", from: "Field Guide (the school is past the Membership Agreement)", changeAt: journey };
    }
    case "fact.visioningAdvice": case "fact.planningAdvice": {
      const on = factValue(ctx, src === "fact.visioningAdvice" ? "visioningAdviceCompletedOn" : "planningAdviceCompletedOn");
      return on ? { value: "yes", shown: `Yes, completed ${on}`, from: "Field Guide (Startup Journey milestone)", changeAt: journey } : null;
    }
    case "fact.firstYear": {
      const y = Number(factValue(ctx, "firstYear"));
      return Number.isInteger(y) && y > 2000 ? { value: `Fall ${y}`, shown: `Fall ${y}`, from: "your School profile (first year)", changeAt: profile } : null;
    }
    case "fact.ages": {
      const p = factValue(ctx, "program");
      const list = (Array.isArray(p) ? p : p ? [p] : []).map(String);
      const ages = f.options ? f.options.filter((o) => list.some((x) => AGES.some(([re, age]) => age === o && re.test(x)))) : [];
      return ages.length ? { value: ages, shown: ages.join(", "), from: "your School profile (ages you serve)", changeAt: profile } : null;
    }
  }
}

let loader: (who: Who, schoolKey: string) => Promise<Context> = fgContext;
/** Tests stand in for Field Guide. */
export function setFieldGuideLoader(fn: typeof loader) { loader = fn; }

/** The known answers to a form's questions, for this school. Never throws: without Field Guide, nothing is known. */
export async function knownAnswers(who: Who, schoolKey: string, def: FormDef, given?: Context): Promise<Known> {
  if (!def.fields.some((f) => f.from)) return {};
  let ctx: Context;
  try { ctx = given ?? await loader(who, schoolKey); } catch { return {}; }
  if (!ctx.school && !ctx.facts.length) return {};
  const school = `/school/${encodeURIComponent(schoolKey)}`;
  const out: Known = {};
  for (const f of def.fields) {
    if (!f.from) continue;
    const a = answer(f.from, f, ctx, who, school);
    if (a) out[f.key] = a;
  }
  return out;
}

/**
 * What stops the form being sent: its `needs` milestone isn't done. Only when Field Guide has the school; without it
 * the form goes and Wildflower checks (a school not yet in Field Guide can't be judged here).
 */
export async function blockedBy(who: Who, schoolKey: string, def: FormDef): Promise<{ text: string; link: string } | null> {
  if (!def.needs) return null;
  let ctx: Context;
  try { ctx = await loader(who, schoolKey); } catch { return null; }
  if (!ctx.school) return null;
  const school = `/school/${encodeURIComponent(schoolKey)}`;
  const f = def.fields.find((x) => x.from === def.needs!.from) ?? ({ key: "_", label: "", type: "yesno" } as Field);
  if (answer(def.needs.from, f, ctx, who, school)) return null;
  return { text: def.needs.text, link: `${school}/${def.needs.link}` };
}

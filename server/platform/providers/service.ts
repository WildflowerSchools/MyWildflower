// Provider cards in Wisdom: the coaches, consultants, trainers and vendors schools can turn to (Dec 14 2026: "create
// provider table, remove static cards"). Field Guide keeps them (its providers table, GET /providers on the MyWildflower
// API); this keeps the last copy read, in memory and in provider_cache, so the cards still show when Field Guide is busy
// or down. Nothing about a provider is typed in here: change it in Field Guide and the card changes.

import { asSystem } from "../db";
import { fieldGuide, fieldGuideConfigured } from "../fieldguide";
import type { CardContext, CardHit, CardSource } from "../../wisdom/mount";

export type ProviderService = { id: string; service: string; label: string; detail: string | null; startedOn: string | null; endedOn: string | null; note: string | null; current: boolean };
export type Provider = {
  id: string; kind: "person" | "organization"; personId: string | null; name: string; organizationName: string | null;
  personName: string | null; pronouns: string[] | null; headline: string; about: string | null; livedExperience: string | null;
  howToEngage: string | null; website: string | null; contactEmail: string | null; contactPhone: string | null; basedIn: string | null;
  servesStates: string[]; delivery: string | null; languages: string[]; rates: string | null; wildflowerDiscount: string | null;
  networkPartner: boolean; links: { label: string; url: string }[]; infoAsOf: string | null; lastCheckedOn: string | null;
  source: string | null; services: ProviderService[]; archived?: boolean;
};

/**
 * How providers are grouped in Wisdom: each group is a list page and sits in the map's sub-jobs. A service key belongs
 * to one group. Keys are Field Guide's (contracts/providers.ts there); a key not listed here falls in "vendors".
 */
export const GROUPS: Record<string, { title: string; one: string; description: string; subjobKeys: string[]; services: string[]; keywords: string[] }> = {
  coaches: {
    title: "Coaches", one: "Coach",
    description: "Coaches teacher leaders have worked with: individual and team coaching, Montessori coaching and school leadership, each with what they bring, how they work and what they charge.",
    subjobKeys: ["help.coaches"],
    services: ["coaching_individual", "coaching_team", "montessori_coaching", "school_administration", "assessment_360"],
    keywords: ["coach", "coaching", "mentor", "360"],
  },
  consultants: {
    title: "Consultants and trainers", one: "Consultant",
    description: "Equity consultants and trainers, conflict facilitators and mediators, staff and family educators, translators and interpreters.",
    subjobKeys: ["help.consultants"],
    services: ["equity_consulting", "equity_training", "conflict_facilitation", "mediation", "professional_development", "parent_education", "translation", "interpretation"],
    keywords: ["consultant", "consulting", "trainer", "training", "workshop", "facilitat", "mediat", "equity", "anti-bias", "antibias", "abar", "anti-racis", "professional development", "translat", "interpret"],
  },
  vendors: {
    title: "Vendors", one: "Vendor",
    description: "Companies schools use for payroll, benefits, insurance, HR, bookkeeping, school software, tuition assessment, materials and facilities.",
    subjobKeys: ["help.vendors"],
    services: ["legal", "insurance", "payroll", "benefits", "hr_support", "bookkeeping", "school_software", "financial_aid_assessment", "classroom_materials", "facilities", "other"],
    keywords: ["vendor", "payroll", "benefits", "insurance", "health plan", "hr support", "bookkeep", "accountant", "software", "tuition management", "financial aid", "materials", "supplier"],
  },
};

/** Other sub-jobs where providers of a service belong, shown as single provider cards at the top. */
const SUBJOB_SERVICES: Record<string, string[]> = {
  "culture.conflict": ["conflict_facilitation", "mediation"],
  "culture.selfmgmt": ["coaching_team", "conflict_facilitation"],
  "liberation.abar": ["equity_consulting", "equity_training"],
  "liberation.framework": ["equity_consulting", "equity_training"],
  "program.practice": ["montessori_coaching"],
  "program.materials": ["classroom_materials"],
  "team.pay": ["payroll", "benefits", "hr_support"],
  "finance.tuition": ["financial_aid_assessment", "school_software"],
  "enroll.forms": ["school_software"],
  "space.buildout": ["facilities"],
};

export const groupOf = (service: string) => Object.entries(GROUPS).find(([, g]) => g.services.includes(service))?.[0] ?? "vendors";

const FRESH_MS = 60 * 60 * 1000;
let memory: { providers: Provider[]; fetchedAt: number; stale: boolean } | null = null;
let loading: Promise<Provider[]> | null = null;
/** When Field Guide was last asked, so a busy or down Field Guide is asked again at most every few minutes. */
let lastAttempt = 0;
const RETRY_MS = 5 * 60 * 1000;

async function fromFieldGuide(): Promise<Provider[]> {
  const out: Provider[] = [];
  let after: string | null = null;
  for (let page = 0; page < 20; page++) {
    const got: { providers: Provider[]; next: string | null } = await fieldGuide("GET", `/providers?limit=500${after ? `&after=${after}` : ""}`);
    out.push(...(got.providers ?? []).filter((p) => !p.archived));
    if (!got.next) break;
    after = got.next;
  }
  return out;
}

async function fromCache(): Promise<{ providers: Provider[]; fetchedAt: number } | null> {
  const rows = await asSystem((q) => q<{ provider: Provider; fetched_at: Date }>("SELECT provider, fetched_at FROM provider_cache"));
  if (!rows.length) return null;
  return { providers: rows.map((r) => r.provider), fetchedAt: Math.min(...rows.map((r) => new Date(r.fetched_at).getTime())) };
}

async function store(providers: Provider[]): Promise<void> {
  await asSystem(async (q) => {
    await q("DELETE FROM provider_cache WHERE NOT (id = ANY($1::uuid[]))", [providers.map((p) => p.id)]);
    for (const p of providers) {
      await q(`INSERT INTO provider_cache(id, provider, fetched_at) VALUES ($1, $2::jsonb, now())
               ON CONFLICT (id) DO UPDATE SET provider = EXCLUDED.provider, fetched_at = now()`, [p.id, JSON.stringify(p)]);
    }
  });
}

/** Every current provider: from memory when fresh, else from Field Guide, else the last copy kept. */
export async function loadProviders(opts: { refresh?: boolean } = {}): Promise<{ providers: Provider[]; fetchedAt: string | null; stale: boolean }> {
  if (!memory) {
    const cached = await fromCache().catch(() => null);
    if (cached) memory = { ...cached, stale: false };
  }
  // an empty list is asked for again after a few minutes, not kept for an hour: Field Guide may not be loaded yet
  const freshFor = memory && memory.providers.length ? FRESH_MS : RETRY_MS;
  const fresh = memory && Date.now() - memory.fetchedAt < freshFor && !memory.stale;
  if ((!fresh && (!memory || Date.now() - lastAttempt > RETRY_MS)) || opts.refresh) {
    if (fieldGuideConfigured()) {
      lastAttempt = Date.now();
      loading ??= (async () => {
        try {
          const providers = await fromFieldGuide();
          await store(providers).catch((e) => console.error("provider cache not saved:", (e as Error).message));
          memory = { providers, fetchedAt: Date.now(), stale: false };
          return providers;
        } finally { loading = null; }
      })();
      try {
        // a search waits for Field Guide only when there is nothing to show yet
        if (memory?.providers.length && !opts.refresh) loading.catch((e) => console.error("providers not read from Field Guide:", (e as Error).message));
        else await loading;
      } catch (e) {
        if (!memory) throw e;
        memory.stale = true;
        console.error("providers not read from Field Guide:", (e as Error).message);
      }
    } else if (!memory) {
      throw Object.assign(new Error("MyWildflower isn't connected to Field Guide yet."), { status: 503 });
    }
  }
  return { providers: memory?.providers ?? [], fetchedAt: memory ? new Date(memory.fetchedAt).toISOString() : null, stale: memory?.stale ?? true };
}

/** For tests: forget what was read. */
export function resetProviders(): void { memory = null; loading = null; lastAttempt = 0; }

export const currentServices = (p: Provider) => p.services.filter((s) => s.current);
export const providerGroups = (p: Provider) => Array.from(new Set(currentServices(p).map((s) => groupOf(s.service))));

/** The year the facts were last checked, when nobody has checked them for over a year (shown on the card). */
export function lastCheckedYear(p: Pick<Provider, "infoAsOf" | "lastCheckedOn">, now = new Date()): string | null {
  const day = p.lastCheckedOn ?? p.infoAsOf;
  if (!day) return null;
  const age = now.getTime() - new Date(`${day}T12:00:00Z`).getTime();
  return age > 365 * 24 * 3600 * 1000 ? day.slice(0, 4) : null;
}

/** Providers who serve a state (or anywhere, when they list none) first. */
function byState(list: Provider[], state: string | null): Provider[] {
  if (!state) return list;
  const serves = (p: Provider) => !p.servesStates.length || p.servesStates.includes(state);
  return [...list.filter(serves), ...list.filter((p) => !serves(p))];
}

function providerHit(p: Provider): CardHit {
  const services = currentServices(p).map((s) => s.label);
  const old = lastCheckedYear(p);
  return {
    topic: "providers", title: p.name, label: GROUPS[providerGroups(p)[0] ?? "vendors"]?.one ?? "Provider",
    description: [p.headline, services.length ? services.join(", ") : null, old ? `Last checked ${old}` : null].filter(Boolean).join(" · "),
    state: null, stateName: null, href: `/library/provider/${p.id}`, perState: false,
  };
}

function groupHit(key: string, count: number): CardHit {
  const g = GROUPS[key]!;
  return { topic: "providers", title: `${g.title} (${count})`, description: g.description, label: "Providers", state: null, stateName: null, href: `/library/providers/${key}`, perState: false };
}

const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const startsWord = (text: string, phrase: string) => new RegExp(`(^|[^a-z0-9])${esc(phrase.toLowerCase())}`).test(text);
const fold = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();

/** Providers a search names (by name, or by every word of an organization's name). */
function named(list: Provider[], words: string): Provider[] {
  const text = ` ${fold(words)} `;
  return list.filter((p) => {
    const parts = fold(p.name).split(/[^a-z0-9']+/).filter((w) => w.length >= 3);
    if (!parts.length) return false;
    // a person by their whole name or last name; an organization by its whole name
    if (startsWord(text, fold(p.name))) return true;
    return p.kind === "person" && parts.length > 1 && new RegExp(`(^|[^a-z0-9])${esc(parts[parts.length - 1]!)}([^a-z0-9]|$)`).test(text);
  });
}

export const providerCards: CardSource = {
  key: "providers",
  async search(words: string, ctx: CardContext): Promise<CardHit[]> {
    const { providers } = await loadProviders().catch(() => ({ providers: [] as Provider[] }));
    if (!providers.length) return [];
    const text = ` ${fold(words)} `;
    const hits = byState(named(providers, words), ctx.state).slice(0, 3).map(providerHit);
    for (const [key, g] of Object.entries(GROUPS)) {
      if (!g.keywords.some((k) => startsWord(text, k))) continue;
      const count = providers.filter((p) => providerGroups(p).includes(key)).length;
      if (count) hits.push(groupHit(key, count));
    }
    return hits;
  },
  async forSubjob(subjobKey: string, ctx: CardContext): Promise<CardHit[]> {
    const { providers } = await loadProviders().catch(() => ({ providers: [] as Provider[] }));
    const hits: CardHit[] = [];
    for (const [key, g] of Object.entries(GROUPS)) {
      if (!g.subjobKeys.includes(subjobKey)) continue;
      const count = providers.filter((p) => providerGroups(p).includes(key)).length;
      if (count) hits.push(groupHit(key, count));
    }
    const services = SUBJOB_SERVICES[subjobKey];
    if (services) hits.push(...byState(providers.filter((p) => currentServices(p).some((s) => services.includes(s.service))), ctx.state).slice(0, 6).map(providerHit));
    return hits;
  },
};

// The board tool's sample resolutions as a Wisdom card source: Wisdom's search, Questions, connector and map show
// them beside documents, and each opens at /library/resolution/<key>. host.ts passes resolutionCardSource to
// mountLibrary under cards.sources. The shapes match server/wisdom/api/services/cards.ts (CardSource, CardHit).

import { RESOLUTION_TEMPLATES, type ResolutionTemplate } from "@shared/board/resolutions";

export interface ResolutionCardHit {
  topic: string; title: string; description: string; label: string;
  state: null; stateName: null; href: string; perState: false;
}

const LABEL = "Board resolution";
/** Sub-jobs that list every sample resolution at the top. */
const LIST_ALL = ["board.resolutions"];
/** Words that, on their own, mean someone is after a resolution. */
const RESOLUTION_WORDS = ["resolution", "resolutions", "resolve", "resolved", "secretary's certificate", "board vote", "board approval"];
/** Single words specific enough to lead to their sample on their own. */
const DISTINCT = new Set(["990", "furlough", "auditor", "audit", "bylaws", "signers", "payroll advance", "salary advance"]);
/** Common words that say nothing about which resolution. */
const STOP = new Set(["a", "an", "the", "and", "or", "of", "to", "for", "in", "on", "by", "with", "is", "it", "do", "i", "we", "my", "our", "how", "what", "when", "can", "need", "does", "board", "school", "sample", "template", "resolution", "resolutions"]);

/** Extra words people use for each sample, beyond its title. */
const ALIASES: Record<string, string[]> = {
  open_bank_account: ["bank account", "checking account", "bank"],
  signature_authority: ["sign checks", "signers", "signer", "signing authority", "check signers", "authorized signers"],
  contract_authority: ["sign contracts", "contract authority", "spending limit"],
  approve_budget: ["budget"],
  approve_990: ["990", "form 990", "tax return", "taxes"],
  select_auditor: ["audit", "auditor", "financial review"],
  large_contract: ["large purchase", "big contract", "vendor contract"],
  borrow: ["loan", "borrow", "line of credit", "debt"],
  approve_lease: ["lease", "landlord", "rent"],
  elect_director: ["new board member", "elect", "election", "renew term", "board term"],
  remove_director: ["remove board member", "remove director"],
  appoint_officers: ["officers", "board chair", "treasurer", "appoint"],
  remove_officer: ["remove officer", "remove chair", "remove treasurer"],
  establish_committee: ["committee", "finance committee", "audit committee"],
  advisory_committee: ["advisory committee", "advisory board", "advisors"],
  committee_members: ["committee members", "committee chair"],
  dissolve_committee: ["dissolve committee", "end committee"],
  amend_bylaws: ["bylaws", "amend bylaws", "bylaw change"],
  adopt_policy: ["adopt policy", "conflict of interest policy", "whistleblower", "document retention", "nepotism", "fiscal policies"],
  network_membership: ["membership agreement", "network membership", "affiliation agreement", "wildflower agreement"],
  secretary_certificate: ["secretary's certificate", "certificate", "certified copy", "certify"],
  tl_compensation: ["teacher leader pay", "teacher leader salary", "compensation", "salary", "raise"],
  related_party: ["related party", "conflict of interest", "pay a board member", "relative"],
  furlough: ["furlough", "reduce hours"],
  payroll_advance: ["payroll advance", "pay advance", "salary advance", "advance"],
};

const hit = (t: ResolutionTemplate): ResolutionCardHit => ({
  topic: `resolution:${t.key}`, title: t.title, description: t.when, label: LABEL,
  state: null, stateName: null, href: t.cardPath, perState: false,
});

const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const has = (text: string, phrase: string) => new RegExp(`(^|[^a-z0-9])${esc(phrase)}`).test(text);

/** Samples a search leads to, best first. Only answers when the words point at a resolution or name one closely. */
export function searchResolutions(words: string, limit = 4): ResolutionCardHit[] {
  const text = ` ${words.toLowerCase().replace(/[’']/g, "'")} `;
  const askedForResolution = RESOLUTION_WORDS.some((w) => has(text, w));
  const tokens = text.split(/[^a-z0-9']+/).filter((w) => w.length > 2 && !STOP.has(w));
  const scored = RESOLUTION_TEMPLATES.map((t) => {
    const title = t.title.toLowerCase();
    let score = 0;
    for (const a of ALIASES[t.key] ?? []) if (has(text, a)) score += a.includes(" ") || DISTINCT.has(a) ? 4 : 2;
    for (const w of tokens) if (has(title, w)) score += 1;
    if (t.dated) score -= 1;
    return { t, score };
  }).filter((x) => x.score >= (askedForResolution ? 1 : 4));
  scored.sort((a, b) => b.score - a.score);
  return scored.slice(0, limit).map((x) => hit(x.t));
}

/** Samples that belong at the top of a map sub-job. */
export function resolutionsForSubjob(subjobKey: string): ResolutionCardHit[] {
  if (LIST_ALL.includes(subjobKey)) return RESOLUTION_TEMPLATES.map(hit);
  return RESOLUTION_TEMPLATES.filter((t) => t.subjobs.slice(1).includes(subjobKey)).map(hit);
}

export const resolutionCardSource = {
  key: "board-resolutions",
  search: async (words: string) => searchResolutions(words),
  forSubjob: async (subjobKey: string) => resolutionsForSubjob(subjobKey),
};

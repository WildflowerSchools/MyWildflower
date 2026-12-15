// The board tool's catalog of sample resolutions. This is the one home for them: the board tool drafts
// from it, Claude's board tools list it, and Wisdom shows each one as a card at /library/resolution/<key>
// (in search and under the board sub-jobs) in place of the old static Library posts.
// Matt, Dec 14 2026: the sample board resolutions live in the board tool's catalog, and still show up in
// Wisdom search and categories.
//
// Wording follows the Foundation's samples in the old Library (2021 to 2024), with placeholders in
// [brackets]. Every resolution should be checked against the school's own bylaws.

import type { SourceKey } from "./content";

export type ResolutionGroup = "money" | "people" | "committees" | "governance" | "staff";

export const RESOLUTION_GROUPS: { key: ResolutionGroup; title: string }[] = [
  { key: "money", title: "Money, banking and contracts" },
  { key: "people", title: "Board members and officers" },
  { key: "committees", title: "Committees" },
  { key: "governance", title: "Bylaws, policies and the network" },
  { key: "staff", title: "Teacher leaders and staff" },
];

export interface ResolutionTemplate {
  key: string;
  title: string;
  /** When a board passes it. */
  when: string;
  /** The resolution itself, ready to fill in. */
  body: string;
  /** Advice from the sample's author on using it. */
  notes?: string;
  group: ResolutionGroup;
  /** Wisdom sub-jobs the card shows under (the first is its home). */
  subjobs: string[];
  /** A guidance page in the Library that goes with it. */
  source: SourceKey | null;
  credit: string | null;
  /** Set when the sample was written for a moment that has passed. Shown on the card. */
  dated?: string;
  /** The old Library (Connected) post this replaces, so old links and search still find the card. */
  replacesPost?: number;
  /** The card's page in Wisdom. */
  cardPath: string;
}

/** The Secretary signs this under an adopted resolution and files it with the minutes. */
export const SECRETARY_CERTIFICATION =
  "The undersigned, [Secretary's name], certifies that they are the duly appointed Secretary of [School name] and that the above is a true and correct copy of a resolution duly adopted at a meeting of the directors, convened and held in accordance with law and the Bylaws of [School name], and that the resolution is now in full force and effect.\n\nDated: [date]\nSecretary: [signature]";

/** How resolutions are written and kept, from "Tips on Writing a Board Resolution" and the samples' notes. */
export const RESOLUTION_TIPS = [
  "Start with a clear title that says what the resolution does.",
  "WHEREAS clauses give the background: why the board is acting, and under which section of the bylaws.",
  "RESOLVED clauses say exactly what the board decides. Keep them plain and specific.",
  "Record the motion and the vote in the minutes. The Secretary signs the resolution and it is kept with the minutes of the meeting where it passed.",
  "A Secretary's certificate is only needed when a bank, lender or funder asks for one.",
  "Check every resolution against your bylaws, and ask a lawyer when the stakes are high.",
];

type Draft = Omit<ResolutionTemplate, "cardPath" | "credit"> & { credit?: string | null };
const WILDFLOWER = "the Wildflower Foundation";

const DRAFTS: Draft[] = [
  // ---------- money ----------
  { key: "open_bank_account", title: "Open a bank account", group: "money", subjobs: ["board.resolutions", "nonprofit.bylaws"], source: null, replacesPost: 4530389,
    when: "Before opening any account in the school's name.",
    notes: "The bank will ask for the names and titles of everyone who can use the account. Keep the signed copy: banks often ask for it again when signers change.",
    body: "WHEREAS, [School name] desires to open a bank account;\n\nNOW, THEREFORE, BE IT:\n\nRESOLVED, that [Name], the [title] of [School name], is authorized and directed to open a [checking/savings] account with [Bank] and to deposit the funds of the organization in it;\n\nRESOLVED FURTHER, that the following people have authority to endorse and make deposits, sign checks, withdraw funds and otherwise operate the account on behalf of the organization:\n[Name, title]\n[Name, title]" },
  { key: "signature_authority", title: "Grant signature authority", group: "money", subjobs: ["board.resolutions", "finance.policies"], source: "fiscalPolicies", replacesPost: 4710581,
    when: "When signers change, or a new leader starts. The bank will not change signers without it.",
    notes: "Approve your fiscal policies first. This resolution only records who can sign; the fiscal policies say what they can sign and what must come to the board first.",
    body: "WHEREAS, the Board may authorize any officer or agent of [School name], in its name and on its behalf, to sign checks, drafts, promissory notes, orders for the payment of money and other evidence of indebtedness; and\n\nWHEREAS, the Board deems it appropriate and in the best interest of [School name] to give this authority to [who, e.g. the teacher leaders, the treasurer, the board chair];\n\nNOW, THEREFORE, BE IT:\n\nRESOLVED, that the Board authorizes each of [names and titles] to approve, enter into and sign contracts, and to sign checks, drafts, promissory notes, orders for the payment of money and other evidence of indebtedness, in the name and on behalf of [School name], in accordance with the school's fiscal policies;\n\nRESOLVED FURTHER, that [names] are no longer authorized signers as of [date] [delete if no one is removed];\n\nRESOLVED FURTHER, that the Secretary and the other officers of [School name] are authorized to certify to third parties the authority of the people named above." },
  { key: "contract_authority", title: "Authorize signing contracts and loans", group: "money", subjobs: ["board.resolutions", "finance.policies"], source: "fiscalPolicies", replacesPost: 4710569,
    when: "To give named people standing authority to sign contracts and loans below a dollar limit.",
    notes: "Contracts and loans above the limit come to the board first. If your fiscal policies set a limit, use the same amount here.",
    body: "WHEREAS, the Board may authorize any officer or agent of [School name], in its name and on its behalf, to enter into any contract or sign any instrument; and\n\nWHEREAS, the Board deems it appropriate and in the best interest of [School name] to give this authority to [who, e.g. the teacher leaders, the treasurer];\n\nNOW, THEREFORE, BE IT:\n\nRESOLVED, that the Board authorizes the following people to approve, enter into and sign, in the name and on behalf of [School name]:\n- Grant agreements: [titles]\n- Purchase agreements, leases, contracting agreements and other operating contracts committing less than [$10,000]: [titles]\n- Insurance policies in which [School name] or its agents are beneficiaries: [titles]\n- Loan agreements committing less than [$10,000]: [titles]\n\nRESOLVED FURTHER, that the Secretary and the other officers of [School name] are authorized to certify to third parties the authority of the people named above." },
  { key: "approve_budget", title: "Approve the annual budget", group: "money", subjobs: ["board.resolutions", "finance.budget"], source: "budgetSummary",
    when: "Q4 for next year (and Q1 if revised).",
    body: "WHEREAS, [Name, title] presented the proposed budget of [School name] for the fiscal year ending [date] to the Board at this meeting; and\n\nWHEREAS, the Board has reviewed the budget against the school's multi-year plan and enrollment;\n\nNOW, THEREFORE, BE IT:\n\nRESOLVED, that the Board approves the [fiscal year] budget of [School name] as presented, with total revenue of [amount] and total expenses of [amount]." },
  { key: "approve_990", title: "Approve the Form 990 and tax returns", group: "money", subjobs: ["board.resolutions", "finance.policies"], source: null, replacesPost: 4710593,
    when: "Before it is filed: due the 15th day of the fifth month after year end (November 15 for a June 30 year).",
    body: "WHEREAS, [who presented, e.g. the Treasurer or the teacher leaders] presented the proposed Form 990 and state tax returns for [year] (the \"[year] Tax Returns\") to the Board at this meeting; and\n\nWHEREAS, the Board has reviewed the [year] Tax Returns;\n\nNOW, THEREFORE, BE IT:\n\nRESOLVED, that the Board approves the [year] Tax Returns in the form presented at this meeting, and authorizes and directs [Name, title] to file them." },
  { key: "select_auditor", title: "Select and approve an auditor", group: "money", subjobs: ["board.resolutions", "finance.policies"], source: null, replacesPost: 4710587,
    when: "Only when the school needs an audit or financial review. Few states require one for a small nonprofit: check yours, and any funder or authorizer requirements.",
    body: "WHEREAS, [the Audit Committee / the Treasurer] has reviewed the qualifications of [Firm] and recommends that [School name] engage it to [audit/review] the financial statements of [School name] for the fiscal year ending [date];\n\nNOW, THEREFORE, BE IT:\n\nRESOLVED, that the Board approves the engagement of [Firm], at a fee of about [amount], and authorizes [the Audit Committee and] [Name, title] to sign an engagement agreement with [Firm] on substantially the terms presented at this meeting." },
  { key: "large_contract", title: "Approve a large spending item or contract", group: "money", subjobs: ["board.resolutions", "finance.policies"], source: "fiscalPolicies", replacesPost: 4730761,
    when: "Above the dollar threshold in the fiscal policies.",
    body: "WHEREAS, [School name] needs to [describe the project or purchase]; and\n\nWHEREAS, the school has chosen [vendor] to provide it at a cost of [amount]; and\n\nWHEREAS, the Board has reviewed the proposed contract with [vendor] and finds it fair; and\n\nWHEREAS, the fiscal policies require Board approval of any expense over [amount];\n\nNOW, THEREFORE, BE IT:\n\nRESOLVED, that the Board approves [School name] entering into a contract with [vendor] for [amount];\n\nRESOLVED FURTHER, that the Board authorizes [Name(s), title] to negotiate, finalize and sign the contract on behalf of the school." },
  { key: "borrow", title: "Borrow money or take a loan", group: "money", subjobs: ["board.resolutions", "fund.loans"], source: null, replacesPost: 4545726,
    when: "Before signing any loan, including a Wildflower loan.",
    notes: "Attach the loan terms. The lender will usually want a certified copy of the resolution.",
    body: "WHEREAS, [School name] desires to borrow money;\n\nNOW, THEREFORE, BE IT:\n\nRESOLVED, that [Name], the [title] of [School name], is authorized to act on behalf of [School name] to pursue [the loan or program] from [lender], in an amount of about [amount], on the attached loan terms;\n\nRESOLVED FURTHER, that [Name, title] is authorized to sign the loan documents and any other documents the lender requires as evidence of the debt, and that the Secretary is directed to give the lender a certified copy of this resolution." },
  { key: "approve_lease", title: "Approve a lease", group: "money", subjobs: ["board.resolutions", "space.lease"], source: null,
    when: "Before the school signs a lease. Check in with Wildflower's facilities support first, and never sign a personal guarantee.",
    body: "WHEREAS, [School name] needs space for [purpose]; and\n\nWHEREAS, the Board has reviewed the proposed lease of [address] from [landlord] for [term] at [rent], and the school's budget supports it;\n\nNOW, THEREFORE, BE IT:\n\nRESOLVED, that the Board approves the lease as presented, and authorizes [Name, title] to sign it on behalf of [School name]." },

  // ---------- board members and officers ----------
  { key: "elect_director", title: "Elect or renew a board member", group: "people", subjobs: ["board.resolutions", "board.intro"], source: null, replacesPost: 4710338,
    when: "When a new member joins or a term renews.",
    body: "WHEREAS, Section [number] of the Bylaws provides for the election of directors for [number]-year terms; and\n\nWHEREAS, the Board deems it appropriate and in the best interest of [School name] to elect [Name] to the Board;\n\nNOW, THEREFORE, BE IT:\n\nRESOLVED, that under Section [number] of the Bylaws, the Board elects [Name] to the Board, in the class of directors whose term expires [date], for a [number]-year term beginning [date]." },
  { key: "remove_director", title: "Remove a board member", group: "people", subjobs: ["board.resolutions"], source: "bylawsOrganizer", replacesPost: 4710341,
    when: "When a director has not resigned and must leave before their term ends. Only as the bylaws allow, with the quorum they require.",
    body: "WHEREAS, as provided by Section [number] of the Bylaws, the Board may remove any director with or without cause; and\n\nWHEREAS, the Board deems it appropriate and in the best interest of [School name] to remove [Name] from the Board;\n\nNOW, THEREFORE, BE IT:\n\nRESOLVED, that [Name] is removed from the Board of [School name], effective [date, or \"today\"]." },
  { key: "appoint_officers", title: "Appoint officers", group: "people", subjobs: ["board.resolutions"], source: null, replacesPost: 4710531,
    when: "Q4 for next year, or when an office is empty.",
    notes: "Use it to give board members officer roles such as Chair, Treasurer or Secretary. For a single officer, list one name.",
    body: "WHEREAS, under Section [number] of the Bylaws, the Board desires to appoint [the officer titles, or \"certain officers\"] of [School name]; and\n\nWHEREAS, the Board deems it appropriate and in the best interest of [School name] to appoint the people listed below to the offices next to their names;\n\nNOW, THEREFORE, BE IT:\n\nRESOLVED, that the Board appoints:\nChair: [Name]\nTreasurer: [Name]\nSecretary: [Name]\n\nRESOLVED FURTHER, that each officer serves a term of one year beginning [date], subject to Section [number] of the Bylaws." },
  { key: "remove_officer", title: "Remove an officer", group: "people", subjobs: ["board.resolutions"], source: null, replacesPost: 4710548,
    when: "When an officer has not resigned and must leave the office before their term ends.",
    body: "WHEREAS, Section [number] of the Bylaws provides that the Board may remove any officer with or without cause; and\n\nWHEREAS, the Board deems it appropriate and in the best interest of [School name] to remove [Name] from the office of [office];\n\nNOW, THEREFORE, BE IT:\n\nRESOLVED, that [Name] is removed from the office of [office], effective [date, or \"today\"]." },

  // ---------- committees ----------
  { key: "establish_committee", title: "Establish a board committee", group: "committees", subjobs: ["board.resolutions", "board.meetings"], source: "committees", replacesPost: 4710346,
    when: "When the board forms a committee that does board work, such as finance or audit.",
    notes: "A board committee can act for the board within its charter. A committee that only gives advice is an advisory committee: use that resolution instead.",
    body: "WHEREAS, the Board desires to (i) establish a [committee name] as a Board Committee under Section [number] of the Bylaws, (ii) define its role, responsibilities, authority, membership and operations, and (iii) appoint its members and chair; and\n\nWHEREAS, the Board has reviewed the proposed charter for the [committee name], presented at this meeting;\n\nNOW, THEREFORE, BE IT:\n\nRESOLVED, that the Board establishes the [committee name] and approves its charter in the form presented at this meeting;\n\nRESOLVED FURTHER, that the Board appoints the following to the [committee name]:\n[Name] (Chair)\n[Names] (Members)\n[Names] (Advisors, if any)" },
  { key: "advisory_committee", title: "Establish an advisory committee", group: "committees", subjobs: ["board.resolutions", "board.meetings"], source: "committees", replacesPost: 4710513,
    when: "When the board wants a group that gives advice but does not act for the board.",
    body: "WHEREAS, the Board desires to (i) establish a [committee name] as an Advisory Committee under Section [number] of the Bylaws, (ii) define its role, responsibilities, membership and operations, and (iii) appoint its members and chair; and\n\nWHEREAS, the Board has reviewed the proposed charter for the [committee name], presented at this meeting;\n\nNOW, THEREFORE, BE IT:\n\nRESOLVED, that the Board establishes the [committee name] and approves its charter in the form presented at this meeting;\n\nRESOLVED FURTHER, that the Board appoints the following to the [committee name]:\n[Name] (Chair)\n[Names]" },
  { key: "committee_members", title: "Appoint committee members and chairs", group: "committees", subjobs: ["board.resolutions", "board.meetings"], source: "committees", replacesPost: 4710520,
    when: "Each year, or when members of an existing committee change.",
    body: "WHEREAS, under Section [number] of the Bylaws, the Board may appoint chairs, members and alternate members of Board Committees; and\n\nWHEREAS, the Board desires to appoint them for the fiscal year ending [date];\n\nNOW, THEREFORE, BE IT:\n\nRESOLVED, that the Board appoints the following committee chairs, members and alternate members:\n[Committee]: [Name] (Chair); [Names] (Members); [Names] (Alternates)" },
  { key: "dissolve_committee", title: "Dissolve a committee", group: "committees", subjobs: ["board.resolutions", "board.meetings"], source: null, replacesPost: 4710526,
    when: "When a board or advisory committee's work is done.",
    body: "WHEREAS, the [committee name] is [a Board Committee / an Advisory Committee] established under Section [number] of the Bylaws, and serves at the pleasure of the Board; and\n\nWHEREAS, the Board deems it appropriate and in the best interest of [School name] to dissolve it;\n\nNOW, THEREFORE, BE IT:\n\nRESOLVED, that the [committee name] is dissolved, effective [date]." },

  // ---------- bylaws, policies and the network ----------
  { key: "amend_bylaws", title: "Amend the bylaws", group: "governance", subjobs: ["board.resolutions", "nonprofit.bylaws"], source: "bylawsOrganizer", replacesPost: 4710334,
    when: "When the board's practice and its bylaws no longer match.",
    notes: "Some states want the amendment filed with the Secretary of State. Keep the filed copy in the minute book.",
    body: "WHEREAS, the Board deems it appropriate and in the best interest of [School name] to amend the Bylaws to [describe the change];\n\nNOW, THEREFORE, BE IT:\n\nRESOLVED, that under Section [number] of the Bylaws, [the part of the text] of Section [reference] is amended to read in its entirety as follows:\n[new text]\n\nRESOLVED FURTHER, that the officers of [School name] are authorized and directed to file any certificate of amendment the [State] Secretary of State requires, and the Secretary is directed to keep a copy with the school's minute book." },
  { key: "adopt_policy", title: "Adopt a policy", group: "governance", subjobs: ["board.resolutions", "board.policies"], source: "coiPolicy",
    when: "Conflict of interest, whistleblower, document retention, nepotism, self-management or fiscal policies. The policy templates are in Wisdom under Board policies.",
    body: "WHEREAS, the Board has reviewed the proposed [policy name], presented at this meeting;\n\nNOW, THEREFORE, BE IT:\n\nRESOLVED, that the Board adopts the [policy name] as presented, effective [date], to be reviewed every [n] years." },
  { key: "network_membership", title: "Approve the Wildflower network membership agreement", group: "governance", subjobs: ["board.resolutions", "nonprofit.affiliation"], source: null, replacesPost: 4789102,
    when: "When a new school joins the network, or the agreement is renewed.",
    body: "WHEREAS, the Board deems it in the best interest of [School name] to enter into the Wildflower Network Membership Agreement; and\n\nWHEREAS, the Board has reviewed the Wildflower Network Membership Agreement, attached;\n\nNOW, THEREFORE, BE IT:\n\nRESOLVED, that the Board approves the Wildflower Network Membership Agreement, and authorizes and directs [Name, title] to sign it on behalf of the school within the next [90] days." },
  { key: "secretary_certificate", title: "Secretary's certificate", group: "governance", subjobs: ["board.resolutions"], source: null, replacesPost: 4710599,
    when: "Only when a bank, lender or funder asks for proof that the board passed a resolution. Otherwise the Secretary just signs the resolution and files it with the minutes.",
    body: "SECRETARY'S CERTIFICATE OF [School name]\n[date]\n\nI, [Name], the duly elected Secretary of [School name], a [State] nonprofit corporation, am authorized to sign this certificate on its behalf, and certify that:\n\nAttached as Exhibit A is a true and correct copy of the resolutions adopted by the Board of Directors on [date of the resolution], approving [School name]'s entry into and performance of [the agreement, e.g. Grant Agreement] dated [date], among [the parties]. These resolutions have not been amended, are in full force and effect, and are the only resolutions of the Board authorizing that agreement.\n\n[Name], Secretary\nSignature: [signature]\nDate: [date]\n\nExhibit A: [the resolution]" },

  // ---------- teacher leaders and staff ----------
  { key: "tl_compensation", title: "Approve teacher leader pay", group: "staff", subjobs: ["board.resolutions", "team.pay"], source: "coiPolicy", replacesPost: 4545868,
    when: "When a teacher leader comes onto payroll, and for the periodic review of existing pay many conflict of interest policies require. Teacher leaders recuse themselves.",
    notes: "Attach a compensation summary: name, position, base salary, benefits (health, dental, vision, retirement, other), paid time off and start date. It is for the board's approval only and does not replace the employment contract or handbook.",
    body: "WHEREAS, the Board approves the compensation of key officers and employees; and\n\nWHEREAS, the Board at this meeting has reviewed the proposed compensation for [Name], Teacher Leader of [School name]; and\n\nWHEREAS, the Board has considered comparable data showing the fair market value of this compensation, and has determined that it is just and reasonable for the reasons presented; and\n\nWHEREAS, [Name] was recused from the discussion and vote;\n\nNOW, THEREFORE, BE IT:\n\nRESOLVED, that in accordance with the fiscal policies, the Board approves [Name]'s employment as Teacher Leader at a salary of [amount] per year, with the benefits in the attached compensation summary, effective [date];\n\nRESOLVED FURTHER, that the Secretary is directed to note the key terms of the compensation, and the documentation the Board relied on, in the minutes of this meeting." },
  { key: "related_party", title: "Approve a payment to a related party", group: "staff", subjobs: ["board.resolutions", "board.policies"], source: "coiPolicy",
    when: "Before paying a teacher leader, board member, a relative or their business for anything beyond regular pay.",
    body: "WHEREAS, [Name] has disclosed a conflict of interest in [the payment or contract] with [party], under the school's conflict of interest policy; and\n\nWHEREAS, the Board has compared prices and finds the terms fair to [School name]; and\n\nWHEREAS, [Name] was recused from the discussion and vote;\n\nNOW, THEREFORE, BE IT:\n\nRESOLVED, that the Board approves [the payment or contract] with [party] for [amount]." },
  { key: "furlough", title: "Furlough a teacher leader", group: "staff", subjobs: ["board.resolutions", "team.pay"], source: null, replacesPost: 4547967, dated: "Written for COVID-19 closures in 2020. Adapt the reasons to the school's situation, and check the 'no work' rules for a partial furlough.",
    when: "When the school must place a teacher leader on a full or partial furlough for financial reasons.",
    body: "WHEREAS, the Board of [School name] approves the compensation of teacher leaders; and\n\nWHEREAS, the Board is responding to financial stress on the school caused by [reason];\n\nNOW, THEREFORE, BE IT:\n\nRESOLVED, that [Name], Teacher Leader, is placed on [percent, e.g. 25% or 100%] furlough starting [date] and ending [date, or a trigger such as \"when in-person school resumes\"], unless changed by the Board;\n\nRESOLVED FURTHER, that [Name, title] will give [Name] written notice of the furlough, explaining any pay and benefits during it." },
  { key: "payroll_advance", title: "Allow payroll advances", group: "staff", subjobs: ["board.resolutions", "team.pay", "board.policies"], source: null, replacesPost: 4545789, dated: "Written for April to December 2020 (COVID-19). Update the dates and have the attached policy checked by an HR or legal advisor.",
    when: "When the board agrees to consider requests from employees to be paid part of their pay early.",
    notes: "Pair it with a written payroll advance policy: who is eligible, acceptable reasons, the size of an advance, and repayment in writing, signed by the employee and within the law on paycheck deductions.",
    body: "WHEREAS, [School name] recognizes that school employees may face personal financial hardship; and\n\nWHEREAS, the Board recognizes that employees may need to receive part of their pay in advance;\n\nNOW, THEREFORE, BE IT:\n\nRESOLVED, that the Board may consider an eligible employee's request for a payroll advance, subject to the requirements and limits in the attached Payroll Advance Policy, in effect from [date] to [date]." },
];

export const RESOLUTION_TEMPLATES: ResolutionTemplate[] = DRAFTS.map((d) => ({
  ...d,
  credit: d.credit === undefined ? (d.replacesPost ? WILDFLOWER : null) : d.credit,
  cardPath: `/library/resolution/${d.key}`,
}));

export function resolutionByKey(key: string): ResolutionTemplate | undefined {
  return RESOLUTION_TEMPLATES.find((t) => t.key === key);
}

/** The card for an old Library (Connected) post, so its old address can forward to the card. */
export function resolutionForPost(postId: number): ResolutionTemplate | undefined {
  return RESOLUTION_TEMPLATES.find((t) => t.replacesPost === postId);
}

/** Old Library posts the catalog replaces: these are retired from the Library once the cards are live. */
export const REPLACED_POSTS: number[] = RESOLUTION_TEMPLATES.flatMap((t) => (t.replacesPost ? [t.replacesPost] : []));

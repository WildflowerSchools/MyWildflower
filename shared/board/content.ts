// Wildflower's guidance for school boards, as data the board tool and Claude's tools build from.
// Each piece names its source in the Library (Wildflower Wisdom); links are paths on this site.
// Edit wording here; the rules that use it are in calendar.ts and checks.ts.

export interface Source { title: string; path: string }

/** Library resources the board tool cites. Connected posts open at /library/c/post/<id>. */
export const SOURCES = {
  handbook: { title: "Board Handbook sample", path: "/library/item/452b02df-e32c-4b8d-991f-102323767a30" },
  holdingMeetings: { title: "Holding School Board Meetings", path: "/library/item/77b0bf8c-2802-468e-9b83-8eb58fe1d591" },
  firstFour: { title: "First Four Board Meetings", path: "/library/item/46208872-7b94-45a3-b6be-14cfbb633305" },
  faq: { title: "Board Governance FAQs", path: "/library/item/1a6ccdff-a073-4354-809c-88df11ed36f6" },
  financeRoles: { title: "Sensible Default Finance Roles", path: "/library/item/6f2adb8b-59fd-43c3-a9ff-759ce935db5a" },
  interview: { title: "Board Member Interview Questions and Rubric", path: "/library/item/11cb2d81-663f-4fe7-b9ef-dd9c9d94bc61" },
  secretary: { title: "Board Secretary role", path: "/library/item/9a149b12-ae8c-4dc0-86c2-c40d9da05778" },
  roleDescription: { title: "Board Member Role Description: sensible defaults", path: "/library/c/post/4677422" },
  talkingPoints: { title: "Talking Points: Discussion with a Prospective Board Member", path: "/library/c/post/4677395" },
  skillsMatrix: { title: "Board Skills Matrix", path: "/library/c/post/4694578" },
  bio: { title: "Board Member Bio Request", path: "/library/c/post/4693482" },
  consentAgenda: { title: "Using a consent agenda", path: "/library/c/post/5920843" },
  agendaDesign: { title: "Designing mission-aligned board agendas", path: "/library/c/post/5920957" },
  minutesTips: { title: "Tips for board meeting minutes", path: "/library/c/post/4732887" },
  notice: { title: "Notifying board members of meetings", path: "/library/c/post/4778622" },
  resolutionsGuide: { title: "Drafting board resolutions", path: "/library/c/post/5237934" },
  resolutionsLibrary: { title: "Sample board resolutions and policies", path: "/library/c/series/4528460" },
  selfAssessment: { title: "Annual board self-assessment", path: "/library/c/post/5896544" },
  reflectionFinance: { title: "Board reflection: financial operations and governance", path: "/library/c/post/5643031" },
  missionClarity: { title: "Board mission clarity discussion", path: "/library/c/post/5920969" },
  coiPolicy: { title: "Conflict of interest policy template", path: "/library/c/post/5233766" },
  coiDisclosure: { title: "Annual conflict of interest disclosure form", path: "/library/c/post/4548413" },
  whistleblower: { title: "Whistleblower policy template", path: "/library/c/post/5233769" },
  retention: { title: "Document retention policy template", path: "/library/c/post/5233761" },
  nepotism: { title: "Nepotism policy template", path: "/library/c/post/5233756" },
  selfManagement: { title: "Self-management policy template", path: "/library/c/post/4582599" },
  fiscalPolicies: { title: "Fiscal policies template", path: "/library/c/post/4438291" },
  budgetSummary: { title: "Sample board budget summary", path: "/library/c/post/4989772" },
  budgetSummaryNew: { title: "Sample multi-year board budget summary (new schools)", path: "/library/c/post/4989785" },
  longTermPlan: { title: "Long-term operating plan worksheet", path: "/library/c/post/5920980" },
  bylawsOrganizer: { title: "Understanding your bylaws", path: "/library/c/post/4778744" },
  removeTl: { title: "The board's role in removing a teacher leader", path: "/library/c/post/5896728" },
  committees: { title: "Board committee scopes of work", path: "/library/c/post/5037983" },
  charterTraining: { title: "Charter board training (Minnesota)", path: "/library/c/post/4595154" },
  openMeetings: { title: "Open meeting law and data practices for charter boards", path: "/library/c/post/4595625" },
  financeSupport: { title: "Wildflower finance support: Year 1 rhythm (2026)", path: "" },
} satisfies Record<string, Source>;
export type SourceKey = keyof typeof SOURCES;

// ---------- the board member's role ----------
export const ROLE_DESCRIPTIONS = {
  traditional: {
    name: "Traditional (duties of care, loyalty and obedience)",
    purpose: [
      "To meet the legal requirements of a nonprofit independent school board",
      "To provide support for the teacher leaders of the school",
      "To help the school fulfill its liberatory purpose, in support of its children, families and teachers",
    ],
    points: [
      "Duty of care: understand what is going on and take care of the school's assets (money, facility, people and goodwill). Approve the 990 and review financial statements, take part in long-term planning, and keep an eye on risks.",
      "Duty of loyalty: put the school's interests first. Keep the mission at the center, recognize and disclose conflicts of interest, and support self-management through the advice process: hold space for teacher leader autonomy and resist decisions the board is not closest to.",
      "Duty of obedience: make sure the school follows the law, its own bylaws and policies, and its Wildflower membership agreement.",
    ],
  },
  teal: {
    name: "Roles and accountabilities (Teal)",
    purpose: [
      "To meet the legal requirements of a nonprofit independent school board",
      "To provide support for the teacher leaders of the school",
      "To help the school fulfill its liberatory purpose, in support of its children, families and teachers",
    ],
    points: [
      "Oversee assigning the teacher leader roles, and reassigning them when necessary.",
      "Listen for evolutions in the school's purpose, and support the teacher leaders as they do the same.",
      "Make sure the school's management and governance give board members enough transparency to represent the school to legal and regulatory authorities.",
      "Represent the school to outside authorities by approving the 990 and any audit or financial review.",
      "Raise conflicts of interest (your own, other members' and teacher leaders') openly, and handle them with the conflict of interest policy.",
      "Support self-management through the advice process; hold back from deciding where teacher leaders or others are the most affected.",
      "Keep the board's practice and its bylaws aligned, by following the bylaws or amending them.",
    ],
  },
} as const;
export type RoleDescriptionKey = keyof typeof ROLE_DESCRIPTIONS;

// ---------- people ----------
export const SKILLS = [
  "Nonprofit governance", "Equity", "HR", "Finance", "Fundraising", "Facilities", "Marketing", "Legal", "Community relations",
] as const;
/** Skills the board should have in at least one member (Talking Points for a Prospective Board Member). */
export const MUST_HAVE_SKILLS: readonly string[] = ["Finance", "Legal", "Equity", "Fundraising", "Community relations"];

export const TRAITS = [
  "Deep concern for equity", "Commitment to the school's mission and Wildflower's principles", "Open-mindedness",
  "Good decision-making", "Good listening", "A bigger perspective", "Flexibility", "Respect for others",
  "Can set aside personal agendas and the parent hat", "Thoughtfulness", "Confidentiality",
];

export const OFFICERS = ["chair", "vice_chair", "secretary", "treasurer"] as const;
export const OFFICER_NAMES: Record<(typeof OFFICERS)[number], string> = { chair: "Chair", vice_chair: "Vice chair", secretary: "Secretary", treasurer: "Treasurer" };

/** Each new member's onboarding, in order. */
export const ONBOARDING = [
  { key: "role", title: "Read the board member role description", source: "roleDescription" },
  { key: "handbook", title: "Read the board handbook", source: "handbook" },
  { key: "bylaws", title: "Read the articles and bylaws", source: "bylawsOrganizer" },
  { key: "membership", title: "Read the Wildflower network membership agreement", source: null },
  { key: "budget", title: "Review this year's budget and the latest board set", source: "budgetSummary" },
  { key: "minutes", title: "Read the last year of approved minutes", source: null },
  { key: "coi", title: "Sign the conflict of interest disclosure", source: "coiDisclosure" },
  { key: "commitments", title: "Sign the board member commitments", source: null },
  { key: "bio", title: "Send a short bio for the school's records", source: "bio" },
  { key: "meet_tls", title: "Meet the teacher leaders and visit the classroom", source: null },
] as const satisfies readonly { key: string; title: string; source: SourceKey | null }[];

// ---------- the board's year ----------
/** One thing the board decides or reviews. month is 1..12 of the fiscal year (1 = first month). */
export interface PlanItem { title: string; kind: "decision" | "approval" | "review" | "report" | "task"; source: SourceKey; detail?: string }

/** The Board Handbook's quarterly plan: what each quarter's meeting covers. */
export const QUARTER_PLAN: Record<1 | 2 | 3 | 4, { topic: string; items: PlanItem[] }> = {
  1: {
    topic: "Roles, policies and the year's priorities",
    items: [
      { title: "Review bylaws, board roles and policies", kind: "review", source: "handbook" },
      { title: "Set the board's priorities for the year", kind: "decision", source: "handbook" },
      { title: "Approve or revise this year's budget", kind: "approval", source: "handbook" },
      { title: "Confirm the board calendar", kind: "decision", source: "handbook" },
      { title: "Review fiscal policies, bank accounts and signers", kind: "review", source: "financeRoles" },
    ],
  },
  2: {
    topic: "Financial health and enrollment",
    items: [
      { title: "Review financial health and enrollment", kind: "review", source: "handbook" },
      { title: "Set annual goals", kind: "decision", source: "handbook" },
      { title: "Name emerging risks", kind: "review", source: "handbook" },
    ],
  },
  3: {
    topic: "Midyear check-in and budget planning",
    items: [
      { title: "Midyear check-in", kind: "review", source: "handbook" },
      { title: "Review year-to-date financials", kind: "review", source: "handbook" },
      { title: "Begin next year's budget planning", kind: "task", source: "handbook" },
    ],
  },
  4: {
    topic: "Next year's budget, officers and self-assessment",
    items: [
      { title: "Approve next year's budget", kind: "approval", source: "handbook", detail: "Start from the sample board budget summary." },
      { title: "Review salaries", kind: "approval", source: "handbook" },
      { title: "Appoint officers for next year", kind: "decision", source: "handbook" },
      { title: "Renew conflict of interest disclosures", kind: "task", source: "coiDisclosure" },
      { title: "Board self-assessment", kind: "review", source: "selfAssessment" },
    ],
  },
};

/** A new school's first four meetings, in order: later ones depend on earlier ones. */
export const FIRST_FOUR: { topic: string; items: PlanItem[] }[] = [
  { topic: "Roles and norms", items: [
    { title: "Agree the board's purpose, roles and norms", kind: "decision", source: "firstFour" },
    { title: "Choose the board member role description", kind: "decision", source: "roleDescription" },
  ] },
  { topic: "Articles, bylaws, conflict of interest and officers", items: [
    { title: "Adopt the articles and bylaws", kind: "approval", source: "firstFour" },
    { title: "Adopt the conflict of interest policy", kind: "approval", source: "coiPolicy" },
    { title: "Appoint officers (chair, secretary, treasurer)", kind: "decision", source: "firstFour" },
  ] },
  { topic: "Budget levers", items: [
    { title: "Review the startup budget and its levers", kind: "review", source: "firstFour", detail: "Start from the sample multi-year board budget summary." },
    { title: "Open a bank account and name signers", kind: "approval", source: "financeRoles" },
    { title: "Adopt interim fiscal policies", kind: "approval", source: "fiscalPolicies" },
  ] },
  { topic: "Network membership", items: [
    { title: "Approve the Wildflower network membership agreement", kind: "approval", source: "firstFour" },
  ] },
];

/** Year 1 rhythm from Wildflower finance support: three check-ins, by fiscal month (July start: Oct, Dec, Mar). */
export const YEAR1_CHECKINS: { month: number; title: string; detail: string }[] = [
  { month: 4, title: "Year 1 check-in: budget against actuals", detail: "Budget against actuals; enrollment and staffing against plan; do the first utility and insurance bills match the budget?" },
  { month: 6, title: "Year 1 check-in: what changes next year", detail: "What changes next year's tuition, enrollment and staffing, decided before late-winter enrollment opens; any loan draw." },
  { month: 9, title: "Year 2 budget for board approval", detail: "The first pass through the budget with real data: is the school on a path to sustainability? Start from the Year 2 board budget memo." },
];

/** The default agenda (Board Handbook), with minutes for each part. */
export const DEFAULT_AGENDA: { section: AgendaSection; title: string; minutes: number; source?: SourceKey }[] = [
  { section: "opening", title: "Check-in", minutes: 5, source: "handbook" },
  { section: "opening", title: "Norms and purpose", minutes: 5, source: "handbook" },
  { section: "opening", title: "A Wildflower self-management practice", minutes: 10, source: "handbook" },
  { section: "consent", title: "Consent agenda", minutes: 5, source: "consentAgenda" },
  { section: "report", title: "Teacher leader update", minutes: 15, source: "handbook" },
  { section: "report", title: "Financial review", minutes: 10, source: "handbook" },
  { section: "closing", title: "Follow-ups and who does what", minutes: 5 },
  { section: "closing", title: "Closing reflection", minutes: 5, source: "handbook" },
];
export const AGENDA_SECTIONS = ["opening", "consent", "report", "discussion", "decision", "closing"] as const;
export type AgendaSection = (typeof AGENDA_SECTIONS)[number];

/** What a packet holds (Sensible Default Finance Roles' board set, plus enrollment and motions). */
export const PACKET_PARTS = [
  "Agenda", "Draft minutes of the last meeting", "Budget against actuals", "Balance sheet", "Cash forecast",
  "Check register", "Bank statements", "Enrollment against budget, and the waitlist", "Drafted motions",
] as const;
export const PACKET_DAYS_BEFORE = 7;

// ---------- resolutions ----------
export interface ResolutionTemplate { key: string; title: string; when: string; body: string; source: SourceKey | null; libraryPath?: string }

const post = (id: number) => `/library/c/post/${id}`;

/**
 * Starting points for common resolutions. Placeholders in [brackets] are filled in by the person or
 * Claude. Each names the Library sample it follows; check every resolution against your bylaws.
 */
export const RESOLUTION_TEMPLATES: ResolutionTemplate[] = [
  { key: "open_bank_account", title: "Open a bank account", when: "Before opening any account in the school's name.", libraryPath: post(4530389), source: null,
    body: "RESOLVED, that [School name] open a [checking/savings] account at [Bank], and that [Names and titles] are each authorized to sign for the account and to give the bank any documents it requires." },
  { key: "signature_authority", title: "Grant signature authority", when: "When signers change, or a new leader starts. The bank will not change signers without it.", libraryPath: post(4710581), source: null,
    body: "RESOLVED, that [Names and titles] are authorized to sign checks, contracts and other documents on behalf of [School name], up to [amount] without further board approval, and that [Names] are no longer authorized signers as of [date]." },
  { key: "contract_authority", title: "Authorize signing contracts and loans", when: "When named people need authority to sign a particular contract or loan.", libraryPath: post(4710569), source: null,
    body: "RESOLVED, that [Names and titles] are authorized to negotiate, sign and deliver [the contract or loan] with [party] on behalf of [School name]." },
  { key: "approve_budget", title: "Approve the annual budget", when: "Q4 for next year (and Q1 if revised).", libraryPath: post(4989772), source: "budgetSummary",
    body: "RESOLVED, that the board approves the [fiscal year] budget of [School name] as presented on [date], with total revenue of [amount] and total expenses of [amount]." },
  { key: "approve_990", title: "Approve the Form 990", when: "Before it is filed: due the 15th day of the fifth month after year end (November 15 for a June 30 year).", libraryPath: post(4710593), source: null,
    body: "RESOLVED, that the board has reviewed and approves the [year] IRS Form 990 of [School name] as presented, and authorizes [Name, title] to sign and file it." },
  { key: "select_auditor", title: "Select and approve an auditor", when: "When the school needs an audit or financial review.", libraryPath: post(4710587), source: null,
    body: "RESOLVED, that [Firm] is engaged to perform the [audit/review] of [School name] for the fiscal year ending [date], at a fee of [amount]." },
  { key: "large_contract", title: "Approve a large spending item or contract", when: "Above the dollar threshold in the fiscal policies.", libraryPath: post(4730761), source: null,
    body: "RESOLVED, that the board approves [the purchase or contract] with [vendor] for [amount], and authorizes [Name, title] to sign it." },
  { key: "borrow", title: "Borrow money or take a loan", when: "Before signing any loan, including Foundation loans.", libraryPath: post(4545726), source: null,
    body: "RESOLVED, that [School name] borrow up to [amount] from [lender] on the terms presented on [date], and that [Name, title] is authorized to sign the loan documents." },
  { key: "approve_lease", title: "Approve a lease", when: "Before the school signs a lease. Check in with Wildflower's facilities support first.", source: null,
    body: "RESOLVED, that the board approves the lease of [address] from [landlord] for [term] at [rent], and authorizes [Name, title] to sign it." },
  { key: "tl_compensation", title: "Approve teacher leader pay", when: "When teacher leader pay is set or changes. Teacher leaders recuse themselves.", libraryPath: post(4545868), source: null,
    body: "RESOLVED, that the board approves compensation for [Name, role] of [amount] for [period], having reviewed comparable pay, with [Name] recused from the discussion and vote." },
  { key: "related_party", title: "Approve a payment to a related party", when: "Before paying a teacher leader, board member, a relative or their business for anything beyond regular pay.", libraryPath: post(5233766), source: "coiPolicy",
    body: "RESOLVED, that the board, having received [Name]'s conflict of interest disclosure and compared prices, approves [the payment or contract] with [party] for [amount], with [Name] recused from the discussion and vote." },
  { key: "elect_director", title: "Elect or renew a board member", when: "When a new member joins or a term renews.", libraryPath: post(4710338), source: null,
    body: "RESOLVED, that [Name] is elected to the board of directors of [School name] for a term beginning [date] and ending [date]." },
  { key: "remove_director", title: "Remove a board member", when: "Only as the bylaws allow, with the quorum they require.", libraryPath: post(4710341), source: null,
    body: "RESOLVED, that [Name] is removed from the board of directors of [School name], effective [date], in accordance with Article [x] of the bylaws." },
  { key: "appoint_officers", title: "Appoint officers", when: "Q4 for next year, or when an office is empty.", libraryPath: post(4710531), source: null,
    body: "RESOLVED, that the following are appointed officers of [School name] for a term beginning [date]: Chair [Name]; Secretary [Name]; Treasurer [Name]." },
  { key: "remove_officer", title: "Remove an officer", when: "When an officer steps down or is replaced.", libraryPath: post(4710548), source: null,
    body: "RESOLVED, that [Name] is removed from the office of [office] of [School name], effective [date]." },
  { key: "establish_committee", title: "Establish a committee", when: "When the board forms a governance, finance or development committee (or circle).", libraryPath: post(4710346), source: "committees",
    body: "RESOLVED, that the board establishes a [name] committee with the purpose and scope of work presented on [date], and appoints [Names] as its members and [Name] as its chair." },
  { key: "dissolve_committee", title: "Dissolve a committee", when: "When a committee's work is done.", libraryPath: post(4710526), source: null,
    body: "RESOLVED, that the [name] committee is dissolved, effective [date]." },
  { key: "amend_bylaws", title: "Amend the bylaws", when: "When the board's practice and its bylaws no longer match.", libraryPath: post(4710334), source: "bylawsOrganizer",
    body: "RESOLVED, that Article [x] of the bylaws of [School name] is amended to read as follows: [new text]." },
  { key: "adopt_policy", title: "Adopt a policy", when: "Conflict of interest, whistleblower, document retention, nepotism, self-management or fiscal policies.", libraryPath: "/library/c/series/4528460", source: "resolutionsLibrary",
    body: "RESOLVED, that the board adopts the [policy name] presented on [date], effective [date], to be reviewed every [n] years." },
  { key: "network_membership", title: "Approve the Wildflower network membership agreement", when: "When a new school joins the network, or the agreement is renewed.", libraryPath: post(4789102), source: null,
    body: "RESOLVED, that the board approves the Wildflower Foundation Network Membership Agreement presented on [date], and authorizes [Name, title] to sign it." },
  { key: "secretary_certificate", title: "Secretary's certificate", when: "When a bank, lender or funder asks for proof that the board passed a resolution.", libraryPath: post(4710599), source: null,
    body: "I, [Name], Secretary of [School name], certify that the attached resolution was adopted by the board of directors on [date], at a meeting at which a quorum was present, and that it remains in effect." },
];

/** Board policies the Library has templates for, with a review cycle in years. */
export const POLICIES: { key: string; title: string; source: SourceKey; reviewYears: number }[] = [
  { key: "coi", title: "Conflict of interest policy", source: "coiPolicy", reviewYears: 2 },
  { key: "whistleblower", title: "Whistleblower policy", source: "whistleblower", reviewYears: 3 },
  { key: "retention", title: "Document retention policy", source: "retention", reviewYears: 3 },
  { key: "nepotism", title: "Nepotism policy", source: "nepotism", reviewYears: 3 },
  { key: "self_management", title: "Self-management policy", source: "selfManagement", reviewYears: 2 },
  { key: "fiscal", title: "Fiscal policies", source: "fiscalPolicies", reviewYears: 1 },
];

export const DOCUMENT_KINDS = {
  articles: "Articles of incorporation",
  bylaws: "Bylaws",
  irs_letter: "IRS determination or group exemption letter",
  membership_agreement: "Wildflower network membership agreement",
  policy: "Policy",
  budget: "Approved budget",
  minutes: "Minutes",
  handbook: "Board handbook",
  other: "Other",
} as const;
export type DocumentKind = keyof typeof DOCUMENT_KINDS;

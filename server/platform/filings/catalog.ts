// The filing hand-offs (Dec 14 2026): the government filings a school makes while it opens and runs, in the order
// they usually come. Each says what it is, who files it, what the form will ask (and where MyWildflower can find
// the answer already), how to file it, and which Field Guide school fact keeps what came back.
//
// Government filings still happen on government sites. The hand-off gathers what the form asks, links to the exact
// page (filing_links, kept by the support team), and records the result. Wildflower guidance on each filing lives in
// the Library; the text here is only what a person needs on the page.

export type Group = "forming" | "state" | "licensing" | "funding";
export const GROUPS: Record<Group, string> = {
  forming: "Forming your nonprofit",
  state: "Registering with your state",
  licensing: "Licensing",
  funding: "Public funding",
};

/**
 * Where an answer may already be known. fg.*: Field Guide's school record; fact.*: a school fact (School profile);
 * filing.<handoff>.<field>: what an earlier hand-off recorded; staff.payroll: the payroll system in School settings.
 */
export type Source =
  | "fg.legalName" | "fg.state" | "fg.teacherLeaders" | "fg.board" | "fg.fiscalYearEnd" | "fg.bylaws" | "fg.ein"
  | "fg.mailingAddress" | "fg.physicalAddress"
  | "fact.capacity" | "fact.program" | "fact.dayHours" | "fact.ratios" | "fact.firstYear" | "fact.tuitionFull" | "fact.staffTotal"
  | "filing.incorporation.approvedOn" | "filing.incorporation.number" | "filing.incorporation.link"
  | "filing.ein.number" | "filing.exemption.link" | "filing.exemption.approvedOn" | "filing.license.number"
  | "staff.payroll";

export interface Question {
  id: string;
  label: string;
  help?: string;
  from?: Source;
  long?: boolean;
  /** Not needed to file (the form asks it only sometimes). */
  optional?: boolean;
}

export interface Route { key: string; label: string; about: string }

export interface Handoff {
  key: string;
  group: Group;
  title: string;
  /** One or two sentences: what it is and why. */
  about: string;
  /** Who files it. */
  who: string;
  /** When in the Startup Journey (or the year) it comes. */
  when: string;
  /** Hand-offs to finish first. */
  after?: string[];
  routes?: Route[];
  questions: Question[];
  steps: string[];
  /** What the agency gives back, as the record's "number" field calls it. */
  numberLabel: string;
  /** What the record's link usually is. */
  linkLabel: string;
  /** The Field Guide school fact that keeps the result; list facts hold one entry per hand-off, named listName. */
  fact: "incorporation" | "ein" | "taxExemption" | "childCareLicense" | "stateRegistrations" | "publicFunding";
  listName?: string;
  /** Show the Library's state card for this topic (licensing or nonprofit formation) beside the links. */
  stateCard?: "licensing" | "nonprofit";
  /** Wildflower can do this one with the school: offer a Support@ request. */
  support?: { topic: "compliance" | "startup"; title: string };
}

const legalName: Question = { id: "legalName", label: "The corporation's exact legal name", from: "fg.legalName", help: "Spelled exactly as it is (or will be) on the articles, including Inc. if you use it." };
const address: Question = { id: "address", label: "Mailing address of the corporation", from: "fg.mailingAddress", help: "A street address the state and IRS can write to. It can be a teacher leader's address until you have a space." };
const ein: Question = { id: "ein", label: "EIN", from: "filing.ein.number", help: "From your EIN filing (IRS letter CP 575)." };
const officers: Question = { id: "officers", label: "Officers and directors (names and titles)", from: "fg.board", long: true };
const fiscalYear: Question = { id: "fiscalYearEnd", label: "Fiscal year end month", from: "fg.fiscalYearEnd", help: "Most Wildflower schools end their year June 30." };

export const HANDOFFS: Handoff[] = [
  {
    key: "incorporation", group: "forming", fact: "incorporation", stateCard: "nonprofit",
    title: "Incorporate as a nonprofit corporation",
    about: "Filing articles of incorporation with your state creates the school's own nonprofit corporation, which will hold its EIN, bank account, leases and license.",
    who: "A teacher leader files it with the state's business filings office (Secretary of State in most states).",
    when: "Startup Journey, in Planning, once Wildflower has confirmed the school's name and the board is formed.",
    numberLabel: "State entity or file number", linkLabel: "The filed articles or certificate of incorporation",
    questions: [
      legalName,
      { id: "state", label: "State of incorporation", from: "fg.state" },
      address,
      { id: "registeredAgent", label: "Registered agent (name and street address in the state)", help: "Someone who reliably receives legal mail: a teacher leader, a board member, or a paid agent service." },
      { id: "incorporators", label: "Incorporators (who signs the articles)", from: "fg.teacherLeaders" },
      { id: "directors", label: "Initial directors", from: "fg.board", long: true, help: "Your founding board. Many states ask for at least three." },
      { id: "purpose", label: "Purpose and dissolution language", long: true, help: "Use the IRS-ready 501(c)(3) purpose and dissolution clauses from Wildflower's articles template in the Library, so the IRS accepts the articles later." },
      { id: "members", label: "Does the corporation have members?", optional: true, help: "Wildflower schools usually have no members (the board governs)." },
    ],
    steps: [
      "Wildflower confirms your school's name first: finish your name proposal and send it to Wildflower. This filing opens once the name is confirmed and your board is formed.",
      "Check that the name is free in the state's business search.",
      "Fill in the state's nonprofit articles with the answers above, using Wildflower's purpose and dissolution language.",
      "File online (or by mail) and pay the state fee.",
      "Save the stamped articles to your School documents, then record the date and the state's file number here.",
    ],
  },
  {
    key: "ein", group: "forming", fact: "ein", after: ["incorporation"],
    title: "Get the school's EIN",
    about: "The Employer Identification Number is the corporation's federal tax id. The bank, payroll, the IRS exemption and every state registration ask for it.",
    who: "A teacher leader applies online with the IRS. It is free and takes about 15 minutes; the number comes at the end.",
    when: "Right after the articles are approved.",
    numberLabel: "EIN (12-3456789)", linkLabel: "The IRS confirmation letter (CP 575)",
    questions: [
      legalName,
      { id: "incorporatedOn", label: "Date the corporation was formed", from: "filing.incorporation.approvedOn" },
      { id: "state", label: "State where it was formed", from: "fg.state" },
      address,
      { id: "responsibleParty", label: "Responsible party (a teacher leader)", from: "fg.teacherLeaders", help: "The IRS asks for this person's Social Security number on its own site. Never type it here." },
      { id: "entityType", label: "Type of entity", help: "On the IRS site choose \"View additional types, including tax-exempt and governmental organizations\", then \"Other nonprofit/tax-exempt organization\"." },
      fiscalYear,
      { id: "firstWages", label: "First date the school will pay wages", optional: true },
      { id: "employees", label: "Employees expected in the next 12 months", from: "fact.staffTotal", optional: true },
    ],
    steps: [
      "Open the IRS online application on a weekday during its hours (it isn't open all day).",
      "Answer with the details above. Use the corporation's legal name exactly as on the articles.",
      "Download the confirmation letter at the end (the CP 575): it is the only copy you get right away.",
      "Save it to your School documents and record the EIN here.",
    ],
  },
  {
    key: "exemption", group: "forming", fact: "taxExemption", after: ["ein"],
    title: "Become tax exempt (501(c)(3))",
    about: "Tax exemption lets families' and donors' gifts be deductible and frees the school from federal income tax. Most Wildflower schools join Wildflower's group exemption; some apply to the IRS themselves.",
    who: "Through Wildflower for the group exemption; otherwise a teacher leader files with the IRS on Pay.gov.",
    when: "After the EIN, before you raise money or sign a lease that needs it.",
    routes: [
      { key: "group", label: "Wildflower group exemption", about: "Wildflower adds the school to its group exemption with the IRS. Send these answers to Wildflower through Support@; there is no IRS form to file yourself." },
      { key: "1023ez", label: "Form 1023-EZ (school's own)", about: "The short IRS application, for organizations that expect small budgets. Check the IRS eligibility worksheet first." },
      { key: "1023", label: "Form 1023 (school's own)", about: "The full IRS application, with a narrative of activities and a budget." },
    ],
    numberLabel: "Determination or group exemption number", linkLabel: "The IRS determination letter, or Wildflower's confirmation",
    support: { topic: "compliance", title: "Group exemption: please add our school" },
    questions: [
      legalName,
      ein,
      { id: "incorporatedOn", label: "Date of incorporation", from: "filing.incorporation.approvedOn" },
      { id: "articles", label: "Link to the filed articles", from: "filing.incorporation.link" },
      { id: "bylaws", label: "Link to the adopted bylaws", from: "fg.bylaws" },
      officers,
      fiscalYear,
      { id: "budget", label: "This year's budget and the next two (from your annual plan)", optional: true, long: true, help: "The full Form 1023 asks for it; the group exemption and 1023-EZ ask only for totals." },
    ],
    steps: [
      "Choose the route with Wildflower: most schools join the group exemption.",
      "Group exemption: send Wildflower the answers above through Support@ (the button below fills them in).",
      "Your own exemption: check the 1023-EZ eligibility worksheet, then file on Pay.gov and pay the IRS fee.",
      "When the IRS letter or Wildflower's confirmation comes, save it to your School documents and record it here.",
    ],
  },
  {
    key: "charity", group: "state", fact: "stateRegistrations", listName: "Charity registration", stateCard: "nonprofit", after: ["incorporation"],
    title: "Register as a charity with the state",
    about: "Most states ask a nonprofit to register before it asks for donations (often with the Attorney General), and to renew every year.",
    who: "A teacher leader or the board treasurer.",
    when: "Before your first fundraising ask; then each year.",
    numberLabel: "State registration number", linkLabel: "The state's registration confirmation",
    questions: [legalName, ein, address, officers, fiscalYear,
      { id: "exemptionLetter", label: "Link to the IRS exemption letter (if you have it)", from: "filing.exemption.link", optional: true }],
    steps: [
      "Check whether your state requires registration before you solicit, and whether small or new charities file a shorter form.",
      "File with the answers above and pay the fee, if any.",
      "Put the renewal date on the school calendar, and record the registration here.",
    ],
  },
  {
    key: "state_tax", group: "state", fact: "stateRegistrations", listName: "State tax exemption", stateCard: "nonprofit", after: ["exemption"],
    title: "Apply for state tax exemptions",
    about: "Many states exempt 501(c)(3) schools from sales tax on purchases (and some from property or state income tax), but only after the school applies.",
    who: "A teacher leader, with the state's revenue department.",
    when: "Once the IRS exemption (or Wildflower's group exemption) is confirmed.",
    numberLabel: "Exemption certificate number", linkLabel: "The state's exemption certificate",
    questions: [legalName, ein, address,
      { id: "exemptionLetter", label: "Link to the IRS exemption letter or Wildflower's confirmation", from: "filing.exemption.link" }],
    steps: [
      "Find your state revenue department's nonprofit exemption application.",
      "Apply with the answers above and the exemption letter.",
      "Keep the certificate where whoever buys supplies can show it, and record it here.",
    ],
  },
  {
    key: "employer", group: "state", fact: "stateRegistrations", listName: "Employer accounts (withholding and unemployment)", stateCard: "nonprofit", after: ["ein"],
    title: "Open state employer accounts",
    about: "Before the first paycheck the school needs a state withholding account and an unemployment insurance account. Payroll systems such as Gusto ask for both numbers.",
    who: "A teacher leader, or the payroll system on the school's behalf.",
    when: "A month before the first payroll.",
    numberLabel: "Withholding and unemployment account numbers", linkLabel: "The state's account confirmations",
    questions: [legalName, ein, address,
      { id: "firstWages", label: "First payroll date" },
      { id: "employees", label: "How many people the school will pay", from: "fact.staffTotal" },
      { id: "payroll", label: "Payroll system", from: "staff.payroll", help: "Set it in School settings. Some payroll systems open these accounts for you." }],
    steps: [
      "Ask your payroll system whether it registers the state accounts for you; if it does, give it the answers above.",
      "Otherwise register with the state's revenue department (withholding) and labor department (unemployment insurance).",
      "Enter both account numbers in your payroll system, and record them here.",
    ],
  },
  {
    key: "license", group: "licensing", fact: "childCareLicense", stateCard: "licensing", after: ["incorporation"],
    title: "Apply for the child care license",
    about: "Most programs for children under school age need a state child care license before they open. Your state's licensing card in the Library has the rules and the paperwork list.",
    who: "A teacher leader applies with the state licensing office, usually listed as the program's director.",
    when: "Startup, as soon as you have a signed lease; inspections can take months.",
    numberLabel: "License number", linkLabel: "The license",
    questions: [legalName,
      { id: "site", label: "Address of the school's space", from: "fg.physicalAddress" },
      { id: "capacity", label: "Number of children (licensed capacity)", from: "fact.capacity" },
      { id: "ages", label: "Ages served", from: "fact.program" },
      { id: "hours", label: "Days and hours", from: "fact.dayHours" },
      { id: "ratios", label: "Staff to child ratios you'll keep", from: "fact.ratios" },
      { id: "director", label: "Director or person in charge", from: "fg.teacherLeaders" },
      { id: "license", label: "Background studies, health and fire inspections done", optional: true, long: true }],
    steps: [
      "Read your state's licensing card in the Library, and its paperwork checklist.",
      "Call or email the licensing office early; ask for a pre-licensing consultation.",
      "Apply with the answers above, schedule inspections, and save each approval to your School documents.",
      "When the license comes, record the number and the expiry date here (it goes on the school calendar).",
    ],
  },
  {
    key: "subsidy", group: "funding", fact: "publicFunding", listName: "Child care subsidy provider", after: ["license"],
    title: "Enroll as a child care subsidy provider",
    about: "Becoming a provider for your state or county's child care assistance program lets families pay with it. It usually needs the license and EIN first.",
    who: "A teacher leader, with the state or county child care assistance office.",
    when: "Once the license is issued (some states let you start the paperwork earlier).",
    numberLabel: "Provider number", linkLabel: "The provider agreement",
    questions: [legalName, ein,
      { id: "licenseNumber", label: "License number", from: "filing.license.number" },
      { id: "rates", label: "Your tuition rates", from: "fact.tuitionFull" },
      { id: "w9", label: "A signed W-9 for the school", optional: true }],
    steps: [
      "Find the subsidy office for your county or state (the Library's state card lists it where we know it).",
      "Complete the provider registration with the answers above, and sign the provider agreement.",
      "Record the provider number here; families then name it when they apply.",
    ],
  },
  {
    key: "prek", group: "funding", fact: "publicFunding", listName: "Public pre-K", after: ["license"],
    title: "Apply to offer public pre-K",
    about: "Where the state or city funds pre-K in community programs, a licensed school can apply to be a site, often once a year.",
    who: "A teacher leader, with the state or city pre-K office.",
    when: "In the application window, usually winter or spring for the next fall.",
    numberLabel: "Site or contract number", linkLabel: "The award or contract",
    questions: [legalName, ein,
      { id: "licenseNumber", label: "License number", from: "filing.license.number", optional: true },
      { id: "capacity", label: "Seats you'd offer", from: "fact.capacity" },
      { id: "hours", label: "Days and hours", from: "fact.dayHours" }],
    steps: [
      "Check the state or city pre-K program's application window and requirements (teacher credentials often matter).",
      "Apply with the answers above.",
      "Record the award here.",
    ],
  },
  {
    key: "cacfp", group: "funding", fact: "publicFunding", listName: "Child and Adult Care Food Program", after: ["license"],
    title: "Join the Child and Adult Care Food Program",
    about: "The food program pays licensed child care programs back for healthy meals and snacks. A state agency runs it.",
    who: "A teacher leader, with the state CACFP office or a sponsoring organization.",
    when: "Once the license is issued.",
    numberLabel: "Agreement or site number", linkLabel: "The program agreement",
    questions: [legalName, ein,
      { id: "licenseNumber", label: "License number", from: "filing.license.number" },
      { id: "capacity", label: "Number of children", from: "fact.capacity" },
      { id: "meals", label: "Meals and snacks you serve", optional: true }],
    steps: [
      "Find your state's CACFP office (the USDA list below), and ask whether to join directly or through a sponsor.",
      "Apply with the answers above and complete the training it asks for.",
      "Record the agreement here.",
    ],
  },
];

export const HANDOFF_BY_KEY = new Map(HANDOFFS.map((h) => [h.key, h]));
export const STATUSES = ["preparing", "filed", "approved", "denied", "not_needed"] as const;
export type FilingStatus = (typeof STATUSES)[number];
export const STATUS_LABEL: Record<FilingStatus, string> = {
  preparing: "Getting ready", filed: "Filed, waiting to hear", approved: "Done", denied: "Turned down", not_needed: "Not needed",
};

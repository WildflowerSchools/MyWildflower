// Wildflower's starting list of school roles: the common roles, their purposes and their accountabilities from
// Wildflower's "Teacher Leader Roles and Accountabilities (Open Schools)" sheet (April 2025), with a few startup tasks
// from the Startup Journey's roles worksheet. A school picks the ones it needs and changes them freely: they are a
// starting point, not a rule. Frequencies are rough ("ongoing" for work that comes up all year).

export type Frequency = "weekly" | "monthly" | "quarterly" | "annual" | "ongoing";
export interface CatalogRole { name: string; purpose: string; accountabilities: Array<[string, Frequency]>; startup?: Array<[string, Frequency]> }

export const ROLE_CATALOG: CatalogRole[] = [
  {
    name: "Admissions and enrollment",
    purpose: "The school is fully enrolled by the first day, and enrolling is smooth, accessible and family-friendly.",
    accountabilities: [
      ["Leads recruiting new families", "ongoing"],
      ["Plans and leads tours and open houses", "ongoing"],
      ["Coordinates and finalizes enrollment decisions", "annual"],
      ["Collects and processes registration paperwork", "annual"],
      ["Oversees financial aid and tiered tuition decisions, and any aid vendor", "annual"],
      ["Keeps up partnerships with local early childhood placement agencies", "ongoing"],
      ["Keeps the enrollment strategy current and reviews it with the board", "annual"],
      ["Keeps the tuition and aid approach written down and reviews it with the board", "annual"],
      ["Tracks enrollment trends and advises on recruiting", "annual"],
      ["Runs summer enrollment", "annual"],
    ],
    startup: [["Builds the admissions process and paperwork", "annual"]],
  },
  {
    name: "Assessment",
    purpose: "The school meets any assessment requirements and uses what it learns to guide teaching.",
    accountabilities: [
      ["Keeps the assessment calendar", "annual"],
      ["Oversees student assessments and trains staff to give them", "annual"],
      ["Leads reviewing and making sense of assessment results", "annual"],
    ],
    startup: [["Chooses assessments that fit the school's mission", "annual"]],
  },
  {
    name: "Board",
    purpose: "The school has an effective board that supports it for the long run.",
    accountabilities: [
      ["Prepares board meetings: agendas, packets, minutes", "quarterly"],
      ["Updates the board on the school's mission, goals and numbers", "quarterly"],
      ["Drafts board resolutions", "quarterly"],
      ["Keeps the board's records", "quarterly"],
    ],
    startup: [["Forms the board and holds its first meeting", "annual"]],
  },
  {
    name: "Communications and marketing",
    purpose: "Families, possible staff and the wider community know about the school, and its look and voice stay consistent.",
    accountabilities: [
      ["Runs the school's social media", "weekly"],
      ["Keeps the website up to date", "ongoing"],
      ["Watches review sites (Google reviews and the like)", "weekly"],
      ["Promotes enrollment, summer programs and fundraising", "weekly"],
      ["Writes and sends the newsletter", "monthly"],
    ],
  },
  {
    name: "Compliance",
    purpose: "The school meets all its legal and regulatory requirements.",
    accountabilities: [["Keeps business licenses, charitable registrations and official papers current", "annual"]],
    startup: [["Incorporates the school and files for 501(c)(3) status", "annual"]],
  },
  {
    name: "Curriculum and program",
    purpose: "The school runs an authentic, high-quality Montessori program.",
    accountabilities: [
      ["Plans and tracks staff professional development", "ongoing"],
      ["Plans and leads staff meetings", "monthly"],
      ["Orders materials, furniture and classroom supplies", "monthly"],
      ["Designs summer programming", "annual"],
      ["Meets state education standards where they apply", "annual"],
    ],
  },
  {
    name: "Student records",
    purpose: "Student records and systems are kept accurate and up to date.",
    accountabilities: [
      ["Keeps student records in the school's system (Transparent Classroom or another)", "weekly"],
      ["Keeps the student forms licensing requires (emergency contacts, immunizations)", "ongoing"],
      ["Keeps family contact details current", "ongoing"],
      ["Keeps the data privacy policy", "annual"],
    ],
  },
  {
    name: "Equity steward",
    purpose: "The school's practices live out Wildflower's equity principle, with inclusion and fairness across the community.",
    accountabilities: [["Stewards the school's equity policies and practices", "ongoing"]],
    startup: [["Plans equity training for the team", "annual"]],
  },
  {
    name: "Facility",
    purpose: "The school's space is safe, well kept and secure.",
    accountabilities: [
      ["Keeps in touch with the landlord", "ongoing"],
      ["Leads the lease renewal", "annual"],
      ["Arranges maintenance and repairs", "ongoing"],
      ["Oversees cleaning", "weekly"],
      ["Keeps permits current and inspections on time", "annual"],
      ["Manages building vendors (utilities, trash, landscaping)", "monthly"],
      ["Orders office supplies and paper goods", "monthly"],
    ],
    startup: [["Finds the space and gets it ready to open", "annual"]],
  },
  {
    name: "Family engagement",
    purpose: "Families feel welcome, informed and part of the school.",
    accountabilities: [
      ["Keeps and publishes the school calendar", "annual"],
      ["Welcomes new families", "ongoing"],
      ["Plans family events", "monthly"],
      ["Schedules family conferences", "quarterly"],
      ["Coordinates family volunteers", "quarterly"],
      ["Runs family surveys and feedback", "annual"],
      ["Stays in touch with alumni and the wider community", "quarterly"],
    ],
  },
  {
    name: "Finance",
    purpose: "The school is financially sustainable and keeps to financial rules.",
    accountabilities: [
      ["Oversees the bookkeeper, accountant and finance systems", "weekly"],
      ["Builds and watches the budget", "ongoing"],
      ["Keeps the cash flow forecast", "monthly"],
      ["Prepares financial reports for the board", "quarterly"],
      ["Oversees bank accounts and cards", "weekly"],
      ["Oversees paying bills", "weekly"],
      ["Oversees collecting tuition and public funding", "weekly"],
      ["Runs payroll with the payroll vendor; W-2s and 1099s go out each year", "ongoing"],
      ["Oversees loan payments and reporting", "quarterly"],
      ["Files required reports (990, 941)", "annual"],
      ["Keeps the financial policies current", "annual"],
    ],
    startup: [["Opens the bank account and sets up bookkeeping", "annual"]],
  },
  {
    name: "Food",
    purpose: "Snacks and meals, when the school offers them, meet program standards.",
    accountabilities: [
      ["Manages food vendors", "weekly"],
      ["Buys food and kitchen supplies", "weekly"],
      ["Files paperwork for food reimbursement programs", "monthly"],
    ],
  },
  {
    name: "Fundraising",
    purpose: "The school has the donor and grant support it needs for the long run.",
    accountabilities: [
      ["Leads fundraising and donor relationships", "ongoing"],
      ["Sends thank-yous and gift receipts", "ongoing"],
      ["Tracks how restricted gifts are spent", "monthly"],
    ],
  },
  {
    name: "People and HR",
    purpose: "The school is well staffed, follows employment law, and pays and supports people fairly.",
    accountabilities: [
      ["Recruits staff and runs hiring", "ongoing"],
      ["Keeps staff files current (background checks, certifications, contracts)", "annual"],
      ["Keeps the employee handbook and sees it is followed", "annual"],
      ["Chooses and manages benefits", "annual"],
      ["Keeps the pay policy and reviews it with the board", "annual"],
      ["Handles employee questions and concerns", "weekly"],
    ],
    startup: [["Sets up payroll, benefits and the leave policy", "annual"]],
  },
  {
    name: "Legal and insurance",
    purpose: "The school is protected by the right legal help, insurance and risk practices.",
    accountabilities: [
      ["Buys and renews the school's insurance", "annual"],
      ["Calls on legal counsel when needed", "ongoing"],
      ["Keeps release forms (field trips and the like)", "annual"],
    ],
  },
  {
    name: "Licensing",
    purpose: "The school meets and keeps every licensing requirement that applies.",
    accountabilities: [
      ["Keeps in touch with the licensing office", "ongoing"],
      ["Keeps up yearly requirements (training hours, ratios)", "ongoing"],
    ],
    startup: [["Completes the licensing application and schedules inspections", "annual"]],
  },
  {
    name: "Health and safety",
    purpose: "Children are safe and healthy, and their well-being is cared for.",
    accountabilities: [
      ["Keeps the family handbook", "annual"],
      ["Keeps safety plans and emergency procedures", "annual"],
      ["Keeps first aid kits stocked", "monthly"],
      ["Schedules fire drills and safety checks", "ongoing"],
      ["Oversees how behavior and discipline are handled", "weekly"],
    ],
  },
  {
    name: "Student support",
    purpose: "Children get the support services they need in an inclusive classroom.",
    accountabilities: [["Arranges and oversees support services (OT, PT, special educator, nurse)", "weekly"]],
  },
  {
    name: "Technology",
    purpose: "The school has the technology it needs for teaching and running the school.",
    accountabilities: [["Buys and looks after hardware and software", "annual"]],
  },
  {
    name: "Ways of working",
    purpose: "The adults work together well, as a self-managing team.",
    accountabilities: [
      ["Stewards the school's self-management practices", "weekly"],
      ["Leads the yearly roles review", "annual"],
    ],
    startup: [["Leads the team through Wildflower's self-management modules", "annual"]],
  },
  {
    name: "Wildflower network",
    purpose: "The school stays connected to the Wildflower network.",
    accountabilities: [
      ["Keeps to the Wildflower membership agreement", "monthly"],
      ["Takes part in the pod", "monthly"],
      ["Completes the Wildflower Foundation's school survey", "annual"],
    ],
  },
];

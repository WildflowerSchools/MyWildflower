// Startup Journey worksheets: the fixed-structure templates teams used to copy as Google Docs, as screens with their own
// data. Each worksheet is a list of sections of questions; a school keeps its answers in school_worksheets
// (sql/029_worksheets_and_album_prefill.sql). The wording follows Wildflower's templates, in plainer words.
//
// "send" says what the worksheet's last step hands to Wildflower: a Support@ request with the answers, so the right
// person sees it without anyone emailing a document around.

export type FieldType = "text" | "longtext" | "date" | "choice" | "table";
export interface Field {
  id: string; label: string; help?: string; type: FieldType;
  options?: string[]; columns?: string[]; rows?: number;
  /** Filled in from the school's profile when a worksheet is started (profile question id). */
  fromProfile?: string;
}
export interface Section { key: string; title: string; intro?: string; fields: Field[] }
export interface Worksheet {
  kind: string; title: string; about: string; stages: Array<"visioning" | "planning" | "startup" | "open">;
  /** One per school (the name proposal), or as many as the school wants (a reflection each phase). */
  many: boolean;
  sections: Section[];
  send?: { label: string; topic: "startup" | "board" | "other"; summary: string; help: string };
}

const yn = ["Yes", "No", "Not sure yet"];

export const WORKSHEETS: Worksheet[] = [
  {
    kind: "name-proposal",
    title: "School name proposal",
    about: "Brainstorm names, research your favorite, seek advice, and share your final choice with Wildflower.",
    stages: ["planning"],
    many: false,
    sections: [
      {
        key: "brainstorm", title: "1. Brainstorm options",
        intro: "Each Wildflower school is named for a wildflower: one native to your community, or a flower's name in a language that matters to your school. As a team, list 3 or 4 possible names and gather first reactions from your team, friends and family, community members and your Operations Guide. Check Wildflower's branding policy in the Library as you go. If you are opening a charter school site, ask your charter community whether it already has a shared brand.",
        fields: [
          { id: "options", label: "Names you're considering", type: "table", columns: ["School name", "First reactions"], rows: 4 },
        ],
      },
      {
        key: "research", title: "2. Research your top name",
        intro: "Choose your favorite and run it through these questions. If the research shows it isn't the right name, that's part of the process: go back to your list and try the next one.",
        fields: [
          { id: "topChoice", label: "Our current top choice", type: "text" },
          { id: "why", label: "The story behind the name. Why this name, and how does it connect to your school's vision and community?", type: "longtext" },
          { id: "isWildflower", label: "Is it a wildflower?", type: "choice", options: yn },
          { id: "networkLink", label: "Does the name clearly connect your school to the Wildflower network and its shared identity?", type: "longtext" },
          { id: "similarInNetwork", label: "Do any Wildflower schools have the same or a similar name?", type: "longtext", help: "Check the list of Wildflower school names in the Library. If one does, include that school's teacher leaders when you seek advice." },
          { id: "sayItOutLoud", label: "Say it out loud: does it sound natural, professional and easy to say? Would someone remember it after hearing it once?", type: "longtext" },
          { id: "meanings", label: "Does it have any unintended meanings, in your community's languages or another language or culture?", type: "longtext" },
          { id: "community", label: "Ask at least three people beyond friends and family: what does the name make you think of, how does it make you feel, does it sound trustworthy, could you spell it without seeing it?", type: "table", columns: ["Who you asked", "What they said"], rows: 3 },
          { id: "googleTest", label: "Search the name on Google. Any schools with similar names, confusing associations or negative results?", type: "longtext" },
          { id: "stateRules", label: "Does your state have naming requirements for nonprofits or child care programs? What do you need to add or consider?", type: "longtext" },
          { id: "sosSearch", label: "Does your Secretary of State's business database show organizations with the same or a similar name?", type: "longtext" },
          { id: "licensingSearch", label: "Does your licensing agency's database show programs with the same or a similar name?", type: "longtext" },
          { id: "longevity", label: "Will it still feel right in 5 to 10 years? Does it tie you to an age range or identity you might outgrow?", type: "longtext" },
          { id: "gutCheck", label: "Gut check: does it feel like you? Can you introduce yourself with it confidently?", type: "longtext" },
        ],
      },
      {
        key: "advice", title: "3. Seek advice",
        intro: "Seek advice from Wildflower's brand steward and the school naming committee: use \"Ask Wildflower for advice\" below, and MyWildflower sends them this proposal through Support@. If your name is the same as or close to another Wildflower school's, include that school's teacher leaders. If you are opening a charter school site, include the charter's teacher leaders or board.",
        fields: [
          { id: "adviceSteward", label: "Advice from the brand steward", type: "longtext" },
          { id: "adviceCommittee", label: "Advice from the school naming committee", type: "longtext" },
          { id: "adviceOthers", label: "Advice from other schools or your charter (if they were included)", type: "longtext" },
        ],
      },
      {
        key: "finalize", title: "4. Finalize your name",
        intro: "Close the loop: respond to the advice you received and say whether you're moving forward or what you've changed. If no tensions are raised, send Wildflower your final name below.",
        fields: [
          { id: "finalName", label: "Our final school name", type: "text" },
          { id: "closedLoop", label: "How we closed the loop with our advice givers", type: "longtext" },
        ],
      },
    ],
    send: {
      label: "Ask Wildflower for advice",
      topic: "startup",
      summary: "School name proposal",
      help: "Sends this proposal to Wildflower's Support@ queue, where the brand steward and naming committee pick it up. Send it again when your name is final.",
    },
  },
  {
    kind: "timeline-reflection",
    title: "Timeline reflection",
    about: "A short check on your opening date at the end of a phase: what must be true, what's changed, and your plan B and C.",
    stages: ["planning", "startup"],
    many: true,
    sections: [
      {
        key: "reflection", title: "Timeline reflection",
        intro: "Your startup timeline will likely move as your plans develop. That's normal, but it can affect whether you open on time with the enrollment and income you need. Revisit it early and often.",
        fields: [
          { id: "phase", label: "Startup Journey phase", type: "choice", options: ["Visioning", "Planning", "Startup"] },
          { id: "openDate", label: "When do you intend to open your school?", type: "text", fromProfile: "firstYear" },
          { id: "mustBeTrue", label: "What needs to be true for the school to open on this date?", type: "longtext" },
          { id: "newInfo", label: "Has your team received any news or updates that might affect this timeline?", type: "longtext" },
          { id: "decisions", label: "Does your team have upcoming decisions (such as leaving a job or signing a lease) that a change in timeline would affect?", type: "longtext" },
          { id: "planBC", label: "As a team, describe a plan B and a plan C in case the timeline changes.", type: "longtext" },
          { id: "nextSteps", label: "Based on these reflections, our next steps are…", type: "longtext" },
        ],
      },
    ],
  },
];

export const worksheet = (kind: string) => WORKSHEETS.find((w) => w.kind === kind) ?? null;
export const fieldsOf = (w: Worksheet) => w.sections.flatMap((s) => s.fields);

/** Answers limited to the worksheet's own questions, trimmed and sized; tables keep their columns. */
export function cleanAnswers(w: Worksheet, raw: unknown): Record<string, unknown> {
  const src = raw && typeof raw === "object" && !Array.isArray(raw) ? (raw as Record<string, unknown>) : {};
  const out: Record<string, unknown> = {};
  for (const f of fieldsOf(w)) {
    const v = src[f.id];
    if (v === undefined || v === null || v === "") continue;
    if (f.type === "table") {
      if (!Array.isArray(v)) continue;
      const cols = f.columns?.length ?? 1;
      const rows = v.slice(0, 40).map((r) => (Array.isArray(r) ? r : []).slice(0, cols).map((c) => String(c ?? "").slice(0, 2000)))
        .map((r) => [...r, ...Array(cols - r.length).fill("")]);
      while (rows.length && rows[rows.length - 1].every((c) => !c.trim())) rows.pop();
      if (rows.length) out[f.id] = rows;
    } else if (f.type === "choice") {
      if (f.options?.includes(String(v))) out[f.id] = String(v);
    } else {
      const s = String(v).slice(0, f.type === "longtext" ? 10_000 : 500);
      if (s.trim()) out[f.id] = s;
    }
  }
  return out;
}

/** The answers as plain text, section by section (for a Support@ request, or Claude). */
export function asText(w: Worksheet, answers: Record<string, unknown>): string {
  const out: string[] = [];
  for (const s of w.sections) {
    const lines: string[] = [];
    for (const f of s.fields) {
      const v = answers[f.id];
      if (v === undefined) continue;
      if (f.type === "table" && Array.isArray(v)) {
        lines.push(`${f.label}:`);
        for (const r of v as string[][]) if (r.some((c) => c.trim())) lines.push(`  - ${r.map((c, i) => (c.trim() ? `${f.columns?.[i] ?? ""}: ${c.trim()}` : "")).filter(Boolean).join("; ")}`);
      } else lines.push(`${f.label}\n  ${String(v).trim()}`);
    }
    if (lines.length) out.push(`${s.title}\n${lines.join("\n")}`);
  }
  return out.join("\n\n");
}

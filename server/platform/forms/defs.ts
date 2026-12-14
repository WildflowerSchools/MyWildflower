// The forms themselves. Each was a Typeform or Google Form linked from a Startup Journey step; the questions are the
// same, minus the ones MyWildflower already knows (your name, email, school). A "request" form also opens a Support@
// request with the answers, so the team works it in the queue; a "survey" is kept for Wildflower to read.

export type FieldType = "text" | "long" | "email" | "date" | "yesno" | "choice" | "multi" | "checklist" | "people";
/** Where a question's answer is already kept (./known.ts): the form shows it, read-only, instead of asking. */
export type KnownSource = "fg.teacherLeaders" | "fg.otherTeacherLeaders" | "fg.mailingAddress" | "fg.affiliated"
  | "fact.visioningAdvice" | "fact.planningAdvice" | "fact.firstYear" | "fact.ages";
export interface Field {
  key: string; label: string; type: FieldType; required?: boolean; help?: string; from?: KnownSource;
  options?: string[];      // choice, multi; checklist rows
  columns?: string[];      // checklist answers per row
}
export interface FormDef {
  key: string; title: string; kind: "survey" | "request"; intro: string; topic?: string;
  /** The old addresses this form replaces, so a step's link opens it here. */
  replaces: string[];
  /** A milestone that must be done before the form can be sent (Matt, Dec 14 2026: legal steps are hard stops). */
  needs?: { from: KnownSource; text: string; link: string };
  fields: Field[];
  done: string;
}

const YNS = ["Yes", "No", "I'm not sure"];

export const FORMS: FormDef[] = [
  {
    key: "visioning_survey", title: "Visioning survey", kind: "survey",
    intro: "At the end of Visioning, tell Wildflower how it went. Your answers help your Operations Guide and help us improve the Startup Journey.",
    replaces: ["typeform.com/to/CHgC2L"],
    fields: [
      { key: "pronouns", label: "Your pronouns", type: "text" },
      { key: "coLeader", label: "Have you found a co-leader? If so, their full name.", type: "text", from: "fg.otherTeacherLeaders" },
      { key: "opsGuide", label: "Your Wildflower Operations Guide", type: "text" },
      { key: "openOn", label: "When are you planning to open your school?", type: "date", from: "fact.firstYear" },
      { key: "adviceDone", label: "Have you completed the advice process on your Visioning Album?", type: "yesno", from: "fact.visioningAdvice" },
      { key: "nameIdea", label: "If you have a name in mind for your school, share it here.", type: "text", help: "Teams choose their name formally in Planning, using the school name selection process." },
      { key: "experience", label: "A few sentences about your Visioning experience", type: "long" },
      { key: "change", label: "Is there anything about Visioning you would change, or wish had gone differently?", type: "long" },
    ],
    done: "Thank you. Your Operations Guide can see your answers.",
  },
  {
    key: "planning_survey", title: "Planning survey", kind: "survey",
    intro: "At the end of Planning, tell Wildflower how it went.",
    replaces: ["typeform.com/to/LCC8HW"],
    fields: [
      { key: "pronouns", label: "Your pronouns", type: "text" },
      { key: "coLeader", label: "Do you have a co-teacher leader? If so, their full name.", type: "text", from: "fg.otherTeacherLeaders" },
      { key: "opsGuide", label: "Your Wildflower Operations Guide", type: "text", required: true },
      { key: "adviceDone", label: "Have you completed the advice process on your Planning Album?", type: "yesno", required: true, from: "fact.planningAdvice" },
      { key: "affiliated", label: "Has your school signed the Network Membership Agreement?", type: "yesno", required: true, from: "fg.affiliated" },
      { key: "openOn", label: "When do you plan to open your school?", type: "date", required: true, from: "fact.firstYear" },
      { key: "experience", label: "One or two sentences about your Planning experience", type: "long" },
    ],
    done: "Thank you. Your Operations Guide can see your answers.",
  },
  {
    key: "membership_request", title: "Network Membership Agreement request", kind: "request", topic: "startup",
    intro: "Fill this in when your school is ready to join the Wildflower Network: you've finished your Planning Album and advice process and talked the decision over with your Operations Guide, Regional Site Entrepreneur and board. Wildflower then sends the agreement to everyone who signs.",
    replaces: ["forms.gle/6dQt9FkE34BRoWct5", "1FAIpQLScMFF3cPHk75HbuCIjuez8ww-zCfYjbLRW77ACG-3I0ZXzZSQ"],
    needs: { from: "fact.planningAdvice", text: "Complete your Planning Advice Process first. The Membership Agreement comes after it.", link: "ssj" },
    fields: [
      { key: "address", label: "School address (or a temporary one)", type: "text", from: "fg.mailingAddress" },
      { key: "signers", label: "Each teacher leader who will sign the Agreement and Acknowledgement form", type: "people", required: true, from: "fg.teacherLeaders" },
      { key: "opsGuide", label: "Your Operations Guide", type: "text" },
      {
        key: "ready", label: "Where things stand", type: "checklist", columns: YNS, required: true,
        options: [
          "We have completed our Visioning album",
          "We have closed the loop on our Visioning advice process",
          "We have followed the Wildflower naming process, sought advice on our school name, and finalized it",
          "We have completed our Planning album",
          "We have closed the loop on our Planning advice process",
          "We have incorporated (Articles of Incorporation approved by the state; not needed for a charter)",
          "We have discussed Network Membership with our Operations Guide and/or Regional Site Entrepreneur",
          "We know the school's expected School Contribution Rate",
          "We have shared and discussed the Network Membership Agreement with our board",
          "We have named someone with authority to sign for the school (not needed for a charter)",
          "We are ready to sign the Network Membership Agreement and the Teacher Leader Acknowledgement and Commitment Appendix",
        ],
      },
      { key: "questions", label: "Do you have questions about Network Membership before signing?", type: "choice", required: true,
        options: ["Yes, we have questions we would like to resolve before signing", "No, we are ready to move ahead"] },
      { key: "questionsText", label: "Your questions", type: "long" },
    ],
    done: "Sent to Wildflower as a Support@ request. The team will send the agreement for everyone to sign, and you'll see it under School documents.",
  },
  {
    key: "tc_setup", title: "Transparent Classroom set-up request", kind: "request", topic: "technology",
    intro: "Ask Wildflower to set up a Transparent Classroom account for your school.",
    replaces: ["forms.gle/78iVEycJ4SxRzTCz5", "1FAIpQLSeR48GA0gOv0RPSama5bI7ROsl8Ihq6LCybQgpNb9Arp-z0jQ"],
    fields: [
      { key: "affiliated", label: "Has your school joined the Wildflower Network?", type: "choice", options: YNS, required: true, from: "fg.affiliated" },
      { key: "address", label: "School address (or city, state and zip code if you don't know it yet)", type: "text", required: true, from: "fg.mailingAddress" },
      { key: "county", label: "Which county is your school likely to be in?", type: "text", required: true },
      { key: "phone", label: "School phone number", type: "text" },
      { key: "schoolEmail", label: "School email (many schools use info@schoolname.org)", type: "email" },
      { key: "ages", label: "Age levels", type: "multi", required: true, options: ["Infant", "Toddler", "Primary", "Lower Elementary", "Upper Elementary", "Adolescent"], from: "fact.ages" },
      { key: "partners", label: "Your partner teacher leaders", type: "people", from: "fg.otherTeacherLeaders" },
      { key: "forms", label: "Which Wildflower template forms should we add to your account?", type: "multi", required: true,
        options: ["Application (with income questions for your region)", "Enrollment Agreement", "Photo and Media Release", "Before and After Care Agreement"] },
    ],
    done: "Sent to Wildflower as a Support@ request. You'll hear back there.",
  },
  {
    key: "website_request", title: "School website request", kind: "request", topic: "technology",
    intro: "Ask Wildflower for help setting up your school's website and domain.",
    replaces: ["typeform.com/to/MQsa1c"],
    fields: [
      { key: "domain", label: "The web address you'd like (or have)", type: "text", help: "For example schoolname.org" },
      { key: "hasSite", label: "Do you already have a website?", type: "yesno", required: true },
      { key: "currentSite", label: "Its address, if so", type: "text" },
      { key: "help", label: "What help do you need?", type: "multi", options: ["Buying a domain", "A Wix site from the Wildflower template", "School email addresses", "Connecting a calendar", "Something else"], required: true },
      { key: "notes", label: "Anything else we should know", type: "long" },
    ],
    done: "Sent to Wildflower as a Support@ request. You'll hear back there.",
  },
];

export const formByKey = (k: string) => FORMS.find((f) => f.key === k) ?? null;

/** The in-app form an old Typeform or Google Form address now opens, if any. */
export function formForLink(link: string): string | null {
  const l = String(link || "");
  return FORMS.find((f) => f.replaces.some((r) => l.includes(r)))?.key ?? null;
}

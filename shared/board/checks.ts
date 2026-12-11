// Health checks for a board and its meetings, from Wildflower's guidance (Board Handbook, role
// description, Talking Points for a Prospective Board Member, Sensible Default Finance Roles).
// Pure functions over plain data, so the web app, Claude's tools and the tests agree.

import { addDays, daysBetween } from "./calendar";
import { MUST_HAVE_SKILLS, OFFICER_NAMES, PACKET_DAYS_BEFORE, type SourceKey } from "./content";

export type Tone = "bad" | "warn" | "good";
export interface Check { key: string; tone: Tone; text: string; source?: SourceKey }

export interface MemberFacts {
  id: string; name: string | null; email: string;
  kind: "director" | "teacher_leader" | "advisor";
  voting: boolean; officer: string | null;
  status: "prospect" | "invited" | "active" | "former";
  termEnd: string | null; skills: string[];
  paidStaff: boolean; relativeOfTl: boolean;
  coiDisclosedOn: string | null;
}

export interface BoardRules { minDirectors: number; quorumNumber: number | null; noticeDays: number; actingTreasurerId?: string | null }

const current = (m: MemberFacts) => m.status === "active" || m.status === "invited";
const label = (m: MemberFacts) => m.name || m.email;

/** The number of voting members needed for a quorum: the board's own number, or a majority. */
export function quorumOf(rules: BoardRules, votingCount: number): number {
  return rules.quorumNumber && rules.quorumNumber > 0 ? rules.quorumNumber : Math.floor(votingCount / 2) + 1;
}

/**
 * Who does the treasurer's work: the named treasurer; if none, the acting treasurer the board chose;
 * if none, the chair.
 */
export function treasurerOf(members: MemberFacts[], rules: BoardRules): { member: MemberFacts | null; how: "named" | "acting" | "chair" | null } {
  const now = members.filter(current);
  const named = now.find((m) => m.officer === "treasurer");
  if (named) return { member: named, how: "named" };
  const acting = rules.actingTreasurerId ? now.find((m) => m.id === rules.actingTreasurerId) : undefined;
  if (acting) return { member: acting, how: "acting" };
  const chair = now.find((m) => m.officer === "chair");
  return chair ? { member: chair, how: "chair" } : { member: null, how: null };
}

/** Checks on the board as a whole, as of a date (YYYY-MM-DD). */
export function boardChecks(members: MemberFacts[], rules: BoardRules, today: string): Check[] {
  const out: Check[] = [];
  const now = members.filter(current);
  const voting = now.filter((m) => m.voting);
  const has = (o: string) => now.some((m) => m.officer === o);

  const t = treasurerOf(members, rules);
  if (!t.member) out.push({ key: "officer_treasurer", tone: "bad", text: "No treasurer, acting treasurer or chair. Someone on the board reviews the bank statements, check register and payroll register every month.", source: "financeRoles" });
  else if (t.how !== "named") out.push({ key: "officer_treasurer", tone: "warn", text: `${label(t.member)} is ${t.how === "acting" ? "the acting treasurer" : "acting treasurer as chair, until the board names one"}. Name a treasurer.`, source: "financeRoles" });
  for (const o of ["chair", "secretary"] as const) {
    if (!has(o)) out.push({ key: `officer_${o}`, tone: "warn", text: `No ${OFFICER_NAMES[o].toLowerCase()}.`, source: o === "secretary" ? "secretary" : "handbook" });
  }
  if (voting.length < rules.minDirectors) {
    out.push({ key: "too_few", tone: "bad", text: `${voting.length} voting member${voting.length === 1 ? "" : "s"}; your bylaws ask for at least ${rules.minDirectors}.`, source: "bylawsOrganizer" });
  }
  for (const m of now) {
    if (!m.termEnd) continue;
    const left = daysBetween(today, m.termEnd);
    if (left < 0) out.push({ key: `term_over_${m.id}`, tone: "bad", text: `${label(m)}'s term ended ${m.termEnd}. Re-elect them or record that they have left.`, source: "handbook" });
    else if (left <= 90) out.push({ key: `term_ending_${m.id}`, tone: "warn", text: `${label(m)}'s term ends ${m.termEnd}. Plan the election or a replacement.`, source: "handbook" });
  }
  const insiders = voting.filter((m) => m.paidStaff || m.relativeOfTl || m.kind === "teacher_leader");
  if (voting.length && insiders.length * 2 >= voting.length) {
    out.push({ key: "independence", tone: "bad", text: `${insiders.length} of ${voting.length} voting members are paid staff, teacher leaders or their relatives. Most of the board should be independent.`, source: "roleDescription" });
  } else if (insiders.length) {
    out.push({ key: "independence", tone: "warn", text: `${insiders.length} voting member${insiders.length === 1 ? " is" : "s are"} paid staff, a teacher leader or a relative. They step out of votes on their own pay or contracts.`, source: "coiPolicy" });
  }
  const yearAgo = addDays(today, -365);
  const noCoi = now.filter((m) => m.kind !== "advisor" && (!m.coiDisclosedOn || m.coiDisclosedOn < yearAgo));
  if (noCoi.length) out.push({ key: "coi", tone: "warn", text: `No conflict of interest disclosure in the last year from ${noCoi.map(label).join(", ")}.`, source: "coiDisclosure" });
  const skills = new Set(now.flatMap((m) => m.skills));
  const missing = MUST_HAVE_SKILLS.filter((s) => !skills.has(s));
  if (missing.length) out.push({ key: "skills", tone: "warn", text: `No one on the board brings: ${missing.join(", ")}.`, source: "skillsMatrix" });
  if (!out.length) out.push({ key: "ok", tone: "good", text: "Officers, terms, independence and skills look in order." });
  return out;
}

export interface MeetingFacts {
  meetsOn: string; status: "planned" | "held" | "cancelled";
  noticeSentOn: string | null; packetSentOn: string | null;
  booksReconciledThrough: string | null;
  minutesStatus: "none" | "draft" | "approved";
  /** Date and time confirmed, so calendar invitations have gone out. */
  confirmed?: boolean;
  /** Members' plans to attend, by member id. */
  rsvp?: Record<string, "yes" | "no" | "maybe">;
  attendance: Record<string, "present" | "remote" | "absent">;
  decisions: { title: string; motion: string | null; outcome: string | null; yes: number | null; no: number | null; abstain: number | null }[];
}

/** Checks on one meeting, as of a date. votingIds are the board's current voting members. */
export function meetingChecks(m: MeetingFacts, rules: BoardRules, votingIds: string[], today: string): Check[] {
  const out: Check[] = [];
  if (m.status === "cancelled") return out;
  const until = daysBetween(today, m.meetsOn);
  if (m.status === "planned") {
    if (!m.noticeSentOn) {
      const due = addDays(m.meetsOn, -rules.noticeDays);
      out.push({ key: "notice", tone: today >= due ? "bad" : "warn", text: `Send notice of the meeting by ${due} (${rules.noticeDays} days before, per your bylaws).`, source: "bylawsOrganizer" });
    }
    if (!m.packetSentOn) {
      const due = addDays(m.meetsOn, -PACKET_DAYS_BEFORE);
      out.push({ key: "packet", tone: today >= due ? "bad" : "warn", text: `Send the board packet by ${due}, a week ahead, so members come ready to decide.`, source: "financeRoles" });
    }
    if (m.confirmed === false && until <= 45) out.push({ key: "confirm", tone: until <= 14 ? "bad" : "warn", text: "Confirm the date and time, so members get their calendar invitations.", source: "holdingMeetings" });
    if (m.rsvp && until <= 14) {
      const yes = votingIds.filter((id) => m.rsvp![id] === "yes").length;
      const no = votingIds.filter((id) => m.rsvp![id] === "no").length;
      const need = quorumOf(rules, votingIds.length);
      if (votingIds.length - no < need) out.push({ key: "quorum_risk", tone: "bad", text: `${no} voting members can't come, so a quorum (${need}) isn't possible. Move the meeting, or plan for written consent.`, source: "secretary" });
      else if (yes < need) out.push({ key: "quorum_unsure", tone: "warn", text: `${yes} of the ${need} voting members needed for a quorum have said they'll come.`, source: "secretary" });
    }
    const noMotion = m.decisions.filter((d) => !d.motion?.trim());
    if (noMotion.length) out.push({ key: "motions", tone: "warn", text: `Write out the motion for: ${noMotion.map((d) => d.title).join(", ")}.`, source: "secretary" });
    if (until <= 14 && (!m.booksReconciledThrough || daysBetween(m.booksReconciledThrough, m.meetsOn) > 62)) {
      out.push({ key: "books", tone: "warn", text: "The financials in the packet should come from books reconciled through the end of last month.", source: "financeRoles" });
    }
  }
  if (m.status === "held" || until < 0) {
    const present = votingIds.filter((id) => m.attendance[id] === "present" || m.attendance[id] === "remote").length;
    const need = quorumOf(rules, votingIds.length);
    if (m.status === "held" && present < need) out.push({ key: "quorum", tone: "bad", text: `${present} voting members recorded present; a quorum is ${need}. Decisions made without a quorum need ratifying.`, source: "secretary" });
    for (const d of m.decisions) {
      if (!d.outcome) { out.push({ key: `outcome_${d.title}`, tone: "warn", text: `Record what happened to: ${d.title}.`, source: "secretary" }); continue; }
      const cast = (d.yes ?? 0) + (d.no ?? 0) + (d.abstain ?? 0);
      if (cast > present && present > 0) out.push({ key: `votes_${d.title}`, tone: "bad", text: `More votes recorded on "${d.title}" (${cast}) than voting members present (${present}).`, source: "secretary" });
    }
    if (m.minutesStatus === "none" && daysBetween(m.meetsOn, today) > 7) out.push({ key: "minutes", tone: "warn", text: "Draft the minutes within a week, while it is fresh; the board approves them at the next meeting.", source: "minutesTips" });
  }
  return out;
}

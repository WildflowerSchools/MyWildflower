// Calls to /api/board. The server runs every change through the same service Claude's tools use, and
// the database decides who may see or change what.

export class ApiError extends Error { constructor(message: string, public status: number) { super(message); } }

async function call<T = any>(method: string, path: string, body?: unknown): Promise<T> {
  const r = await fetch(`/api/board${path}`, { method, credentials: "include", headers: body !== undefined ? { "content-type": "application/json" } : {}, body: body !== undefined ? JSON.stringify(body) : undefined });
  const data = await r.json().catch(() => ({}));
  if (!r.ok) throw new ApiError(data.message ?? `Request failed (${r.status})`, r.status);
  return data as T;
}

export type Role = "manage" | "edit" | "view" | "staff";
export type Tone = "bad" | "warn" | "good";
export interface Check { key: string; tone: Tone; text: string; source?: string }
export interface Board {
  id: string; name: string; schoolName: string; state: string | null; kind: "independent" | "charter"; stage: "new" | "open";
  firstSchoolYear: number | null; fiscalYearStartMonth: number; quorumNumber: number | null; noticeDays: number; termYears: number;
  minDirectors: number; maxDirectors: number | null; writtenConsent: string; openMeetings: boolean; roleDescription: "traditional" | "teal" | "custom";
  roleText: string; hasAudit: boolean; hasLoans: boolean; insuranceRenewalMonth: number | null; shareWithWildflower: boolean; archived: boolean;
  actingTreasurerId: string | null; planMonths: number; agendaTemplate: TemplateItem[] | null; timeZone: string; videoLink: string | null; autoInvites: boolean;
  publicSlug: string | null; publicPage: boolean; publicCalendar: boolean; publicMinutes: boolean; role: Role | null;
  fgSchoolId: string | null;
  /** Settings Field Guide keeps for a linked board (shown read-only). */
  fromFieldGuide?: string[];
}
export interface ProposedMeeting { title: string; meetsOn: string; startTime: string | null }
export interface TemplateItem { section: string; title: string; minutes: number | null }
export interface Member {
  id: string; email: string; name: string | null; kind: "director" | "teacher_leader" | "advisor"; voting: boolean; officer: string | null;
  access: "manage" | "edit" | "view"; status: "prospect" | "invited" | "active" | "former"; termStart: string | null; termEnd: string | null;
  skills: string[]; paidStaff: boolean; relativeOfTl: boolean; coiDisclosedOn: string | null; commitmentsSignedOn: string | null;
  onboarding: string[]; notes: string; roleNote: string; invitedAt: string | null; joinedAt: string | null; inFieldGuide: boolean; emailConfirmed: boolean; confirmSentAt: string | null;
}
export interface Meeting {
  id: string; title: string; planKey: string | null; meetsOn: string; startTime: string | null; location: string; kind: string;
  videoLink: string | null; durationMinutes: number | null; confirmed: boolean; inviteSequence: number; invitesSentAt: string | null;
  rsvp: Record<string, { answer: "yes" | "no" | "maybe"; note: string; at: string }>;
  status: "planned" | "held" | "cancelled"; topic: string; noticeSentOn: string | null; packetSentOn: string | null; booksReconciledThrough: string | null;
  packetLinks: { title: string; url: string }[]; attendance: Record<string, "present" | "remote" | "absent">; guests: string;
  rawNotes: string; minutes: string; minutesStatus: "none" | "draft" | "approved"; minutesApprovedOn: string | null; archivedAt: string | null;
}
export interface AgendaItem {
  id: string; position: number; section: string; title: string; minutes: number | null; presenter: string; notes: string; motion: string;
  closest: string; source: string | null; outcome: string | null; movedBy: string; secondedBy: string; votesYes: number | null; votesNo: number | null;
  votesAbstain: number | null; recused: string; calendarItemId: string | null; resolutionId: string | null;
}
export interface CalendarItem { id: string; schoolYear: number; title: string; kind: string; detail: string; source: string | null; dueOn: string; meetingId: string | null; status: "open" | "done" | "skipped"; doneOn: string | null; note: string }
export interface Resolution { effect: "leadership" | "policy" | "plan" | null; policyUrl: string | null; votes?: Vote[]; id: string; number: string; title: string; body: string; templateKey: string | null; method: string; meetingId: string | null; status: "draft" | "adopted" | "failed" | "rescinded"; adoptedOn: string | null; votesYes: number | null; votesNo: number | null; votesAbstain: number | null }
export interface Action { id: string; meetingId: string | null; title: string; owner: string; dueOn: string | null; doneOn: string | null }
export interface BoardHome {
  board: Board; members: Member[]; myMemberId: string | null; checks: Check[]; upcoming: Meeting[]; recent: Meeting[]; due: CalendarItem[];
  actions: Action[]; quorum: number; votingCount: number; schoolYear: number; fieldGuide: FieldGuideStatus;
}
export interface FieldGuideStatus { configured: boolean; schoolId: string | null; waiting: number; failed: { id: number; label: string; error: string | null }[]; lastSentAt: string | null }
export interface FgSchool { id: string; name: string; status: string | null; state: string | null; openedOn: string | null }
export interface FgPerson { personId: string; name: string; email: string | null; role?: string | null; termEnd?: string | null }
export interface FgPreview {
  settings: { name: string; schoolName: string; state: string | null; stage: "new" | "open"; firstSchoolYear: number | null; fiscalYearStartMonth: number | null };
  teacherLeaders: FgPerson[]; board: FgPerson[];
}
export interface MeetingView {
  board: { id: string; name: string; role: Role; quorumNumber: number | null; noticeDays: number; openMeetings: boolean; videoLink: string | null; timeZone: string; autoInvites: boolean };
  meeting: Meeting; agenda: AgendaItem[]; calendar: CalendarItem[]; resolutions: Resolution[]; actions: Action[];
  members: { id: string; name: string | null; email: string; kind: string; voting: boolean; officer: string | null }[];
  quorum: number; previous: { id: string; title: string; meetsOn: string; minutesStatus: string } | null; checks: Check[]; totalMinutes: number;
  videoLink: string | null; myMemberId: string | null; expected: { votingYes: number; quorumExpected: boolean };
  votes: Record<string, Vote[]>; myVotingMemberId: string | null;
}
export interface Vote { memberId: string; vote: "yes" | "no" | "abstain" }
export interface AttendanceRow {
  member: { id: string; name: string | null; email: string; kind: string; voting: boolean; officer: string | null; status: string };
  held: number; attended: number; absent: number; recorded: number; unrecorded: number; rate: number | null; saidYesThenAbsent: number;
  upcoming: AttendanceCell[]; record: AttendanceCell[];
}
export interface AttendanceCell { meetingId: string; title: string; meetsOn: string; status: string; plan: string | null; planNote: string; attended: string | null }
export interface Guidance {
  sources: Record<string, { title: string; path: string }>;
  roleDescriptions: Record<"traditional" | "teal", { name: string; purpose: string[]; points: string[] }>;
  skills: string[]; officers: string[]; onboarding: { key: string; title: string; source: string | null }[];
  defaultAgenda: TemplateItem[]; resolutionTemplates: { key: string; title: string; when: string; body: string; notes?: string; dated?: string; group: string; cardPath: string; source: string | null }[]; resolutionGroups: { key: string; title: string }[];
  policies: { key: string; title: string; source: string; reviewYears: number }[]; documentKinds: Record<string, string>;
}

const b = (id: string, rest = "") => `/boards/${id}${rest}`;
export const api = {
  me: () => call<{ email: string; firstName: string | null; isStaff: boolean }>("GET", "/me"),
  guidance: () => call<Guidance>("GET", "/guidance"),
  requestLink: (email: string) => call("POST", "/sign-in/request", { email }),
  useLink: (token: string) => call<{ boardId: string | null }>("POST", "/sign-in/use", { token }),
  confirmEmail: (token: string) => call<{ confirmed: true }>("POST", "/confirm-email", { token }),
  publicPage: (slug: string) => call("GET", `/public/${encodeURIComponent(slug)}`),
  list: () => call<{ boards: (Board & { myKind: Member["kind"] | null })[]; canCreate: boolean }>("GET", "/boards"),
  create: (body: any) => call<BoardHome>("POST", "/boards", body),
  get: (id: string) => call<BoardHome>("GET", b(id)),
  moved: (id: string) => call<{ id: string }>("GET", b(id, "/moved")),
  update: (id: string, body: any) => call<BoardHome>("PATCH", b(id), body),
  history: (id: string) => call<{ at: string; who: string; source: string; action: string }[]>("GET", b(id, "/history")),
  addMember: (id: string, body: any) => call<Member>("POST", b(id, "/members"), body),
  updateMember: (id: string, mid: string, body: any) => call<Member>("PATCH", b(id, `/members/${mid}`), body),
  removeMember: (id: string, mid: string) => call("DELETE", b(id, `/members/${mid}`)),
  invite: (id: string, mid: string) => call<{ sent: boolean; email: string }>("POST", b(id, `/members/${mid}/invite`)),
  updateMe: (id: string, body: any) => call("PATCH", b(id, "/me"), body),
  year: (id: string, y: number) => call<{ schoolYear: number; label: string; planned: boolean; items: CalendarItem[]; meetings: Meeting[]; notes: string[] }>("GET", b(id, `/year/${y}`)),
  planYear: (id: string, y: number) => call("POST", b(id, `/year/${y}`)),
  addCalendar: (id: string, body: any) => call<CalendarItem>("POST", b(id, "/calendar"), body),
  updateCalendar: (id: string, itemId: string, body: any) => call<CalendarItem>("PATCH", b(id, `/calendar/${itemId}`), body),
  removeCalendar: (id: string, itemId: string) => call("DELETE", b(id, `/calendar/${itemId}`)),
  attendance: (id: string, q: { memberId?: string; from?: string; to?: string } = {}) => call<{ members: AttendanceRow[]; meetings: { id: string; title: string; meetsOn: string; status: string }[] }>("GET", b(id, `/attendance?${new URLSearchParams(Object.entries(q).filter(([, v]) => v) as [string, string][])}`)),
  meetings: (id: string) => call<Meeting[]>("GET", b(id, "/meetings")),
  addMeeting: (id: string, body: any) => call<MeetingView>("POST", b(id, "/meetings"), body),
  meeting: (id: string, mid: string) => call<MeetingView>("GET", b(id, `/meetings/${mid}`)),
  updateMeeting: (id: string, mid: string, body: any) => call<MeetingView>("PATCH", b(id, `/meetings/${mid}`), body),
  deleteMeeting: (id: string, mid: string) => call("DELETE", b(id, `/meetings/${mid}`)),
  archiveMeeting: (id: string, mid: string, archived: boolean) => call<{ archived: boolean }>("PUT", b(id, `/meetings/${mid}/archive`), { archived }),
  minutesDraft: (id: string, mid: string) => call<{ text: string }>("GET", b(id, `/meetings/${mid}/minutes-draft`)),
  rsvp: (id: string, mid: string, answer: string, note = "") => call("PUT", b(id, `/meetings/${mid}/rsvp`), { answer, note }),
  resendInvites: (id: string, mid: string) => call<{ sent: number }>("POST", b(id, `/meetings/${mid}/invites`)),
  saveAgenda: (id: string, mid: string, body: any) => call<AgendaItem>("POST", b(id, `/meetings/${mid}/agenda`), body),
  deleteAgenda: (id: string, mid: string, itemId: string) => call("DELETE", b(id, `/meetings/${mid}/agenda/${itemId}`)),
  leadership: (id: string) => call<{ enabled: boolean; roles: { action: "remove"; appointment: string; person: string; label: string }[] }>("GET", b(id, "/leadership")),
  proposeLeadership: (id: string, body: { action: "remove"; appointment: string; person: string } | { action: "appoint" | "interim"; email: string; through?: string }) => call<Resolution>("POST", b(id, "/leadership"), body),
  resolutions: (id: string) => call<Resolution[]>("GET", b(id, "/resolutions")),
  draftResolution: (id: string, body: any) => call<Resolution>("POST", b(id, "/resolutions"), body),
  updateResolution: (id: string, rid: string, body: any) => call<Resolution>("PATCH", b(id, `/resolutions/${rid}`), body),
  decideResolution: (id: string, rid: string, body: any) => call<Resolution>("POST", b(id, `/resolutions/${rid}/decide`), body),
  deleteResolution: (id: string, rid: string) => call("DELETE", b(id, `/resolutions/${rid}`)),
  actions: (id: string, done = false) => call<Action[]>("GET", b(id, `/actions${done ? "?done=1" : ""}`)),
  addAction: (id: string, body: any) => call<Action>("POST", b(id, "/actions"), body),
  updateAction: (id: string, aid: string, body: any) => call<Action>("PATCH", b(id, `/actions/${aid}`), body),
  documents: (id: string) => call<{ documents: any[]; policies: any[]; missing: string[]; canShare?: boolean }>("GET", b(id, "/documents")),
  addDocument: (id: string, body: any) => call("POST", b(id, "/documents"), body),
  shareDocument: (id: string, did: string) => call("POST", b(id, `/documents/${did}/share`)),
  unshareDocument: (id: string, did: string) => call("DELETE", b(id, `/documents/${did}/share`)),
  removeDocument: (id: string, did: string) => call("DELETE", b(id, `/documents/${did}`)),
  fgSchools: (q: string) => call<{ configured: boolean; schools: FgSchool[] }>("GET", `/field-guide/schools?q=${encodeURIComponent(q)}`),
  fgSchool: (fgid: string) => call<FgPreview>("GET", `/field-guide/schools/${fgid}`),
  fgUpdate: (id: string) => call<{ added: string[]; linked: string[]; noEmail: string[]; home: BoardHome }>("POST", b(id, "/field-guide/update")),
  proposeMeetings: (id: string, description: string) => call<{ meetings: ProposedMeeting[]; note: string; source: "standard" | "description" }>("POST", b(id, "/schedule/propose"), { description }),
  acceptMeetings: (id: string, meetings: ProposedMeeting[]) => call<{ added: number; skipped: number }>("POST", b(id, "/schedule/accept"), { meetings }),
  reorderAgenda: (id: string, mid: string, ids: string[]) => call("PUT", b(id, `/meetings/${mid}/agenda-order`), { ids }),
  vote: (id: string, kind: "agenda" | "resolution", itemId: string, vote: "yes" | "no" | "abstain" | null) => call("PUT", b(id, `/votes/${kind}/${itemId}`), { vote }),
  fgRetry: (id: string) => call<{ retrying: number }>("POST", b(id, "/field-guide/retry")),
};

// The left menu, built once here and drawn by both the MyWildflower site (components/Nav.js) and the board
// and facilities pages (client/src/components/AppFrame.tsx), so every page has the same menu.
// A person's schools: their own (teacher leader or staff), the ones they guide, and the schools whose
// boards they sit on. Each school's part of the menu follows its stage: an open school gets its
// everyday areas, a school on its Startup Journey gets the journey.

import { asUser } from "../db";

export interface MenuItem {
  key: string; label: string; href: string; icon: string; outside?: boolean;
  /** The item is "selected" on pages whose path starts with any of these. */
  match?: string[];
  /** Folded items (the Startup Journey's parts on an open school). */
  children?: MenuItem[];
  /** A translation key the site uses instead of label when it has one. */
  i18n?: string;
}
export interface MenuSection { label: string | null; i18n?: string; items: MenuItem[] }
export interface MenuSchool {
  key: string; name: string; relation: "teacher_leader" | "member" | "guide" | "board";
  stage: "open" | "startup" | "none"; checklistKey: string | null; journeyKey: string | null; boardId: string | null;
  home: string; sections: MenuSection[];
}

const norm = (s: string | null | undefined) => (s ?? "").toLowerCase().replace(/^wildflower\s+/, "").replace(/[^a-z0-9]+/g, " ").trim();

const SITE_NOW = () => new Date();

function schoolSections(s: Omit<MenuSchool, "sections" | "home">, now = SITE_NOW()): MenuSection[] {
  const base = `/school/${encodeURIComponent(s.key)}`;
  const board: MenuItem = s.boardId
    ? { key: "board", label: "Board", href: `/board/${s.boardId}`, icon: "group", outside: true, match: [`/board/${s.boardId}`] }
    : { key: "board", label: "Board", href: "/board", icon: "group", outside: true, match: ["/board"] };
  const facilitiesUrl = s.relation === "teacher_leader" || s.relation === "member" ? `/facilities?schoolKey=${encodeURIComponent(s.key)}` : "/facilities";
  const facilities: MenuItem = { key: "facilities", label: "Facilities", href: facilitiesUrl, icon: "buildingHouse", outside: true, match: ["/facilities"] };
  const documents: MenuItem = { key: "documents", label: "Documents", href: `${base}/documents`, icon: "fileBlank", match: [`${base}/documents`] };
  const support: MenuItem = { key: "support", label: "Support@", href: `${base}/support`, icon: "homeHeart", match: [`${base}/support`, `${base}/open-school/`] };
  // Families holds students, re-enrollment and admissions (the old Enrollment pages, whose links lead here).
  const families: MenuItem = { key: "families", label: "Families", href: `${base}/families`, icon: "userCircle", match: [`${base}/families`, `${base}/enrollment`] };
  const staff: MenuItem = { key: "staff", label: "Staff", href: `${base}/staff`, icon: "user", match: [`${base}/staff`] };
  const finance: MenuItem = { key: "finance", label: "Finance", href: `${base}/finance`, icon: "wallet", match: [`${base}/finance`] };
  // Planning holds the startup plan and the annual plans; gifts have their own Fundraising page (Matt, Dec 14 2026).
  // An open school lands on its annual plans; a school on the Startup Journey on its startup plan, the first tab.
  const planning: MenuItem = {
    key: "planning", label: "Planning", href: s.checklistKey ? `${base}/plan` : `${base}/profile`, icon: "calendarStar",
    match: [`${base}/plan`, `${base}/profile`],
  };
  const fundraising: MenuItem = { key: "fundraising", label: "Fundraising", href: `${base}/fundraising`, icon: "star", match: [`${base}/fundraising`] };
  const filings: MenuItem = { key: "filings", label: "Filings", href: `${base}/filings`, icon: "checkDouble", match: [`${base}/filings`] };
  const settings: MenuItem = { key: "settings", label: "School settings", href: `${base}/settings`, icon: "cog", match: [`${base}/settings`, `${base}/enrollment/settings`] };
  const todos: MenuItem = { key: "todos", label: "Your to-dos", href: `${base}/to-do-list`, icon: "inbox", match: [`${base}/to-do-list`] };
  const journeyParts: MenuItem[] = s.journeyKey
    ? ([
        ["visioning", "Visioning", "ssj_phases.visioning"],
        ["planning", "Planning", "ssj_phases.planning"],
        ["startup", "Startup", "ssj_phases.startup"],
        ["milestones", "Milestones", "ssj_ui_content.milestones"],
      ] as const).map(([k, label, i18n]) => ({
        key: `journey-${k}`, label, i18n, icon: "", href: `${base}/ssj/${s.journeyKey}/${k}`, match: [`${base}/ssj/${s.journeyKey}/${k}`],
      }))
    : [];

  if (s.relation === "board" && !s.checklistKey && !s.journeyKey) {
    return [{ label: null, items: [board, facilities] }];
  }
  if (s.checklistKey) {
    const osc = `${base}/open-school/${s.checklistKey}`;
    support.match = [`${base}/support`];
    return [
      {
        label: null,
        items: [
          { key: "home", label: "Home", href: base, icon: "home", match: [`=${base}`, `=${osc}`] },
          families, finance, staff, board, documents, support, todos,
        ],
      },
      {
        label: "When you need it",
        items: [
          // This school year's checklist steps show up in Your to-dos; the whole checklist is here (Matt, Dec 14 2026).
          { key: "checklist", label: "Checklist", href: `${osc}/checklist/${now.getFullYear()}/${now.getMonth() + 1}`, icon: "calendarCheck", match: [`${osc}/checklist`] },
          planning,
          fundraising,
          filings,
          facilities,
          ...(s.journeyKey ? [{ key: "journey", label: "Startup Journey", href: `${base}/ssj/${s.journeyKey}/milestones`, icon: "map", match: [`${base}/ssj/`], children: journeyParts }] : []),
          settings,
        ],
      },
    ];
  }
  support.match = [`${base}/support`];
  // No Startup Journey section in the menu: the home page's cards lead into the journey, and Home stays
  // highlighted while you browse it (Matt, Dec 17 2026).
  const homeMatch = s.journeyKey ? [`=${base}`, `${base}/ssj/`] : [`=${base}`];
  return [
    { label: null, items: [{ key: "home", label: "Home", href: base, icon: "home", match: homeMatch }, todos] },
    { label: "Also for your school", items: [planning, fundraising, filings, facilities, board, families, staff, finance, documents, support, settings] },
  ];
}

/** The whole menu for the signed-in person. */
export async function menuFor(userId: string) {
  return asUser(userId, async (q) => {
    const [flags] = await q<{ admin: boolean; team: boolean; staff: boolean; program: boolean; library: boolean; mw: number | null }>(
      `SELECT wf_is_feedback_admin() AS admin, wf_is_support_team() AS team, wf_is_staff() AS staff, wf_is_program_staff() AS program,
              wf_has_feature('library') AS library, wf_mw_user_id() AS mw`);
    const rows = await q<{ school_key: string; school_name: string; relation: MenuSchool["relation"]; workflow_key: string | null; recurring: boolean }>(
      "SELECT * FROM wf_my_menu_schools()");
    const boards = await q<{ id: string; name: string; school_name: string; kind: string | null }>(
      `SELECT b.id, b.name, b.school_name,
              (SELECT m.kind FROM board_members m WHERE m.board_id = b.id AND m.status IN ('invited', 'active') AND m.email IN (SELECT wf_my_emails())
                ORDER BY m.kind = 'teacher_leader' DESC LIMIT 1) AS kind
         FROM board_boards b
        WHERE wf_board_role(b.id) IN ('manage', 'edit', 'view') AND b.archived_at IS NULL
        ORDER BY b.name`);
    // A school's board has the school's Field Guide id (Dec 16 2026).
    const fgIds = new Map((await q<{ school_key: string; fg_school_id: string }>("SELECT * FROM wf_my_school_fg_ids()")).map((r) => [r.fg_school_id, r.school_key]));

    const bySchool = new Map<string, Omit<MenuSchool, "sections" | "home">>();
    const rank = { teacher_leader: 0, member: 1, guide: 2, board: 3 } as const;
    for (const r of rows) {
      const s = bySchool.get(r.school_key) ?? { key: r.school_key, name: r.school_name, relation: r.relation, stage: "none" as const, checklistKey: null, journeyKey: null, boardId: null };
      if (rank[r.relation] < rank[s.relation]) s.relation = r.relation;
      if (r.workflow_key && r.recurring) s.checklistKey = r.workflow_key;
      if (r.workflow_key && !r.recurring) s.journeyKey = r.workflow_key;
      bySchool.set(r.school_key, s);
    }
    // A board belongs to the school with its Field Guide id; schools MyWildflower hasn't tied to Field Guide yet match by name.
    const unmatched: typeof boards = [];
    for (const b of boards) {
      const target = bySchool.get(fgIds.get(b.id) ?? "");
      if (target && !target.boardId) target.boardId = b.id;
      else unmatched.push(b);
    }
    for (const b of unmatched.splice(0)) {
      const target = Array.from(bySchool.values()).find((s) => !s.boardId && (norm(s.name) === norm(b.school_name) || norm(s.name) === norm(b.name)));
      if (target) target.boardId = b.id;
      else unmatched.push(b);
    }
    // One school and one board of your own that didn't match by name: they go together.
    const mine = Array.from(bySchool.values()).filter((s) => s.relation === "teacher_leader" || s.relation === "member");
    const ownBoards = unmatched.filter((b) => b.kind === "teacher_leader");
    if (mine.length === 1 && !mine[0].boardId && ownBoards.length === 1) {
      mine[0].boardId = ownBoards[0].id;
      unmatched.splice(unmatched.indexOf(ownBoards[0]), 1);
    }
    for (const b of unmatched) {
      bySchool.set(`board-${b.id}`, { key: `board-${b.id}`, name: b.school_name || b.name, relation: "board", stage: "none", checklistKey: null, journeyKey: null, boardId: b.id });
    }

    const schools: MenuSchool[] = Array.from(bySchool.values())
      .map((s) => ({ ...s, stage: (s.checklistKey ? "open" : s.journeyKey ? "startup" : "none") as MenuSchool["stage"] }))
      .sort((a, b) => rank[a.relation] - rank[b.relation] || a.name.localeCompare(b.name))
      .map((s) => ({ ...s, home: s.relation === "board" && !s.checklistKey && !s.journeyKey ? `/board/${s.boardId}` : `/school/${encodeURIComponent(s.key)}`, sections: schoolSections(s) }));

    const wildflower: MenuItem[] = [
      ...(flags?.library ? [{ key: "library", label: "Wisdom", href: "/library", icon: "bookOpen", match: ["/library"] }] : []),
      { key: "network", label: "Network", href: "/network", icon: "bookReader", match: ["/network"] },
      ...(rows.some((r) => r.relation === "guide") ? [{ key: "your-schools", label: "Your Schools", href: "/your-schools", icon: "buildingHouse", match: ["/your-schools"] }] : []),
      ...(flags?.team ? [{ key: "support-queue", label: "Support@ queue", href: "/admin/support", icon: "homeHeart", match: ["=/admin/support"] }] : []),
      ...(flags?.team && !flags?.admin ? [{ key: "filing-links", label: "Filing links", href: "/admin/filing-links", icon: "checkDouble", match: ["=/admin/filing-links"] }] : []),
      ...(flags?.admin || flags?.program ? [{ key: "roadmap", label: "Roadmap", href: "/roadmap", icon: "flag", match: ["=/roadmap"] }] : []),
      ...(!flags?.admin && flags?.program ? [{ key: "feedback", label: "Feedback", href: "/admin/feedback", icon: "inbox", match: ["=/admin/feedback"] }] : []),
    ];
    return { schools, wildflower, isAdmin: !!flags?.admin };
  });
}

/** True when this menu item is the page at this path. */
export function isSelected(item: MenuItem, path: string): boolean {
  return (item.match ?? []).some((m) => (m.startsWith("=") ? path === m.slice(1) : path.startsWith(m)));
}

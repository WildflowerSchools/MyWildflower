// The frame the board and facilities pages share with the rest of MyWildflower. The left menu is the
// same one the site draws (components/Nav.js): both are built by the host app at GET /api/menu
// (server/platform/menu), with the same school switcher at the top. The school picked here is
// remembered (mwCurrentSchoolId in this browser) and the site opens on it too.
import { useEffect, useState, type ReactNode } from "react";
import { FeedbackButton } from "@/facilities/FeedbackButton";

type Area = "board" | "facilities";

/** Classes for the page around the frame: room for the menu on wide screens, MyWildflower's colors and type. */
export const frameShell = "min-h-screen bg-[#F7F7F7] text-[#1A1A1A] font-[Inter,'Helvetica_Neue',Helvetica,Arial,sans-serif] lg:pl-64";
/** The page header and tabs every MyWildflower area page uses (the site's components/AreaPage.js draws the same). */
export const pageBody = "px-6 py-6";
export const pageTitle = "text-2xl font-semibold text-[#1A1A1A]";
export const tabRow = "-mb-px flex gap-6 overflow-x-auto";
export const tabClass = (on: boolean) =>
  `whitespace-nowrap border-b-2 pb-2.5 pt-1 text-[15px] font-semibold ${on ? "border-[#00A69C] text-[#007E77]" : "border-transparent text-[#6B6B6B] hover:text-[#1A1A1A]"}`;
/** The same look without the menu, for sign-in and public pages. */
export const plainShell = "min-h-screen bg-[#F7F7F7] text-[#1A1A1A] font-[Inter,'Helvetica_Neue',Helvetica,Arial,sans-serif]";

interface MenuItem { key: string; label: string; href: string; icon: string; outside?: boolean; match?: string[]; children?: MenuItem[] }
interface MenuSection { label: string | null; items: MenuItem[] }
export interface MenuSchool { key: string; name: string; relation: string; boardId: string | null; home: string; sections: MenuSection[] }
interface Menu { schools: MenuSchool[]; wildflower: MenuItem[] }

const REMEMBERED = "mwCurrentSchoolId";
const CACHE = "mwMenu";
let memory: Menu | null = null;

/** The shared menu, cached for the browser tab so pages don't flicker. */
export function useMenu(): Menu | null {
  const [menu, setMenu] = useState<Menu | null>(() => {
    if (memory) return memory;
    try { const raw = sessionStorage.getItem(CACHE); return raw ? JSON.parse(raw) : null; } catch { return null; }
  });
  useEffect(() => {
    let live = true;
    fetch("/api/menu", { credentials: "same-origin" })
      .then((r) => (r.ok ? r.json() : null))
      .then((m: Menu | null) => {
        if (!m) return;
        memory = m;
        try { sessionStorage.setItem(CACHE, JSON.stringify(m)); } catch { /* private mode */ }
        if (live) setMenu(m);
      })
      .catch(() => {});
    return () => { live = false; };
  }, []);
  return menu;
}

/** The school the menu is about: the one whose board is open, else the last one picked, else the first. */
export function currentSchool(menu: Menu | null): MenuSchool | null {
  const schools = menu?.schools ?? [];
  if (!schools.length) return null;
  const key = window.location.pathname.startsWith("/facilities") && new URLSearchParams(window.location.search).get("schoolKey");
  const active = key && schools.find((s) => s.key === key);
  if (active) return active;
  const boardId = /^\/board\/([0-9a-f-]{36})/.exec(window.location.pathname)?.[1];
  let remembered: string | null = null;
  try { remembered = localStorage.getItem(REMEMBERED); } catch { /* ignore */ }
  return (boardId && schools.find((s) => s.boardId === boardId)) || (remembered && schools.find((s) => s.key === remembered)) || schools[0];
}

const selected = (item: MenuItem, path: string) => (item.match ?? []).some((m) => (m.startsWith("=") ? path === m.slice(1) : path.startsWith(m)));

// Small line icons, so the frame needs no icon package. Keys match the site's icon names.
const ico = (d: string) => <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round" className="h-5 w-5"><path d={d} /></svg>;
const ICONS: Record<string, ReactNode> = {
  home: ico("M3 11l9-7 9 7M5 10v10h14V10"),
  calendarCheck: ico("M4 6h16v14H4zM4 10h16M8 3v4M16 3v4M9 15l2 2 4-4"),
  group: ico("M16 19v-1a4 4 0 00-8 0v1M12 11a3 3 0 100-6 3 3 0 000 6M20 19v-1a3 3 0 00-3-3M4 19v-1a3 3 0 013-3"),
  user: ico("M12 12a4 4 0 100-8 4 4 0 000 8zM4 21c0-4 3.6-7 8-7s8 3 8 7"),
  userCircle: ico("M12 21a9 9 0 100-18 9 9 0 000 18zM12 12a3 3 0 100-6 3 3 0 000 6M6.5 18.5c1.2-2 3.2-3 5.5-3s4.3 1 5.5 3"),
  fileBlank: ico("M6 3h8l4 4v14H6zM14 3v4h4"),
  wallet: ico("M4 7h15v12H4zM4 7l11-3v3M15 13h2"),
  homeHeart: ico("M3 11l9-7 9 7M5 10v10h14V10M12 17s-3-1.8-3-3.6A1.6 1.6 0 0112 13a1.6 1.6 0 013 .4c0 1.8-3 3.6-3 3.6z"),
  inbox: ico("M4 13l2-8h12l2 8v6H4zM4 13h5l1 2h4l1-2h5"),
  buildingHouse: ico("M4 21V8l8-5 8 5v13M9 21v-6h6v6"),
  map: ico("M9 4L3 6v14l6-2 6 2 6-2V4l-6 2zM9 4v14M15 6v14"),
  bookOpen: ico("M4 5a2 2 0 012-2h13v16H6a2 2 0 00-2 2zM4 5v16"),
  bookReader: ico("M12 12a4 4 0 100-8 4 4 0 000 8zM4 21a8 8 0 0116 0"),
  flag: ico("M5 21V4h11l-1 4 1 4H5"),
  checkDouble: ico("M2 12l5 5L17 7M12 17l10-10"),
};

function Item({ item, path, small }: { item: MenuItem; path: string; small?: boolean }) {
  const on = selected(item, path);
  return (
    <a href={item.href} className={`flex items-center gap-3 rounded-lg px-3 ${small ? "py-1.5 pl-11 text-sm font-normal" : "py-2.5 text-[15px] font-semibold"} ${on ? "bg-[#F7F7F7] text-[#00A69C]" : "text-[#1A1A1A] hover:bg-[#F7F7F7]"}`}>
      {small ? null : <span className={`flex h-5 w-5 items-center justify-center ${on ? "text-[#00A69C]" : "text-[#6B6B6B]"}`}>{ICONS[item.icon] ?? null}</span>}
      {item.label}
    </a>
  );
}

function Folded({ item, path }: { item: MenuItem; path: string }) {
  const [open, setOpen] = useState(selected(item, path));
  return (
    <div>
      <button onClick={() => setOpen(!open)} className="flex w-full items-center gap-3 rounded-lg px-3 py-2.5 text-left text-[15px] font-semibold text-[#1A1A1A] hover:bg-[#F7F7F7]">
        <span className="flex h-5 w-5 items-center justify-center text-[#6B6B6B]">{ICONS[item.icon] ?? null}</span>{item.label}
      </button>
      {open ? item.children!.map((c) => <Item key={c.key} item={c} path={path} small />) : null}
    </div>
  );
}

const Label = ({ children }: { children: ReactNode }) => <p className="px-3 pb-1 pt-4 text-xs font-semibold uppercase tracking-wider text-[#999999]">{children}</p>;

function Sections({ sections, path }: { sections: MenuSection[]; path: string }) {
  return (
    <>
      {sections.map((s, i) => (
        <div key={i}>
          {s.label ? <Label>{s.label}</Label> : null}
          {s.items.map((it) => (it.children?.length ? <Folded key={it.key} item={it} path={path} /> : <Item key={it.key} item={it} path={path} small={!it.icon} />))}
        </div>
      ))}
    </>
  );
}

const RELATION: Record<string, string> = { guide: "you guide", board: "board" };

function Menu({ area, email }: { area: Area; email: string | null }) {
  const menu = useMenu();
  const current = currentSchool(menu);
  const path = window.location.pathname;
  const pick = (key: string) => {
    if (key === "__find") { window.location.assign("/network"); return; }
    const s = menu?.schools.find((x) => x.key === key);
    if (!s) return;
    try { localStorage.setItem(REMEMBERED, s.key); } catch { /* ignore */ }
    // Stay where you are when the other school has the same thing: its board, or the facilities toolkit.
    if (area === "board") window.location.assign(s.boardId ? `/board/${s.boardId}` : "/board?all=1");
    else if (area === "facilities") window.location.assign(s.sections.flatMap((section) => section.items).find((item) => item.key === "facilities")?.href ?? "/facilities");
    else window.location.assign(s.home);
  };
  return (
    <div className="flex h-full flex-col justify-between">
      <div className="min-h-0 overflow-y-auto">
        <a href={current?.home ?? "/network"} className="block px-3 pb-4 pt-2"><img src="/assets/images/wildflower-logo.png" alt="Wildflower" className="h-7" /></a>
        {!menu ? (
          <div className="space-y-2 px-3">{[0, 1, 2].map((i) => <div key={i} className="h-8 animate-pulse rounded bg-[#F0F0F0]" />)}</div>
        ) : (
          <>
            {current ? (
              <div className="px-1 pb-2">
                <p className="px-2 pb-1 text-xs font-semibold uppercase tracking-wider text-[#999999]">Your school</p>
                <select aria-label="Your school" value={current.key} onChange={(e) => pick(e.target.value)}
                  className="w-full rounded-lg border border-[#DADADA] bg-white px-3 py-2 text-[15px] font-semibold text-[#1A1A1A] focus:border-[#00A69C] focus:outline-none">
                  {menu.schools.map((s) => <option key={s.key} value={s.key}>{RELATION[s.relation] ? `${s.name} (${RELATION[s.relation]})` : s.name}</option>)}
                  <option value="__find">Find another school…</option>
                </select>
              </div>
            ) : null}
            {current ? <Sections sections={current.sections} path={path} /> : null}
            <div className="my-3 border-t border-[#EAEAEA]" />
            <Sections sections={[{ label: "Wildflower", items: menu.wildflower }]} path={path} />
          </>
        )}
      </div>
      <div className="space-y-2 border-t border-[#EAEAEA] px-3 pt-3">
        <FeedbackButton source={area} className="text-sm font-semibold text-[#1A1A1A] hover:text-[#00A69C]" />
        {email ? <p className="truncate text-xs text-[#6B6B6B]" title={email}>{email}</p> : null}
        <a className="block text-sm font-semibold text-[#007E77] hover:underline" href="/api/logout">Log out</a>
      </div>
    </div>
  );
}

/**
 * The left menu (a drawer on phones, opened from a slim bar that shows only on phones). Put it first inside a div
 * with frameShell. Page notes such as "View only" go in the page's own header.
 */
export function AppFrame({ area, email }: { area: Area; email: string | null }) {
  const [open, setOpen] = useState(false);
  useEffect(() => {
    if (!open) return;
    const close = (e: KeyboardEvent) => { if (e.key === "Escape") setOpen(false); };
    window.addEventListener("keydown", close);
    return () => window.removeEventListener("keydown", close);
  }, [open]);
  return (
    <>
      <aside className="fixed inset-y-0 left-0 z-30 hidden w-64 border-r border-[#EAEAEA] bg-white px-3 py-4 lg:block">
        <Menu area={area} email={email} />
      </aside>
      {open ? (
        <div className="fixed inset-0 z-40 lg:hidden" role="dialog" aria-modal="true">
          <button aria-label="Close menu" className="absolute inset-0 bg-black/30" onClick={() => setOpen(false)} />
          <aside className="absolute inset-y-0 left-0 w-72 bg-white px-3 py-4 shadow-xl"><Menu area={area} email={email} /></aside>
        </div>
      ) : null}
      {/* No bar across the top on wide screens: the page's own heading comes first, as on every other page. On a
          phone, a slim bar holds the menu button. */}
      <header className="border-b border-[#EAEAEA] bg-white lg:hidden">
        <div className="flex items-center justify-between gap-4 px-4 py-2.5">
          <button className="rounded-md p-1.5 text-[#1A1A1A] hover:bg-[#F7F7F7]" aria-label="Open menu" onClick={() => setOpen(true)}>
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} className="h-6 w-6"><path d="M4 6h16M4 12h16M4 18h16" /></svg>
          </button>
        </div>
      </header>
    </>
  );
}

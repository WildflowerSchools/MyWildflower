// The frame the board and facilities pages share with the rest of MyWildflower: the same left
// menu position, logo, colors and type, so moving between the school home, the board and the
// facilities toolkit feels like one app. The MyWildflower site remembers the school you were on
// (mwCurrentSchoolId in this browser); "School home" goes back there.
import { useEffect, useState, type ReactNode } from "react";
import { FeedbackButton } from "@/facilities/FeedbackButton";

type Area = "board" | "facilities";

/** Classes for the page around the frame: room for the menu on wide screens, MyWildflower's colors and type. */
export const frameShell = "min-h-screen bg-[#F7F7F7] text-[#1A1A1A] font-[Inter,'Helvetica_Neue',Helvetica,Arial,sans-serif] lg:pl-64";
/** The same look without the menu, for sign-in and public pages. */
export const plainShell = "min-h-screen bg-[#F7F7F7] text-[#1A1A1A] font-[Inter,'Helvetica_Neue',Helvetica,Arial,sans-serif]";

function schoolHome(): string {
  try {
    const id = localStorage.getItem("mwCurrentSchoolId");
    return id ? `/school/${encodeURIComponent(id)}` : "/network";
  } catch {
    return "/network";
  }
}

function Item({ href, icon, label, active }: { href: string; icon: ReactNode; label: string; active?: boolean }) {
  return (
    <a href={href} className={`flex items-center gap-3 rounded-lg px-3 py-2.5 text-[15px] font-semibold ${active ? "bg-[#F7F7F7] text-[#00A69C]" : "text-[#1A1A1A] hover:bg-[#F7F7F7]"}`}>
      <span className={`flex h-5 w-5 items-center justify-center ${active ? "text-[#00A69C]" : "text-[#6B6B6B]"}`}>{icon}</span>
      {label}
    </a>
  );
}

// Small line icons, so the frame needs no icon package.
const ico = (d: string) => <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round" className="h-5 w-5"><path d={d} /></svg>;
const HOME = ico("M3 11l9-7 9 7M5 10v10h14V10");
const GROUP = ico("M16 19v-1a4 4 0 00-8 0v1M12 11a3 3 0 100-6 3 3 0 000 6M20 19v-1a3 3 0 00-3-3M4 19v-1a3 3 0 013-3");
const BUILDING = ico("M4 21V8l8-5 8 5v13M9 21v-6h6v6");
const BOOK = ico("M4 5a2 2 0 012-2h13v16H6a2 2 0 00-2 2zM4 5v16");
const PEOPLE = ico("M12 12a4 4 0 100-8 4 4 0 000 8zM4 21a8 8 0 0116 0");

function Menu({ area, email }: { area: Area; email: string | null }) {
  return (
    <div className="flex h-full flex-col justify-between">
      <div>
        <a href={schoolHome()} className="block px-3 pb-4 pt-2"><img src="/assets/images/wildflower-logo.png" alt="Wildflower" className="h-7" /></a>
        <p className="px-3 pb-1 pt-2 text-xs font-semibold uppercase tracking-wider text-[#999999]">Your school</p>
        <Item href={schoolHome()} icon={HOME} label="School home" />
        <Item href="/board" icon={GROUP} label="Board" active={area === "board"} />
        <Item href="/facilities" icon={BUILDING} label="Facilities" active={area === "facilities"} />
        <p className="px-3 pb-1 pt-4 text-xs font-semibold uppercase tracking-wider text-[#999999]">Wildflower</p>
        <Item href="/library" icon={BOOK} label="Library" />
        <Item href="/network" icon={PEOPLE} label="Network" />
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
 * The left menu (a drawer on phones) and a slim bar at the top of the page for page-level notes
 * such as "View only". Put it first inside a div with frameShell.
 */
export function AppFrame({ area, children, email }: { area: Area; children?: ReactNode; email: string | null }) {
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
      <header className="border-b border-[#EAEAEA] bg-white">
        <div className="mx-auto flex max-w-6xl items-center justify-between gap-4 px-4 py-2.5">
          <button className="rounded-md p-1.5 text-[#1A1A1A] hover:bg-[#F7F7F7] lg:hidden" aria-label="Open menu" onClick={() => setOpen(true)}>
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} className="h-6 w-6"><path d="M4 6h16M4 12h16M4 18h16" /></svg>
          </button>
          <span className="text-sm font-semibold text-[#6B6B6B]">{area === "board" ? "Board" : "Facilities"}</span>
          <div className="flex items-center gap-4 text-sm">{children}</div>
        </div>
      </header>
    </>
  );
}

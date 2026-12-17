// The board tool's entry pages: sign-in (MyWildflower, or an emailed link for board members), the list
// of boards, and a board's public page for the school's website.
import { useEffect, useState } from "react";
import { Link, useLocation, useRoute } from "wouter";
import { Card } from "@/facilities/ui";
import { api, type FgSchool } from "./api";
import { SchoolPicker, SchoolPreview } from "./fieldguide";
import { currentSchool, useMenu } from "@/components/AppFrame";
import { Badge, btn, btn2, Err, plainShell, fmtDate, fmtTime, input, link, muted, Note, OFFICER_LABEL, pageBody, shell, TopBar, useLoad } from "./shared";

// ---------- confirm an email address ----------
export function BoardConfirmEmailPage() {
  const token = new URLSearchParams(window.location.search).get("token");
  const [state, setState] = useState<"working" | "done" | "error">(token ? "working" : "error");
  const [error, setError] = useState<string | null>(token ? null : "That link isn't complete. Copy the whole link from the email.");
  useEffect(() => {
    if (!token) return;
    api.confirmEmail(token).then(() => setState("done")).catch((e) => { setError(e.message); setState("error"); })
      .finally(() => window.history.replaceState(null, "", "/board/confirm-email"));
  }, [token]);
  return (
    <div className={`${plainShell} flex items-center justify-center px-4`}>
      <main className="w-full max-w-md rounded-2xl border border-[#EAEAEA] bg-white p-8 shadow-sm">
        <h1 className="font-semibold text-3xl text-[#007E77]">Wildflower Board</h1>
        {state === "working" ? <p className="mt-6 text-sm">Confirming your email address…</p> : null}
        {state === "done" ? <div className="mt-6"><Note tone="good">Thank you. Your email address is confirmed.</Note><p className={`mt-4 text-sm ${muted}`}>When your board invites you, you'll get a separate email with a link to sign in. You can also <Link className={link} href="/board/sign-in">ask for a sign-in link</Link>.</p></div> : null}
        <div className="mt-4"><Err msg={error} /></div>
      </main>
    </div>
  );
}

// ---------- sign-in ----------
export function BoardSignInPage() {
  const [cfg, setCfg] = useState<{ emailLogin: string | null; google: boolean } | null>(null);
  const [email, setEmail] = useState("");
  const [state, setState] = useState<"idle" | "sending" | "sent" | "using">("idle");
  const [error, setError] = useState<string | null>(null);
  const params = new URLSearchParams(window.location.search);
  const token = params.get("token");
  const next = params.get("next") || "/board";
  useEffect(() => { fetch("/api/auth/config").then((r) => r.json()).then(setCfg).catch(() => setCfg({ emailLogin: null, google: false })); }, []);
  useEffect(() => {
    if (!token) return;
    setState("using");
    // A full page load afterwards, so the whole app sees the new sign-in.
    api.useLink(token).then((r) => { window.location.replace(r.boardId ? `/board/${r.boardId}` : "/board"); })
      .catch((e) => { setError(e.message); setState("idle"); window.history.replaceState(null, "", "/board/sign-in"); });
  }, [token]);
  const send = async () => {
    setState("sending"); setError(null);
    try { await api.requestLink(email); setState("sent"); } catch (e: any) { setError(e.message); setState("idle"); }
  };
  return (
    <div className={`${plainShell} flex items-center justify-center px-4`}>
      <main className="w-full max-w-md rounded-2xl border border-[#EAEAEA] bg-white p-8 shadow-sm">
        <h1 className="font-semibold text-3xl text-[#007E77]">Wildflower Board</h1>
        <p className="mt-3 text-sm leading-relaxed text-[#6B6B6B]">Your school board's calendar, meetings, packets, minutes and resolutions, with Wildflower's board guidance built in.</p>
        {state === "using" ? <p className="mt-6 text-sm">Signing you in…</p> : null}
        <div className="mt-4"><Err msg={error} /></div>
        {state !== "using" ? (
          <>
            <section className="mt-6">
              <h2 className="text-sm font-semibold">Board members</h2>
              {state === "sent" ? (
                <Note tone="good">If that address is on a board, a sign-in link is on its way. It works once, for an hour.</Note>
              ) : (
                <form className="mt-2 flex gap-2" onSubmit={(e) => { e.preventDefault(); void send(); }}>
                  <input type="email" required className={input} placeholder="you@example.org" value={email} onChange={(e) => setEmail(e.target.value)} />
                  <button className={btn} disabled={state === "sending" || !email}>Email me a link</button>
                </form>
              )}
            </section>
            {cfg?.emailLogin ? (
              <section className="mt-6 border-t border-[#F0F0F0] pt-5">
                <h2 className="text-sm font-semibold">Teacher leaders and Wildflower staff</h2>
                <a href={`${cfg.emailLogin}?next=${encodeURIComponent(next)}`} className={`${btn2} mt-2 block w-full py-2.5 text-center`}>Sign in with MyWildflower</a>
              </section>
            ) : null}
          </>
        ) : null}
      </main>
    </div>
  );
}

// ---------- my boards ----------
/** The board of the person's own school: the one board where they are a teacher leader, or their only board. */
export function ownBoard<T extends { id: string; role: string | null; myKind?: string | null }>(boards: T[]): T | null {
  const tl = boards.filter((b) => b.myKind === "teacher_leader");
  if (tl.length === 1) return tl[0];
  if (tl.length > 1) return null;
  const mine = boards.filter((b) => b.role !== "staff");
  return mine.length === 1 ? mine[0] : null;
}

export function BoardsPage() {
  const [, go] = useLocation();
  const { data, error } = useLoad(() => api.list(), []);
  const [school, setSchool] = useState<FgSchool | null>(null);
  // With Field Guide connected, a board is always for a school picked from it (Matt, Dec 11 2026).
  const fg = useLoad(() => api.fgSchools(""), []);
  const fgOn = fg.data?.configured ?? null;
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const create = async () => {
    setBusy(true); setErr(null);
    try {
      // From a Field Guide school, the server fills in the details and people Field Guide holds.
      if (!school) return;
      const body = { ...(await api.fgSchool(school.id)).settings, fgSchoolId: school.id };
      const r = await api.create(Object.fromEntries(Object.entries(body).filter(([, v]) => v !== null)));
      go(`/board/${r.board.id}`);
    } catch (e: any) { setErr(e.message); setBusy(false); }
  };
  const mine = data?.boards.filter((b) => b.role !== "staff") ?? [];
  const shared = data?.boards.filter((b) => b.role === "staff") ?? [];
  // Board opens your own school's board; ?all=1 (the switcher's "All boards") shows this list.
  const showAll = new URLSearchParams(window.location.search).get("all") === "1";
  // The board of the school picked in the left menu, else your own school's.
  const menu = useMenu();
  const chosen = currentSchool(menu);
  const chosenId = chosen?.boardId ?? null;
  // A school picked in the menu that has no board here stays put: the page lists your boards and says so, instead of
  // opening another school's board unasked. Your own board opens by itself only when no school is picked.
  const noBoardYet = !!chosen && !chosenId && chosen.relation !== "board";
  const own = (chosenId ? data?.boards.find((b) => b.id === chosenId) : undefined) ?? (noBoardYet ? null : ownBoard(data?.boards ?? []));
  // From a Wisdom resolution card (?resolution=<key>): open the board's Resolutions tab with that sample picked.
  const resolution = new URLSearchParams(window.location.search).get("resolution");
  const suffix = resolution ? `?tab=resolutions&resolution=${encodeURIComponent(resolution)}` : "";
  useEffect(() => { if (!showAll && own) go(`/board/${own.id}${suffix}`, { replace: true }); }, [showAll, own?.id]); // eslint-disable-line react-hooks/exhaustive-deps
  // Until the list is in, show nothing but "Opening…": the list itself only appears when there is no board to open.
  if (!showAll && (own || (!data && !error))) return <div className={shell}><TopBar /><main className={`mx-auto max-w-3xl px-4 py-10 ${muted}`}>Opening your board…</main></div>;
  return (
    <div className={shell}>
      <TopBar />
      <main className={`space-y-6 ${pageBody}`}>
        <Err msg={error || err} />
        {noBoardYet && !showAll ? <Note>{chosen!.name} doesn&apos;t have a board here yet. {mine.length ? "The boards below are for other schools you serve." : ""} {fgOn ? "You can start its board below." : ""}</Note> : null}
        <Card title="Your boards" intro="Each school has one board. Teacher leaders and board members see the same calendar, meetings and minutes, here and in Claude.">
          {!data ? <p className={muted}>Loading…</p> : !mine.length ? <p className={muted}>You aren't on a board yet. If a teacher leader added you, use the link in their email.</p> : null}
          <ul className="divide-y divide-[#F0F0F0]">
            {mine.map((b) => (
              <li key={b.id}><Link href={`/board/${b.id}${suffix}`} className="flex items-center justify-between gap-3 py-3 hover:bg-[#F7F7F7]">
                <span className="font-semibold text-[#007E77]">{b.schoolName || b.name}</span>
                <span className="flex items-center gap-2">{b.shareWithWildflower ? <Badge tone="good">Shared with Wildflower</Badge> : null}<Badge tone="plain">{b.role === "manage" ? "Manager" : b.role === "edit" ? "Editor" : "Member"}</Badge></span>
              </Link></li>
            ))}
          </ul>
          {data?.canCreate ? (
            <div className="mt-5 space-y-3 border-t border-[#F0F0F0] pt-5">
              {fgOn ? (
                <>
                  <SchoolPicker value={school} onPick={setSchool} />
                  {school ? <SchoolPreview school={school} /> : <p className={muted}>Find your school by name. If it isn't in Field Guide, ask Wildflower to add it first.</p>}
                </>
              ) : fgOn === false ? (
                <p className={muted}>A board belongs to a school in Field Guide, and Field Guide isn't connected here, so a board can't be set up.</p>
              ) : null}
              {fgOn ? <button className={btn} disabled={busy || !school} onClick={create}>Set up the board</button> : null}
            </div>
          ) : null}
        </Card>
        {shared.length ? (
          <Card title="Shared with Wildflower" intro="Boards that chose to share with Foundation staff. You can read them, not change them.">
            <ul className="divide-y divide-[#F0F0F0]">{shared.map((b) => <li key={b.id}><Link href={`/board/${b.id}`} className="block py-3 font-semibold text-[#007E77] hover:bg-[#F7F7F7]">{b.schoolName || b.name}</Link></li>)}</ul>
          </Card>
        ) : null}
        <Card title="Use it with Claude">
          <p className={muted}>The MyWildflower connector is already in Wildflower's Claude: turn it on in a chat (the + menu, then Connectors) and sign in once. Claude can then draft agendas, turn notes or a Zoom transcript into minutes, and draft resolutions from the Library's samples. The board still approves and votes here.</p>
          <p className={`mt-2 ${muted}`}>Board members using their own Claude account can add it themselves: Settings, then Connectors, then Add custom connector, with this address: <code className="rounded bg-[#F7F7F7] px-1.5 py-0.5">{window.location.origin}/mcp</code>.</p>
        </Card>
      </main>
    </div>
  );
}

// ---------- the public page ----------
export function PublicBoardPage() {
  const [, params] = useRoute("/board/public/:slug");
  const { data, error } = useLoad<any>(() => api.publicPage(params?.slug ?? ""), [params?.slug]);
  const [open, setOpen] = useState<string | null>(null);
  return (
    <div className={`${plainShell} px-4 py-10`}>
      <main className="mx-auto max-w-3xl space-y-6">
        <Err msg={error} />
        {data ? (
          <>
            <header><h1 className="font-semibold text-3xl text-[#007E77]">{data.schoolName || data.name}</h1><p className={muted}>Board of directors</p></header>
            <Card title="Board members">
              <ul className="divide-y divide-[#F0F0F0]">
                {data.members.map((m: any, i: number) => (
                  <li key={i} className="flex flex-wrap items-baseline justify-between gap-2 py-2">
                    <span className="font-semibold">{m.name}{m.officer ? <span className="ml-2 font-normal text-[#6B6B6B]">{OFFICER_LABEL[m.officer]}</span> : null}{m.kind === "teacher_leader" ? <span className="ml-2 font-normal text-[#6B6B6B]">Teacher leader</span> : m.kind === "advisor" ? <span className="ml-2 font-normal text-[#6B6B6B]">Advisor</span> : null}</span>
                    {m.termEnd ? <span className="text-sm text-[#6B6B6B]">Term {m.termStart ? `${fmtDate(m.termStart, { month: "short", year: "numeric" })} to ` : "to "}{fmtDate(m.termEnd, { month: "short", year: "numeric" })}</span> : null}
                  </li>
                ))}
              </ul>
            </Card>
            {data.meetings ? (
              <Card title="Upcoming meetings">
                {!data.meetings.length ? <p className={muted}>No meetings scheduled yet.</p> : (
                  <ul className="space-y-1 text-sm">{data.meetings.map((m: any, i: number) => <li key={i}><strong>{fmtDate(m.meetsOn, { weekday: "long", month: "long", day: "numeric", year: "numeric" })}</strong>{m.startTime ? `, ${fmtTime(m.startTime)}` : ""}{m.location ? `, ${m.location}` : ""} · {m.title}</li>)}</ul>
                )}
              </Card>
            ) : null}
            {data.minutes ? (
              <Card title="Approved minutes">
                {!data.minutes.length ? <p className={muted}>None yet.</p> : (
                  <ul className="divide-y divide-[#F0F0F0]">
                    {data.minutes.map((m: any) => (
                      <li key={m.meetsOn + m.title} className="py-2">
                        <button className={link} onClick={() => setOpen(open === m.meetsOn ? null : m.meetsOn)}>{fmtDate(m.meetsOn)}: {m.title}</button>
                        {open === m.meetsOn ? <pre className="mt-2 whitespace-pre-wrap font-sans text-sm">{m.minutes}</pre> : null}
                      </li>
                    ))}
                  </ul>
                )}
              </Card>
            ) : null}
          </>
        ) : !error ? <p className={muted}>Loading…</p> : null}
      </main>
    </div>
  );
}

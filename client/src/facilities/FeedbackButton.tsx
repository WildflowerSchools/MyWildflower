// "App feedback": takes a screenshot of the page, lets the person write a bug, question or suggestion,
// and sends both to the shared feedback queue (POST /api/feedback). MyWildflower administrators work
// the queue at /admin/feedback. The screenshot is taken before the dialog opens, so it shows the page.
import { useRef, useState } from "react";
import { CAPTURE_EXCLUDE, captureVisiblePage, pageContext } from "./capturePage";

const CATEGORIES = [
  { value: "bug", label: "Bug", hint: "Something is broken or wrong" },
  { value: "question", label: "Question", hint: "How do I…?" },
  { value: "suggestion", label: "Suggestion", hint: "An idea to make it better" },
  { value: "other", label: "Other", hint: "Anything else" },
] as const;

type Category = typeof CATEGORIES[number]["value"];

export function FeedbackButton({ source = "facilities", className }: { source?: "facilities" | "mywildflower" | "board"; className?: string }) {
  const [open, setOpen] = useState(false);
  // The box can be dragged by its title, to see the page under it.
  const [offset, setOffset] = useState({ x: 0, y: 0 });
  const drag = useRef<{ x: number; y: number; ox: number; oy: number } | null>(null);
  const grab = (e: React.PointerEvent) => {
    if ((e.target as HTMLElement).closest("button, input, textarea, select, a, label")) return;
    drag.current = { x: e.clientX, y: e.clientY, ox: offset.x, oy: offset.y };
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
  };
  const move = (e: React.PointerEvent) => {
    if (!drag.current) return;
    setOffset({ x: drag.current.ox + e.clientX - drag.current.x, y: drag.current.oy + e.clientY - drag.current.y });
  };
  const drop = () => { drag.current = null; };
  const [capturing, setCapturing] = useState(false);
  const [shot, setShot] = useState<string | null>(null);
  const [include, setInclude] = useState(true);
  const [category, setCategory] = useState<Category>("bug");
  const [message, setMessage] = useState("");
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [sent, setSent] = useState(false);

  async function start() {
    setCapturing(true);
    const picture = await captureVisiblePage("#F7F7F7");
    setCapturing(false);
    setShot(picture); setInclude(!!picture); setCategory("bug"); setMessage(""); setError(null); setSent(false); setOffset({ x: 0, y: 0 }); setOpen(true);
  }

  async function send() {
    if (!message.trim()) { setError("Write a note first."); return; }
    setSending(true); setError(null);
    try {
      const res = await fetch("/api/feedback", {
        method: "POST", credentials: "same-origin", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          source, category, message,
          pageUrl: window.location.href, pagePath: window.location.pathname + window.location.search, pageTitle: document.title,
          screenshot: include ? shot : null, context: pageContext(),
        }),
      });
      if (!res.ok) throw new Error((await res.json().catch(() => null))?.message ?? "Could not send. Please try again.");
      setSent(true);
    } catch (e: any) {
      setError(e?.message ?? "Could not send. Please try again.");
    } finally {
      setSending(false);
    }
  }

  return (
    <>
      <button type="button" onClick={start} disabled={capturing} className={className ?? "text-[#007E77] hover:underline disabled:opacity-50"}>
        {capturing ? "Taking screenshot…" : "App feedback"}
      </button>
      {open ? (
        <div className={`${CAPTURE_EXCLUDE} fixed inset-0 z-50 flex items-center justify-center bg-black/20 p-4`} role="dialog" aria-modal="true" aria-labelledby="feedback-title"
          onKeyDown={(e) => { if (e.key === "Escape") setOpen(false); }}>
          <div className="max-h-[90vh] w-full max-w-lg cursor-move overflow-y-auto rounded-lg bg-white p-5 text-[#1A1A1A] shadow-xl" style={{ transform: `translate(${offset.x}px, ${offset.y}px)` }}
            title="Drag to move" onPointerDown={grab} onPointerMove={move} onPointerUp={drop} onPointerCancel={drop}>
            {sent ? (
              <div className="space-y-4">
                <h2 id="feedback-title" className="font-semibold text-xl text-[#007E77]">Thank you</h2>
                <p className="text-sm">Your note is in the review queue. The MyWildflower team reads every one.</p>
                <div className="flex justify-end"><button type="button" className="rounded-md bg-[#007E77] px-4 py-2 text-sm font-semibold text-[#FFFFFF] hover:bg-[#005651]" onClick={() => setOpen(false)}>Close</button></div>
              </div>
            ) : (
              <div className="space-y-4">
                <h2 id="feedback-title" className="font-semibold text-xl text-[#007E77]">App feedback</h2>
                <div className="flex flex-wrap gap-2">
                  {CATEGORIES.map((c) => (
                    <button key={c.value} type="button" title={c.hint} onClick={() => setCategory(c.value)}
                      className={`rounded-full border px-3 py-1 text-sm ${category === c.value ? "border-[#007E77] bg-[#007E77] text-white" : "border-[#EAEAEA] bg-white text-[#007E77] hover:bg-[#F7F7F7]"}`}>
                      {c.label}
                    </button>
                  ))}
                </div>
                <label className="block">
                  <span className="mb-1 block text-xs font-semibold uppercase tracking-wide text-[#6B6B6B]">{CATEGORIES.find((c) => c.value === category)!.hint}</span>
                  <textarea autoFocus value={message} onChange={(e) => setMessage(e.target.value)} rows={5} maxLength={10000}
                    placeholder="What happened, what did you expect, or what would help?"
                    className="w-full rounded-md border border-[#EAEAEA] px-2.5 py-1.5 text-sm focus:outline-none focus:ring-2 focus:ring-[#007E77]/40" />
                </label>
                {shot ? (
                  <div className="space-y-2">
                    <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={include} onChange={(e) => setInclude(e.target.checked)} /> Include this screenshot</label>
                    <img src={shot} alt="Screenshot of the page" className={`max-h-48 w-full rounded border border-[#EAEAEA] object-contain object-top ${include ? "" : "opacity-30"}`} />
                  </div>
                ) : <p className="text-xs text-[#6B6B6B]">A screenshot could not be taken; your note will be sent without one.</p>}
                <p className="text-xs text-[#6B6B6B]">Sent with the page address and your browser and screen size, so we can see what you saw.</p>
                {error ? <p className="text-sm text-red-700">{error}</p> : null}
                <div className="flex justify-end gap-2">
                  <button type="button" className="rounded-md border border-[#EAEAEA] bg-white px-4 py-2 text-sm font-semibold text-[#007E77] hover:bg-[#F7F7F7]" onClick={() => setOpen(false)}>Cancel</button>
                  <button type="button" disabled={sending} className="rounded-md bg-[#007E77] px-4 py-2 text-sm font-semibold text-[#FFFFFF] hover:bg-[#005651] disabled:opacity-50" onClick={send}>{sending ? "Sending…" : "Send"}</button>
                </div>
              </div>
            )}
          </div>
        </div>
      ) : null}
    </>
  );
}

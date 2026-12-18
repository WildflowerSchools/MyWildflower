import { useCallback, useEffect, useRef, useState } from "react";
import type { FacilitiesState } from "@shared/facilities/model";
import type { FacilityResponsibilities, StaffPerson } from "@shared/facilities/responsibilities";
import { Card } from "./ui";

interface Props { schoolKey: string; canEdit: boolean; state: FacilitiesState }
type Item = FacilityResponsibilities["items"][number];
const name = (p: StaffPerson | null) => p ? p.name + (p.unavailable ? " (check roster)" : "") : "Unassigned";
const linkStyle = "font-medium text-[#007E77] underline underline-offset-2";

// A different school must never see even a frame of the previous roster.
export function StaffResponsibilities(props: Props) {
  if (!props.schoolKey) return <Card title="Facility">Link this search to a school to see its Staff assignments.</Card>;
  return <SchoolResponsibilities key={props.schoolKey} {...props} />;
}

function SchoolResponsibilities({ schoolKey, canEdit, state }: Props) {
  const school = encodeURIComponent(schoolKey);
  const url = `/api/staff/schools/${school}/facility-responsibilities`;
  const [data, setData] = useState<FacilityResponsibilities | null>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [forbidden, setForbidden] = useState(false);
  const [conflict, setConflict] = useState<{ item: Item; next: string; roleId: string } | null>(null);
  const request = useRef(0);

  const load = useCallback(async () => {
    const seq = ++request.current;
    try {
      const res = await fetch(url, { cache: "no-store" });
      if (seq !== request.current) return;
      if (res.status === 403 || res.status === 401) {
        setData(null); setForbidden(true); return;
      }
      const result = await res.json();
      if (seq !== request.current) return;
      if (!res.ok) throw new Error(result.message);
      setData(result); setForbidden(false); setMessage("");
      return result as FacilityResponsibilities;
    } catch {
      if (seq === request.current) setMessage("We couldn’t refresh Staff. Please try again.");
    }
  }, [url]);

  useEffect(() => { void load(); return () => { request.current++; }; }, [load]);
  useEffect(() => {
    if (busy || conflict) return;
    const refresh = () => { void load(); };
    window.addEventListener("focus", refresh);
    return () => window.removeEventListener("focus", refresh);
  }, [load, busy, conflict]);

  async function save(item: Item, next: string) {
    if (busy || !canEdit || !data?.ready || !data.roleId || data.rosterUnavailable) return;
    request.current++;
    setBusy(true); setMessage("Saving in Staff…"); setConflict(null);
    try {
      const res = await fetch(url, {
        method: "PUT", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ roleId: data.roleId, duty: item.key, personKey: next || null, expectedRevision: item.revision }),
      });
      if (res.status === 403 || res.status === 401) {
        setData(null); setForbidden(true); return;
      }
      const result = await res.json();
      if (res.status === 409) {
        const latest = await load();
        const newer = latest?.items.find((x) => x.key === item.key);
        if (latest && newer && latest.ready && latest.roleId === data.roleId && newer.revision !== item.revision &&
            (!next || latest.staff.some((s) => s.key === next))) {
          setConflict({ item: newer, next, roleId: data.roleId });
        }
        setMessage(result.message); return;
      }
      if (!res.ok) { setMessage(result.message || "Staff didn’t save this assignment."); return; }
      setData(result); setMessage("Saved in Staff.");
    } catch {
      setMessage("We couldn’t confirm this change. Refresh Staff to check the saved assignment.");
    } finally { setBusy(false); }
  }

  if (forbidden) return <Card title="Facility">Your school’s team manages search responsibilities in Staff.</Card>;
  if (!data) return <Card title="Facility">{message
    ? <p role="alert">{message} <button type="button" className={linkStyle} onClick={load}>Retry</button></p>
    : <span role="status">Checking Staff…</span>}</Card>;

  const editable = canEdit && data.ready && !data.rosterUnavailable;
  const count = data.items.filter((i) => i.assignee).length;
  // Preserve old free-text notes as evidence only. A Staff choice (including explicitly unassigned)
  // takes precedence. Never infer a staff ID from a name or an old table position.
  const previous = state.prework1.roles.filter((r) => {
    const item = data.items.find((i) => i.label === r.role);
    return r.who.trim() && !item?.revision && !(r.role === "Facilities lead" && data.holder?.name === r.who.trim());
  });
  return (
    <Card>
      <div className="space-y-3 text-sm">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h3 className="text-lg font-semibold text-[#007E77]">Facility <span className="ml-1 text-[#1A1A1A]">{name(data.holder)}</span></h3>
          <a className={linkStyle} href={`/school/${school}/staff?tab=roles`}>Roles and responsibilities</a>
        </div>
        <p>The Facility holder keeps the search on track and asks for advice before choosing a space.</p>
        {!data.roleId ? <p>Add Facility in Staff to assign the search work.</p>
          : !data.ready ? <p>Open Facility in Staff and add the search responsibility.</p>
          : !data.holder ? <p>Choose the Facility holder in Staff when you’re ready.</p> : null}
        {data.rosterUnavailable && <p role="alert">The current staff list is unavailable. Check again before assigning work.</p>}
        <details className="border-t border-[#EAEAEA] pt-3">
          <summary className="cursor-pointer font-semibold text-[#007E77]">
            {count ? `${count} of 7 responsibilities assigned` : "Assign responsibilities if useful"}
          </summary>
          <p className="my-3 text-[#555]">{editable
            ? "One person can help with several things. Choices save in Staff and leave the Facility holder unchanged."
            : "These optional responsibilities are managed in Staff."} Keep outside advisers in People to call.</p>
          {previous.length > 0 && canEdit && <details className="mb-3 rounded-lg bg-[#FAF7EE] p-3">
            <summary className="cursor-pointer font-medium">Check names from the earlier search</summary>
            <p className="mt-2">These notes don’t assign staff. Choose the people below or review the holder in Staff.</p>
            {previous.map((r, i) => <p key={i}>{r.role} — {r.who}</p>)}
          </details>}
          {data.items.map((item) => (
            <div key={item.key} className="grid gap-2 border-t border-[#EAEAEA] py-3 sm:grid-cols-[minmax(0,1fr)_12rem] sm:items-start">
              <details className="leading-relaxed">
                <summary className="cursor-pointer font-medium sm:py-2">{item.label}</summary>
                <p>{item.purpose}</p>
                <p className="mt-2"><strong>Before opening</strong> · {item.before}</p>
                <p className="mt-2"><strong>Once open</strong> · {item.after}</p>
                <p className="mt-2"><strong>Ask for advice</strong> · {item.advice}</p>
              </details>
              {editable ? <select className="w-full rounded-lg border border-[#B8B8B8] bg-white p-2" aria-label={item.label}
                value={item.assignee?.key || ""} disabled={busy || !!conflict} onChange={(e) => save(item, e.target.value)}>
                <option value="">Unassigned</option>
                {item.assignee?.unavailable && <option disabled value={item.assignee.key}>{name(item.assignee)}</option>}
                {data.staff.map((p) => <option key={p.key} value={p.key}>{p.name}</option>)}
              </select> : <span className="text-[#555] sm:py-2">{name(item.assignee)}</span>}
              {editable && !item.revision && !item.assignee && previous.some((r) => r.role === item.label) &&
                <button type="button" disabled={busy || !!conflict} className={linkStyle + " text-left"} onClick={() => save(item, "")}>Keep unassigned</button>}
            </div>
          ))}
          {data.ready && !data.rosterUnavailable && !data.staff.length && <p>Add people to your staff list before assigning work.</p>}
          <p role="status">{message}</p>
          {editable && conflict && data.roleId === conflict.roleId && <div className="rounded-lg bg-[#FAF7EE] p-3" role="alert">
            <p>{conflict.item.label} is now {name(conflict.item.assignee)}. Replace with {name(data.staff.find((s) => s.key === conflict.next) ?? null)}?</p>
            <div className="mt-2 flex flex-wrap gap-4">
              <button type="button" className={linkStyle} onClick={() => { setConflict(null); setMessage(""); }}>Keep newer choice</button>
              <button type="button" className={linkStyle} onClick={() => save(conflict.item, conflict.next)}>Replace</button>
            </div>
          </div>}
        </details>
      </div>
    </Card>
  );
}

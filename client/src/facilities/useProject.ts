// One project in the browser. Edits apply instantly on screen (the same applyChanges and computeAll
// the server uses), then save in the background. If someone else saved first, the latest version is
// loaded and the edits not yet saved are reapplied on top.
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { computeAll } from "@shared/facilities/calc";
import { applyChanges, type Change } from "@shared/facilities/changes";
import type { FacilitiesState } from "@shared/facilities/model";
import { api, ApiError, type Project } from "./api";

export type SaveStatus = "saved" | "saving" | "unsaved" | "error";

export function useProject(id: string) {
  const [project, setProject] = useState<Project | null>(null);
  const [state, setStateRaw] = useState<FacilitiesState | null>(null);
  const stateRef = useRef<FacilitiesState | null>(null);
  const setState = (s: FacilitiesState) => { stateRef.current = s; setStateRaw(s); };
  const [loadError, setLoadError] = useState<string | null>(null);
  const [status, setStatus] = useState<SaveStatus>("saved");
  const [message, setMessage] = useState<string | null>(null);
  const pending = useRef<Map<string, unknown>>(new Map());
  const version = useRef(0);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const inFlight = useRef(false);

  const load = useCallback(async () => {
    try {
      const p = await api.get(id);
      version.current = p.version;
      setProject(p);
      let s = p.state;
      if (pending.current.size) { try { s = applyChanges(s, toChanges(pending.current)); } catch { pending.current.clear(); } }
      setState(s);
      setLoadError(null);
      return p;
    } catch (e: any) { setLoadError(e.message); return null; }
  }, [id]);

  useEffect(() => { void load(); }, [load]);

  const flush = useCallback(async (retry = true): Promise<void> => {
    if (inFlight.current || pending.current.size === 0) return;
    inFlight.current = true;
    const batch = new Map(pending.current);
    pending.current.clear();
    setStatus("saving");
    try {
      const p = await api.update(id, toChanges(batch), version.current);
      version.current = p.version;
      setProject((old) => old && { ...old, version: p.version, updatedAt: p.updatedAt });
      setStatus(pending.current.size ? "unsaved" : "saved");
    } catch (e: any) {
      // Put the batch back in front of anything typed since.
      pending.current = new Map([...batch, ...pending.current]);
      if (e instanceof ApiError && e.status === 409 && retry) {
        setMessage("Someone else just saved this project. Their changes are loaded and yours are kept on top.");
        inFlight.current = false;
        await load();
        return flush(false);
      }
      setStatus("error");
      setMessage(e.message);
    } finally { inFlight.current = false; }
    if (pending.current.size) schedule();
  }, [id, load]);

  const schedule = useCallback(() => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => { void flush(); }, 700);
  }, [flush]);

  // Save before the tab closes.
  useEffect(() => {
    const h = (e: BeforeUnloadEvent) => { if (pending.current.size) { void flush(); e.preventDefault(); } };
    window.addEventListener("beforeunload", h);
    return () => window.removeEventListener("beforeunload", h);
  }, [flush]);

  const canEdit = !!project && (project.role === "owner" || project.role === "editor") && !project.archived;

  const set = useCallback((changes: Change[] | Change) => {
    const list = Array.isArray(changes) ? changes : [changes];
    if (!canEdit) return;
    const s = stateRef.current;
    if (!s) return;
    try {
      const next = applyChanges(s, list);
      for (const c of list) { pending.current.delete(c.path); pending.current.set(c.path, c.value); }
      stateRef.current = next;
      setState(next);
      setStatus("unsaved");
      schedule();
    } catch (e: any) { setMessage(e.message); }
  }, [canEdit, schedule]);

  const removeRow = useCallback(async (list: string, index: number) => {
    await flush();
    try { await api.removeRow(id, list, index, version.current); await load(); } catch (e: any) { setMessage(e.message); }
  }, [flush, id, load]);

  const computed = useMemo(() => (state ? computeAll(state) : null), [state]);
  return { project, state, computed, canEdit, status, message, clearMessage: () => setMessage(null), set, removeRow, reload: load, loadError, setProject };
}

const toChanges = (m: Map<string, unknown>): Change[] => [...m].map(([path, value]) => ({ path, value }));

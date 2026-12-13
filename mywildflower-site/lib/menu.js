// The left menu, the same on every page: built by the host app (GET /api/menu, server/platform/menu) and
// drawn here by components/Nav.js and, for the board and facilities pages, by client/src/components/AppFrame.tsx.
import { useEffect, useState } from "react";
import { hostRequest } from "./appFeedback";

export const REMEMBERED_SCHOOL = "mwCurrentSchoolId";
const CACHE = "mwMenu";
let memory = null;

function cached() {
  if (memory) return memory;
  try {
    const raw = sessionStorage.getItem(CACHE);
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

/** The menu (cached for the browser tab so pages don't flicker), refreshed in the background. */
export function useMenu(enabled = true) {
  const [menu, setMenu] = useState(null);
  useEffect(() => {
    if (!enabled) return undefined;
    let live = true;
    const c = cached();
    if (c) setMenu(c);
    hostRequest("/api/menu")
      .then((m) => {
        memory = m;
        try {
          sessionStorage.setItem(CACHE, JSON.stringify(m));
        } catch {
          /* private mode */
        }
        if (live) setMenu(m);
      })
      .catch(() => {});
    return () => {
      live = false;
    };
  }, [enabled]);
  return menu;
}

/** The school the menu is about: the one in the address (or whose board is open), else the last one picked, else the first. */
export function currentSchoolOf(menu, path) {
  const schools = menu?.schools || [];
  if (!schools.length) return null;
  const fromPath = path.match(/^\/school\/([^/?#]+)/)?.[1];
  const boardId = path.match(/^\/board\/([0-9a-f-]{36})/)?.[1];
  let remembered = null;
  try {
    remembered = localStorage.getItem(REMEMBERED_SCHOOL);
  } catch {
    /* ignore */
  }
  return (
    (fromPath && schools.find((s) => s.key === decodeURIComponent(fromPath))) ||
    (boardId && schools.find((s) => s.boardId === boardId)) ||
    (remembered && schools.find((s) => s.key === remembered)) ||
    schools[0]
  );
}

export function rememberSchool(key) {
  try {
    localStorage.setItem(REMEMBERED_SCHOOL, key);
  } catch {
    /* ignore */
  }
}

export const isSelected = (item, path) =>
  (item.match || []).some((m) => (m.startsWith("=") ? path === m.slice(1) : path.startsWith(m)));

export const relationLabel = { teacher_leader: "", member: "", guide: "you guide", board: "board" };

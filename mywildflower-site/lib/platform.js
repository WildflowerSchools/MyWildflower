// The parts of the app that live outside this site's pages (facilities, board) answer on the same
// address with the shared sign-in. A MyWildflower sign-in normally opens it; if it is missing we open
// it once and try again. Anything that still fails just leaves the home page without that detail.
import { useEffect, useState } from "react";
import authApi from "@api/auth";

async function platformGet(path) {
  const go = () => fetch(path, { credentials: "same-origin", headers: { Accept: "application/json" } });
  let res = await go();
  if (res.status === 401) {
    try {
      await authApi.shareSession();
      res = await go();
    } catch {
      return null;
    }
  }
  return res.ok ? res.json().catch(() => null) : null;
}

const ACTIVE_DAYS = 120;

/** Facilities projects the person works on; a project counts as active if it changed in the last four months. */
export function useFacilitiesProjects() {
  const [state, setState] = useState({ loaded: false, projects: [], active: [] });
  useEffect(() => {
    let live = true;
    platformGet("/api/facilities/projects").then((list) => {
      if (!live) return;
      const projects = Array.isArray(list) ? list.filter((p) => !p.archived && p.role !== "staff") : [];
      const since = Date.now() - ACTIVE_DAYS * 86400_000;
      const active = projects.filter((p) => Date.parse(p.updatedAt) >= since);
      setState({ loaded: true, projects, active });
    });
    return () => {
      live = false;
    };
  }, []);
  return state;
}

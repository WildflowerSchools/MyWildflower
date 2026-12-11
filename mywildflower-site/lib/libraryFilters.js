// The reader's Library filters (stage, language, regions, document types), shared by every Library page.
// Stage starts at the stage of the reader's school (else the one they last chose); a choice is saved.
// Language and regions are kept on the reader's Library record, so they follow them between devices;
// document types are kept in this browser, as Wisdom did.
import { useEffect, useState } from "react";
import { libraryApi } from "@lib/library";

const TYPES_KEY = "library.docTypes";
let state = { loaded: false, stage: "", schoolStage: null, language: "all", regions: [], types: [], meta: null, user: null };
const listeners = new Set();
let loading = null;

const emit = () => listeners.forEach((fn) => fn(state));
const set = (patch) => {
  state = { ...state, ...patch };
  emit();
};

function load() {
  if (loading) return loading;
  let types = [];
  try {
    const v = JSON.parse(localStorage.getItem(TYPES_KEY) || "[]");
    if (Array.isArray(v)) types = v;
  } catch {
    /* private browsing */
  }
  loading = Promise.all([libraryApi.meta(), libraryApi.me()])
    .then(([meta, me]) => {
      const keys = new Set(meta.docTypes.map((t) => t.key));
      set({
        loaded: true,
        meta,
        user: me.user,
        stage: me.schoolStage || me.stage || "",
        schoolStage: me.schoolStage || null,
        language: me.user?.resourceLanguage || "all",
        regions: me.user?.resourceRegions || [],
        types: types.filter((t) => keys.has(t)),
      });
    })
    .catch(() => {
      loading = null;
      set({ loaded: true });
    });
  return loading;
}

export const setStage = (stage) => {
  set({ stage: stage || "" });
  libraryApi.setStage(stage || null).catch(() => {});
};
export const setLanguage = (language) => {
  set({ language });
  libraryApi.setLanguage(language).catch(() => {});
};
export const setRegions = (regions) => {
  set({ regions });
  libraryApi.setRegions(regions).catch(() => {});
};
export const setTypes = (types) => {
  set({ types });
  try {
    localStorage.setItem(TYPES_KEY, JSON.stringify(types));
  } catch {
    /* private browsing */
  }
};

/**
 * The filters, once loaded (filters.loaded), plus the fixed lists (filters.meta: stages, docTypes,
 * languages, regions) and the reader's Library user (filters.user, with role "staff" for admins).
 * `ready` is the page's useLibraryAccess().ready: nothing is fetched before the switch check passes.
 */
export function useLibraryFilters(ready = true) {
  const [s, setS] = useState(state);
  useEffect(() => {
    listeners.add(setS);
    setS(state);
    if (ready && !state.loaded) load();
    return () => listeners.delete(setS);
  }, [ready]);
  return s;
}

/** A key that changes whenever a filter does, for useEffect dependencies. */
export const filterKey = (f) => `${f.stage}|${f.language}|${f.regions.join(",")}|${f.types.join(",")}`;

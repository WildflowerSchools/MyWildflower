// Search jurisdictions can differ from school profile locations. Old standalone
// searches supplied a place on their own school worksheet. A linked project,
// including one with no school access, never falls back to that worksheet.
import type { FacilitiesState } from "./model";
import { readPlanning } from "./planning";
import { propertyId } from "./property";
import type { SharedSearch } from "./sharedSearch";

export function searchJurisdiction(s: FacilitiesState): string {
  const value = s.prework2.jurisdiction?.trim() || (readPlanning(s) === undefined ? s.prework1.cityState.trim() : "");
  const i = value.lastIndexOf(",");
  return i > 0 ? `${value.slice(0, i).trim()}, ${value.slice(i + 1).trim()}` : value;
}

export function jurisdictionParts(s: FacilitiesState) {
  const place = searchJurisdiction(s), i = place.lastIndexOf(",");
  return i > 0 ? { city: place.slice(0, i).trim(), state: place.slice(i + 1).trim() } : { city: place, state: "" };
}

// Only the read projection carries these helpers. An address correction, a
// different candidate in the same slot or a change of jurisdiction needs a
// fresh read. Neither the helper key nor its audit log should store a location.
type ZoningView = FacilitiesState & { zoningRefs?: Record<string, string>; zoningJurisdiction?: string };
export function withZoningRefs(state: FacilitiesState, search: SharedSearch, fingerprint: (value: unknown) => string): FacilitiesState {
  const zoningRefs: Record<string, string> = {};
  const jurisdiction = searchJurisdiction(state);
  for (const [site, id] of Object.entries(search.links)) {
    const candidate = search.candidates.find(c => c.id === id);
    if (candidate) zoningRefs[site] = fingerprint({ site, id, revision: candidate.revision, jurisdiction });
  }
  const view: ZoningView = { ...state, zoningRefs, zoningJurisdiction: jurisdiction };
  return view;
}

export function zoningSubject(s: FacilitiesState, index: number): string {
  const view = s as ZoningView;
  // During an unsaved local edit, hide the previous jurisdiction's advice.
  if (view.zoningJurisdiction !== searchJurisdiction(s)) return "";
  return view.zoningRefs?.[propertyId(s, index)] ?? "";
}

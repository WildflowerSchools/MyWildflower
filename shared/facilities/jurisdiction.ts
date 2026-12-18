// Search jurisdictions can differ from school profile locations. Old standalone
// searches supplied a place on their own school worksheet. A linked project,
// including one with no school access, never falls back to that worksheet.
import type { FacilitiesState } from "./model";
import { readPlanning } from "./planning";
import { propertyId } from "./property";

export function searchJurisdiction(s: FacilitiesState): string {
  const value = s.prework2.jurisdiction?.trim() || (readPlanning(s) === undefined ? s.prework1.cityState.trim() : "");
  const i = value.lastIndexOf(",");
  return i > 0 ? `${value.slice(0, i).trim()}, ${value.slice(i + 1).trim()}` : value;
}

export function jurisdictionParts(s: FacilitiesState) {
  const place = searchJurisdiction(s), i = place.lastIndexOf(",");
  return i > 0 ? { city: place.slice(0, i).trim(), state: place.slice(i + 1).trim() } : { city: place, state: "" };
}

// Old standalone lookups used the address only. For a named jurisdiction
// include the slot generation and place, so another town's advice cannot
// appear under a similar street or a property that replaced the old one.
export function zoningSubject(s: FacilitiesState, index: number): string {
  const address = s.spaces[index].address.trim();
  if (!s.prework2.jurisdiction?.trim() && readPlanning(s) === undefined) return address.slice(0, 300);
  return `${propertyId(s, index)} · ${searchJurisdiction(s)} · ${address}`.slice(0, 300);
}

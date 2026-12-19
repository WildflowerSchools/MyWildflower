// This is the private JSON written to facilities_projects.state. Read through
// normalizeState before computing, then supply the current school and listing
// facts from their owners. A missing field here is deliberate.
import { isDeepStrictEqual } from "node:util";
import { normalizeState } from "@shared/facilities/changes";
import { blankSpace, blankState, type FacilitiesState, type Space } from "@shared/facilities/model";
import { isPlanningField } from "@shared/facilities/planning";

const defaultContact = blankState().prework1.facilitiesContact;
const analysisFields = ({ address, link, ...analysis }: Space) => analysis;
const empty = analysisFields(blankSpace());

function privateFields(group: "school" | "prework1", data: object) {
  return Object.fromEntries(Object.entries(data).filter(([key, value]) =>
    !isPlanningField(group + "." + key) && key !== "roles" &&
    !(key === "facilitiesContact" && value === defaultContact)));
}

// Earlier listing imports quoted the page and named the host. Both could
// reveal a street address even on a retained field like the rent.
export function storedAiSource(source: string) {
  if (source.startsWith("the listing at ")) return "Listing page, read by AI";
  if (source.startsWith("the listing text you pasted")) return "Pasted listing, read by AI";
  return source;
}

// Remove a source and confirmation together when the field is omitted.
function keepMark(key: string) {
  const path = key.replaceAll("/", ".").replace(/^property\.space-\d+-\d+\./, "");
  if (isPlanningField(path) || /^prework1\.roles(?:\.|$)/.test(path)) return false;
  return !/^spaces\.\d+\.(address|link|name|street|city|state|postalCode|status)(?:\.|$)/.test(path);
}

export function storedAnalysis(state: FacilitiesState) {
  // Normalize into a fresh object to drop ephemeral projections, including
  // planning and zoningRefs, without mutating the response or calculator.
  const { prework1, school, properties, spaces, ai, ...rest } = normalizeState(state);
  return {
    ...rest,
    prework1: privateFields("prework1", prework1),
    school: privateFields("school", school),
    ...(properties && { properties: { generations: properties.generations, deals: properties.deals } }),
    // Keep indexes stable for the candidate IDs and their private comparisons.
    spaces: spaces.map(space => {
      const fields = analysisFields(space);
      return isDeepStrictEqual(fields, empty) ? {} : fields;
    }),
    ai: {
      filled: Object.fromEntries(Object.entries(ai.filled).filter(([key]) => keepMark(key)).map(([key, source]) => [key, storedAiSource(source)])),
      confirmed: Object.fromEntries(Object.entries(ai.confirmed).filter(([key]) => keepMark(key))),
    },
  };
}

// Field Guide owns the school search. The local property key only identifies
// the team's working comparison, which may include private notes and figures.
export const sharedStatuses = ["Considering", "In talks", "Letter of intent", "Dropped"] as const;
export type EditableStatus = typeof sharedStatuses[number];
export interface SharedListing { name: string; street?: string; city?: string; state?: string; postalCode?: string }
export interface SearchCandidate {
  id: string; name: string; street: string | null; city: string | null; state: string | null; postalCode: string | null;
  status: EditableStatus | "Selected"; revision: string; selectedLocationId: string | null;
}
export interface SharedSearch {
  window: { id: string; sequence: number; openedOn: string | null; geographies: string[]; pursuingLease: boolean; pursuingPurchase: boolean } | null;
  candidates: SearchCandidate[];
  linkedWindowId: string | null;
  links: Record<string, string>; // local property key -> Field Guide candidate UUID
  canEdit: boolean;
}
type CandidateRef = { candidateId: string; revision: string };
export type SearchChange = { expectedVersion: number; windowId: string | null } & (
  | { action: "open" }
  | ({ action: "add"; propertyId?: string; sqft?: number; monthlyRent?: number } & SharedListing)
  | ({ action: "link"; propertyId?: string } & CandidateRef)
  | ({ action: "edit"; status: EditableStatus } & CandidateRef & SharedListing)
  | ({ action: "select" } & CandidateRef)
);
export interface SearchPreview { token: string; title: string; description: string; confirmLabel: string }
export interface SearchResult { propertyId?: string; candidateId?: string; message: string }

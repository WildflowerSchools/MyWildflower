import type { FacilityDraft } from "./workingPlan";

export interface FacilityImpact {
  missing: string[];
  peakStartupFundingNeed: number;
  years: { net: number; cashChange: number; facility: number; cumulativeCash: number }[];
}
export interface FacilityPreview {
  schoolKey: string;
  projectVersion: number;
  planRevision: string;
  current: FacilityDraft | null;
  proposed: FacilityDraft | null;
  startupCosts: number;
  before: FacilityImpact;
  after: FacilityImpact;
  changed: boolean;
}

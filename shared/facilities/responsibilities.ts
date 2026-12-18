// Permanent Staff keys. Older Facilities projects have editable labels and names, never assignment IDs.
import { CONTENT } from "./content";

export const DUTIES = ["program", "money", "broker", "permits", "construction", "legal", "community"] as const;
export type Duty = typeof DUTIES[number];

export const responsibilities = DUTIES.map((key, i) => {
  const r = CONTENT.prework1.roles[i + 1];
  return {
    key, label: r.role, purpose: r.bigPicture,
    before: key === "money" ? "Check rent and monthly cash, price renovations and explore funding with Wildflower and Sunlight."
      : key === "legal" ? "Arrange a lawyer’s review of the letter of intent and lease. Bring the terms to the board for ratification."
      : r.year0,
    after: r.onceOpen, advice: r.adviceFrom || "Families and neighborhood partners",
  };
});

export interface StaffPerson { key: string; name: string; unavailable?: boolean }
export interface FacilityResponsibilities {
  roleId: string | null;
  holder: StaffPerson | null;
  ready: boolean;
  rosterUnavailable: boolean;
  staff: StaffPerson[];
  items: Array<(typeof responsibilities)[number] & { revision: number; assignee: StaffPerson | null }>;
}

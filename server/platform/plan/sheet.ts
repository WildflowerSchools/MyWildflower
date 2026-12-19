// Retain the authenticated endpoint for old clients and bookmarks. Existing
// links live on plan_exercises. No Drive client or sharing code runs here.
import { BudgetError, foundingSheetId, type Person } from "./service";

export async function updateFoundingSheet(who: Person, schoolKey: string): Promise<never> {
  await foundingSheetId(who.userId, schoolKey);
  throw new BudgetError(410, "View the five-year plan and assumptions in Planning. Existing Google Sheets are unchanged.");
}

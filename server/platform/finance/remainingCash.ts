import { cashPressure } from "../plan/cashPath";
import type { Outlook } from "../plan/annual";
import type { QboSnapshot } from "./quickbooks";

const cents = (v: number) => Math.round(v * 100);
const monthName = new Intl.DateTimeFormat("en-US",{month:"short",year:"numeric",timeZone:"UTC"});
type BookDates = Pick<QboSnapshot,"asOf"|"fiscal"|"boardMonths">;

// Never mix a partial month with its whole plan. Use a completed balance-sheet month
// and only the subsequent ratified receipts and payments. No implied catch-up income.
export function remainingCash(qb: BookDates, plan: Outlook | null) {
  const rows = plan?.months;
  if (!plan || plan.conflict || !Array.isArray(rows) || rows.length !== 12 || !Array.isArray(plan.years)) return null;
  const {start, end, startDate, planYear} = qb.fiscal;
  const startDay = new Date(Date.UTC(planYear,start%12,1));
  if (!Number.isInteger(start) || Math.floor(start/12)!==planYear || end!==start+11 ||
      startDay.toISOString().slice(0,10)!==startDate ||
      !plan.years.some(y=>y.fiscalYear===planYear && y.startsOn===startDate)) return null;
  const asOf = new Date(qb.asOf+"T00:00:00Z");
  if (!Number.isFinite(+asOf) || asOf.toISOString().slice(0,10)!==qb.asOf) return null;
  const offset=asOf.getUTCFullYear()*12+asOf.getUTCMonth()-start;
  if (offset<0 || offset>11) return null;
  const anchor=new Date(Date.UTC(asOf.getUTCFullYear(),asOf.getUTCMonth(),0)).toISOString().slice(0,10);
  const matches=qb.boardMonths?.filter(m=>m.endDate===anchor && m.month===anchor.slice(0,7));
  if (matches?.length!==1 || !Number.isFinite(matches[0].cashEnd)) return null;
  const settings = plan.assumptions?.vision as {cash?:{reserve?:unknown}} | undefined;
  const reserve=settings?.cash?.reserve;
  if (typeof reserve!=="number" || !Number.isFinite(reserve) || reserve<0) return null;
  const actual=matches[0].cashEnd!;
  let running=cents(actual);
  const months=[];
  for(let i=offset;i<12;i++){
    const row=rows[i];
    const label=monthName.format(new Date(Date.UTC(planYear,start%12+i,1)));
    if (!row || row.label!==label || ![row.receipts,row.payments,row.opening,row.closing].every(Number.isFinite)
        || cents(row.opening)+cents(row.receipts)-cents(row.payments)!==cents(row.closing)
        || (i>offset && cents(row.opening)!==cents(rows[i-1].closing))) return null;
    // A proposed loan might already have arrived. Do not infer its status from a bank total.
    if (plan.tentativeLoan && [row.draw,row.loanFee,row.principal,row.interest].some(n=>n!==0)) return null;
    running+=cents(row.receipts)-cents(row.payments);
    months.push({label,receipts:row.receipts,payments:row.payments,closing:running/100});
  }
  const pressure=cashPressure(months,reserve)!;
  return {rule:"remaining-cash-v1",anchor,actual,reserve,months,pressure,ending:running/100};
}

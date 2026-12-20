// A sensitivity test only. Keep earned revenue, outstanding claims, and cash separate.
// The caller supplies the same conservative balance path used by the other trials.
type Month = { label: string; closing: number; familyEarned: number; publicEarned: number; publicReceived: number };
const cents = (n: number) => Math.round(n * 100);
const money = (n: number) => n / 100;

export function enrollmentRisk(rows: Month[], students: number, lag: number, reserve: number, prepaid: number) {
  if (!Number.isInteger(students) || students < 1 || !rows.length || prepaid > 0) return null;
  // Only model the first school year. An annual average cannot identify a particular contract.
  const teaching = rows.slice(0,12).map((m,i) => ({...m,i})).filter(m => m.familyEarned > 0 || m.publicEarned > 0);
  if (!teaching.length || teaching.some(m => m.familyEarned < 0 || m.publicEarned < 0)) return null;
  const test = (count: number, delay: number) => {
    const missed = teaching.slice(0,count);
    const changes = rows.map(() => 0);
    let families = 0, claims = 0;
    for (const m of missed) {
      const family = Math.round(cents(m.familyEarned) / students);
      const claim = Math.round(cents(m.publicEarned) / students);
      families += family;
      claims += claim;
      changes[m.i] += family;
      if (m.i + lag + delay < rows.length) changes[m.i + lag + delay] += claim;
    }
    let lost = 0, below = 0;
    const path = rows.map((m,i) => {
      lost += changes[i];
      // A one-month slip leaves only the latest baseline receipt outstanding.
      // Missed claims are subtracted on their shifted receipt dates, exactly once.
      const waiting = delay ? cents(m.publicReceived) : 0;
      const closing = cents(m.closing) - lost - waiting;
      if (closing < cents(reserve)) below++;
      return { label:m.label, closing:money(closing), planned:m.closing, missed:money(lost), waiting:money(waiting) };
    });
    const low = path.reduce((a,b) => a.closing <= b.closing ? a : b);
    return { months:missed.map(m=>m.label), familyLoss:money(families), claimLoss:money(claims), low, below,
      firstNegative:path.find(m=>m.closing<0)?.label ?? null,
      endChange:money(cents(path.at(-1)!.closing)-cents(rows.at(-1)!.closing)),
      gap:money(Math.max(0,cents(reserve)-cents(low.closing))) };
  };
  const delay = rows.some(m => m.publicReceived > 0) ? 1 : 0;
  const length = Math.min(3, teaching.length);
  const short = test(1,0), longer = test(length,0), combined = delay ? test(length,1) : null;
  const severe = combined ?? longer;
  const prompt = severe.firstNegative
    ? "Check the first payment at risk. Confirm the start date and payer schedule before committing to another fixed cost."
    : severe.gap ? "Ask which families have confirmed start dates. Compare a short gap with the cost of carrying an open place."
    : "The reserve holds in these examples. Check the actual tuition agreement before relying on the average.";
  return { rule:"late-start-v1", students, short, longer, combined, prompt };
}

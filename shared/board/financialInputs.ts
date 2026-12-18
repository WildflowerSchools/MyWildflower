import { z } from "zod";

const period = z.string().regex(/^20\d\d-(0[1-9]|1[0-2])$/, "Choose a reporting month.");
const date = z.string().date("Choose a valid calendar date.");
const amount = z.number().finite().min(-1e10).max(1e10);
const count = z.number().int().min(0).max(10000);
const words = z.string().trim().max(650);
export const monthFields = z.object({
  students: count.optional(), young: count.optional(), primary: count.optional(), older: count.optional(),
  studentEarnings: amount.optional(), income: amount.optional(), expenses: amount.optional(), cashEnd: amount.optional(),
}).strict();
export const previewInput = z.object({
  period,
  forecastId: z.string().uuid().optional(),
  booksThrough: date.optional(),
  categoriesChecked: z.boolean().optional(),
  months: z.record(period, monthFields).optional(),
  restricted: amount.nonnegative().optional(), receivables: amount.optional(),
  accountsPayable: amount.optional(), creditCards: amount.optional(), loans: amount.optional(),
  nextPayment: amount.nonnegative().optional(), nextDue: date.optional(),
  lowAmount: amount.optional(), lowDate: date.optional(),
  fte: z.number().min(0).max(10000).optional(), supportPct: z.number().min(0).max(100).optional(),
  fundraising: amount.optional(), facilities: amount.optional(),
  narrative: z.object({
    context: words, actions: words, request: words,
    purpose: z.enum(["update", "advice", "support", "ratification"]),
  }).strict().optional(),
}).strict();
export type FinancialInputs = z.infer<typeof previewInput>;
export type MonthFields = z.infer<typeof monthFields>;
export const prepareInput = previewInput.extend({
  expectedRevision: z.number().int().min(0), previewKey: z.string().length(32), confirmed: z.literal(true),
});
export const reviewInput = z.object({
  id: z.string().uuid(), decision: z.enum(["review", "return"]), confirmed: z.literal(true),
  checks: z.object({ bank: z.boolean(), register: z.boolean(), payroll: z.boolean() }).strict(),
  note: z.string().trim().max(1000).optional(),
}).strict();
export const attachInput = z.object({ id: z.string().uuid(), meetingId: z.string().uuid(), confirmed: z.literal(true) }).strict();

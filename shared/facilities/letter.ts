// "Create my LOI": the sample letter of intent filled in from the toolkit.
// Whatever the toolkit doesn't know stays in [square brackets]; the screen and the Google Doc highlight those.
// Pure: the same text comes out on the server, in the browser and in tests.

import type { Computed } from "./calc";
import type { FacilitiesState } from "./model";

const LEASE_TYPE: Record<string, string> = { "NNN": "Triple net (NNN)", "Modified gross": "Modified gross", "Gross": "Gross" };
const blank = (what: string) => `[${what}]`;

/** The LOI stages, in order. */
export const LOI_STATUSES = ["Draft", "Sent to Wildflower", "Sent to landlord", "Landlord countered", "Agreed", "Signed"] as const;
export type LoiStatus = (typeof LOI_STATUSES)[number];

/** Every [blank] still in a letter. */
export const blanksIn = (text: string): string[] => text.match(/\[[^\]\n]{1,120}\]/g) ?? [];

export function buildLoiLetter(s: FacilitiesState, c: Computed, opts: { today?: string } = {}): string {
  const L = c.loi;
  const sp = s.spaces[c.lease.selectedIndex];
  const term = (k: string) => (s.loi.overrides[k]?.trim() || L.terms[k] || "").trim();
  const or = (v: string, what: string) => (v ? v : blank(what));
  const school = s.prework1.schoolName.trim();
  const address = sp?.address?.trim() ?? "";
  const sqft = term("Rentable sq ft");
  const y1 = term("Year 1 rent (ramp)"), y2 = term("Year 2 rent (ramp)");
  const ramp = [/per sq ft/.test(y1) ? `${y1} in year 1` : "", /per sq ft/.test(y2) ? `${y2} in year 2` : ""].filter(Boolean);
  const free = term("Free rent (months)");
  const tiTotal = term("Landlord money for renovations ($)"), tiSqft = term("Same, per sq ft ($)");
  const work = term("Landlord's work");
  const workKnown = work && !/^Ask the building department/.test(work);
  const excl = /(\d+)\s*days\s*and\s*(\d+)\s*days/.exec(term("Exclusivity and LOI expiration"));
  const date = new Date(`${opts.today ?? new Date().toISOString().slice(0, 10)}T12:00:00Z`).toLocaleDateString("en-US", { month: "long", day: "numeric", year: "numeric", timeZone: "UTC" });
  const guarantee = term("Personal guarantee");
  const lines = [
    "Letter of Intent to Lease",
    "",
    date,
    "",
    blank("Landlord contact name"),
    blank("Landlord company name"),
    blank("Landlord address"),
    "",
    `Re: Letter of Intent to Lease: ${or(address, "Property address")}`,
    "",
    `Dear ${blank("Landlord contact name")}:`,
    "",
    `This letter sets forth the preliminary terms under which ${blank("School legal entity name")} ("Tenant") proposes to lease the premises located at ${or(address, "Property address")} ("Premises") from ${blank("Landlord legal name")} ("Landlord"). This Letter of Intent is intended as a basis for negotiating a definitive lease agreement and, except as expressly stated in Section 9 below, is non-binding on the parties.`,
    "",
    "1. Parties, Premises & Permitted Use",
    "",
    `Landlord: ${blank("Landlord legal name")}, a ${blank("state")} ${blank("entity type")} ("Landlord")`,
    `Tenant: ${blank("School legal entity name")}, a ${blank("state")} nonprofit corporation operating as ${or(school, "School name")} ("Tenant")`,
    `Premises: Approximately ${or(sqft, "square footage")} rentable square feet located at ${or(address, "address")}, including ${blank("outdoor space / playground / parking, if applicable")} ("Premises")`,
    `Parking and Drop-off: ${blank("X")} parking spaces and a designated drop-off and pick-up area for families`,
    `Outdoor Space: Exclusive use of ${blank("describe outdoor play area")} during school hours`,
    `Access: Tenant shall have access to the Premises ${blank("7:00 am to 7:00 pm weekdays and as needed for evening and weekend events / 24 hours a day, 7 days a week")}`,
    "Signage: Tenant may install signage on the building and at the entrance, subject to code",
    "Permitted Use: Operation of a licensed early childhood / elementary school, including classroom instruction, food service, and related administrative use",
    "",
    "2. Term, Commencement & Renewal Options",
    "",
    `Initial Term: ${or(term("Lease length (years)"), "X")} years, commencing on the later of (a) ${blank("target move-in date")}, (b) the date Landlord delivers the Premises in the condition described in Section 4 below, or (c) the date the school receives its operating license ("Commencement Date")`,
    `Rent Commencement: Rent and operating expenses begin on the date the school opens to students${s.prework1.openingDate ? ` (planned for ${s.prework1.openingDate})` : ""}, and in no event before Tenant receives its operating license ("Rent Commencement Date").`,
    `Early Access: ${or(term("Early access"), "60 days before opening, no rent")}`,
    `Renewal Options: ${or(term("Renewal options"), "Two 5-year options at a fixed or capped increase")}, exercisable by written notice no later than ${blank("180")} days before expiration of the then-current term`,
    "",
    "3. Rent, Operating Expenses & Abatement",
    "",
    `Base Rent: ${or(term("Base rent ($ per sq ft per year)"), "$X")} per rentable square foot per year, payable monthly, escalating ${or(term("Yearly increase"), "3%")} annually.${ramp.length ? ` Rent ramp: ${ramp.join(" and ")}, then full Base Rent${ramp.length === 2 ? " from year 3" : ""}.` : ""}`,
    `Lease Type: ${LEASE_TYPE[sp?.leaseType ?? ""] ?? blank("Triple net (NNN) / modified gross / gross")}`,
    `Operating Expenses: Landlord estimates Tenant's share of property taxes, insurance and common area maintenance (CAM) at ${blank("$X")} per rentable square foot for ${blank("year")} and will provide actual operating expenses for the prior two years. Increases in controllable CAM shall not exceed 5% per year. Operating expenses shall exclude capital improvements, Landlord's financing costs and costs to correct code violations or building defects.`,
    `Utilities: The Premises shall be separately metered. Tenant shall pay ${blank("electric, gas and water")} directly to the utility provider.`,
    free && free !== "0" ? `Rent Abatement: Tenant shall receive ${free} months of free rent following the Rent Commencement Date to allow for enrollment ramp-up` : `Rent Abatement: Tenant shall receive ${blank("X")} months of free rent following the Rent Commencement Date to allow for enrollment ramp-up`,
    "",
    "4. Delivery Condition, Landlord's Work & Tenant Improvements",
    "",
    "Delivery Condition: Landlord shall deliver the Premises in vanilla box / warm shell condition, with base building systems (roof, structure, HVAC, electrical, plumbing, fire/life safety) in good working order and compliant with code",
    `Landlord's Work: Landlord shall complete, at Landlord's sole cost, ${blank("specific base building work, e.g., roof repair, HVAC replacement")} and any upgrades required by code for school use, including ${workKnown ? work : blank("sprinklers, fire alarm, accessible entrance and bathroom, additional exits")}`,
    `Tenant Improvement Allowance: Landlord shall provide a tenant improvement allowance of ${tiSqft ? `${tiSqft} per square foot${tiTotal ? ` (about ${tiTotal} in total)` : ""}` : `${blank("$X")} per square foot`} toward Tenant's build-out.`,
    "",
    "5. Permits, Licensing & Zoning Contingency",
    "",
    `This LOI and the lease to follow are contingent upon Tenant's confirmation, within ${blank("60")} days, that the Premises is properly zoned for school use, confirmed in writing by the city, and that Tenant can obtain all permits, licenses, and certificates of occupancy necessary to operate. If Tenant cannot obtain such approvals despite diligent efforts, Tenant may terminate this LOI (or the lease) without penalty and recover any deposits paid. This LOI and the lease are also subject to approval by Tenant's board of directors ${blank("and Tenant obtaining financing for its improvements")}.`,
    "",
    "6. Security Deposit & Guaranty",
    "",
    `Security Deposit: ${or(term("Security deposit ($)"), "One to two months of Base Rent")}, held by Landlord as security for Tenant's performance`,
    !guarantee || /^none$/i.test(guarantee)
      ? `Guaranty: None. Tenant's obligations shall be the sole obligation of ${blank("School legal entity name")}. No personal guaranty from any individual, and no corporate guaranty from The Wildflower Foundation, Sunlight Loan Fund, or any Wildflower affiliate, shall be required.`
      : `Guaranty: ${guarantee}`,
    "",
    "7. Maintenance & Repairs",
    "",
    "Landlord shall maintain and repair the roof, structural elements, and base building systems. Tenant shall maintain the interior of the Premises and any Tenant-installed systems.",
    "",
    "8. Other Provisions",
    "",
    "Entire Agreement: Upon execution, the lease shall constitute the entire agreement between the parties regarding the Premises, superseding all prior discussions, this LOI, and any other written or oral agreements.",
    `Exclusivity: For a period of ${excl?.[1] ?? blank("30")} days from the date both parties sign this LOI, Landlord shall negotiate exclusively with Tenant and shall not solicit, negotiate with, or accept offers from other prospective tenants for the Premises.`,
    `Expiration: This LOI shall expire and be of no further force or effect if a mutually acceptable lease is not executed within ${excl?.[2] ?? blank("60")} days of the date both parties sign below, unless extended in writing by both parties.`,
    "Assignment: Tenant may assign this lease or sublet the Premises, in whole or in part, to an affiliated Wildflower entity or successor school operator without Landlord's consent, and to any other party with Landlord's consent, not to be unreasonably withheld.",
    `Brokers: ${blank("Broker name and company")} represents Tenant. Landlord shall pay all brokerage commissions under a separate agreement.`,
    "",
    "9. Non-Binding Effect",
    "",
    "Except for the Exclusivity provision in Section 8 above, this Letter of Intent is non-binding and does not obligate either party to execute a lease. It is intended solely as a basis for negotiating a definitive, mutually acceptable lease agreement.",
    "",
    "If the foregoing accurately reflects our mutual understanding, please countersign below and return a copy to the undersigned.",
    "",
    "Sincerely,",
    "",
    "_______________________",
    blank("Name"),
    blank("Title"),
    blank("School legal entity name"),
    "",
    "AGREED AND ACCEPTED:",
    "",
    "_______________________",
    blank("Landlord contact name"),
    blank("Landlord legal name"),
    "Date: _______________",
  ];
  return lines.join("\n");
}

const esc = (t: string) => t.replace(/[&<>]/g, (ch) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;" })[ch]!);
/** The letter as simple HTML (for a Google Doc): headings, bold labels, and the blanks highlighted yellow. */
export function letterHtml(text: string): string {
  const mark = (t: string) => esc(t).replace(/\[[^\]\n]{1,120}\]/g, (m) => `<span style="background-color:#fff200">${m}</span>`);
  const body = text.split("\n").map((line, i) => {
    if (i === 0) return `<h1>${esc(line)}</h1>`;
    if (/^\d+\. /.test(line)) return `<h2>${esc(line)}</h2>`;
    if (!line.trim()) return "";
    const m = /^([A-Z][A-Za-z' &/-]{2,40}):\s(.*)$/.exec(line);
    return m ? `<p><b>${esc(m[1])}:</b> ${mark(m[2])}</p>` : `<p>${mark(line)}</p>`;
  }).join("\n");
  return `<html><head><meta charset="utf-8"></head><body style="font-family:Arial;font-size:11pt">${body}</body></html>`;
}

// Calendar invitations for board meetings. Once a meeting is confirmed, every current member is emailed
// an invitation (an .ics file their calendar adds) with the meeting's video link; changes send an update
// and a cancellation sends a cancel, all under the same event id so calendars replace the old entry.

import { escapeHtml, senderAddress, sendMail } from "../mail";

export interface InviteMeeting {
  id: string; boardId: string; title: string; meetsOn: string; startTime: string; durationMinutes: number;
  location: string; videoLink: string | null; sequence: number; boardName: string; timeZone: string;
}
export interface Invitee { email: string; name: string | null }

const esc = (s: string) => s.replace(/\\/g, "\\\\").replace(/;/g, "\;").replace(/,/g, "\\,").replace(/\r?\n/g, "\\n");
/** Lines longer than 75 bytes are folded, as the calendar format requires. */
function fold(line: string): string {
  const out: string[] = [];
  let cur = "";
  for (const ch of line) {
    if (Buffer.byteLength(cur + ch) > (out.length ? 74 : 75)) { out.push(cur); cur = ""; }
    cur += ch;
  }
  out.push(cur);
  return out.join("\r\n ");
}
const stamp = (d: Date) => d.toISOString().replace(/[-:]/g, "").replace(/\.\d{3}/, "");
/** Local date and time plus minutes, as a calendar's floating local time (YYYYMMDDTHHMMSS). */
export function localPlus(date: string, time: string, minutes: number): string {
  const [y, mo, d] = date.split("-").map(Number);
  const [h, mi] = time.split(":").map(Number);
  const t = new Date(Date.UTC(y, mo - 1, d, h, mi + minutes));
  return stamp(t).slice(0, 15);
}

export function buildIcs(m: InviteMeeting, people: Invitee[], method: "REQUEST" | "CANCEL", base: string): string {
  const organizer = senderAddress();
  const where = m.videoLink && m.location ? `${m.location} / ${m.videoLink}` : m.videoLink || m.location;
  const page = `${base}/board/${m.boardId}/meetings/${m.id}`;
  const lines = [
    "BEGIN:VCALENDAR", "PRODID:-//Wildflower Schools//Board//EN", "VERSION:2.0", "CALSCALE:GREGORIAN", `METHOD:${method}`,
    "BEGIN:VEVENT",
    `UID:board-meeting-${m.id}@wildflowerschools.org`,
    `SEQUENCE:${m.sequence}`,
    `DTSTAMP:${stamp(new Date())}`,
    `DTSTART;TZID=${m.timeZone}:${localPlus(m.meetsOn, m.startTime, 0)}`,
    `DTEND;TZID=${m.timeZone}:${localPlus(m.meetsOn, m.startTime, m.durationMinutes)}`,
    `SUMMARY:${esc(`${m.boardName}: ${m.title}`)}`,
    where ? `LOCATION:${esc(where)}` : "",
    `DESCRIPTION:${esc([m.videoLink ? `Join: ${m.videoLink}` : "", `Agenda, packet and RSVP: ${page}`].filter(Boolean).join("\n"))}`,
    `URL:${page}`,
    `ORGANIZER;CN=${esc(m.boardName)}:mailto:${organizer}`,
    ...people.map((p) => `ATTENDEE;CN=${esc(p.name || p.email)};ROLE=REQ-PARTICIPANT;PARTSTAT=NEEDS-ACTION;RSVP=FALSE:mailto:${p.email}`),
    `STATUS:${method === "CANCEL" ? "CANCELLED" : "CONFIRMED"}`,
    "END:VEVENT", "END:VCALENDAR",
  ].filter(Boolean);
  return lines.map(fold).join("\r\n") + "\r\n";
}

const when = (m: InviteMeeting) => {
  const d = new Date(`${m.meetsOn}T12:00:00Z`).toLocaleDateString("en-US", { weekday: "long", month: "long", day: "numeric", year: "numeric", timeZone: "UTC" });
  const [h, mi] = m.startTime.split(":").map(Number);
  const t = new Date(Date.UTC(2000, 0, 1, h, mi)).toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit", timeZone: "UTC" });
  return `${d} at ${t} (${m.timeZone.replace(/_/g, " ")})`;
};

/** Email each person their invitation (or cancellation). Returns how many were sent. */
/** Sends to each person in turn; one address that fails does not stop the rest. Answers who got it and who did not. */
export async function mailInvites(m: InviteMeeting, all: Invitee[], to: Invitee[], method: "REQUEST" | "CANCEL", base: string): Promise<{ sent: number; notSent: string[] }> {
  if (!to.length) return { sent: 0, notSent: [] };
  const ics = Buffer.from(buildIcs(m, all, method, base)).toString("base64");
  const page = `${base}/board/${m.boardId}/meetings/${m.id}`;
  const cancel = method === "CANCEL";
  const update = !cancel && m.sequence > 1;
  const subject = `${cancel ? "Cancelled" : update ? "Updated" : "Invitation"}: ${m.boardName} ${m.title}, ${m.meetsOn}`;
  const lines = cancel
    ? [`The ${m.title} on ${when(m)} is cancelled.`]
    : [`${update ? "Updated: " : ""}${m.title}, ${when(m)}.`, m.location ? `Where: ${m.location}` : "", m.videoLink ? `Join: ${m.videoLink}` : "",
       `Please say whether you'll be there, and find the agenda and packet, at ${page}`];
  let sent = 0;
  const notSent: string[] = [];
  for (const p of to) {
    try {
    await sendMail({
      to: p.email, subject,
      text: [...lines.filter(Boolean), "", "The attached invitation adds this to your calendar."].join("\n"),
      html: lines.filter(Boolean).map((l) => `<p>${escapeHtml(l).replace(escapeHtml(page), `<a href="${escapeHtml(page)}">${escapeHtml(page)}</a>`)}</p>`).join("") + `<p style="color:#566c66;font-size:13px">The attached invitation adds this to your calendar.</p>`,
      attachments: [{ content: ics, filename: cancel ? "cancel.ics" : "invite.ics", type: `text/calendar; method=${method}`, disposition: "attachment" }],
    });
    sent++;
    } catch (e: any) {
      console.error(`board invitation to ${p.email} failed:`, e?.message ?? e);
      notSent.push(p.email);
    }
  }
  return { sent, notSent };
}

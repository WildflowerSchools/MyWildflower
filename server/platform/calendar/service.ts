// Your Wildflower calendar: one private .ics address per person that a calendar app subscribes to. It
// lists the open school checklist's due dates for the person's schools and their boards' meetings
// (sql/011_calendar.sql decides what is on it). Calendar apps re-read the address every few hours.

import { randomBytes } from "node:crypto";
import { asSystem, asUser } from "../db";
import { localPlus } from "../board/invites";

const siteBase = () => process.env.APP_BASE_URL?.replace(/\/+$/, "") || ((process.env.REPLIT_DOMAINS ?? process.env.REPLIT_DEV_DOMAIN ?? "").split(",")[0].trim() ? `https://${(process.env.REPLIT_DOMAINS ?? process.env.REPLIT_DEV_DOMAIN ?? "").split(",")[0].trim()}` : "http://localhost:5000");
const newToken = () => randomBytes(24).toString("base64url");

function links(token: string) {
  const https = `${siteBase()}/api/calendar/feed/${token}.ics`;
  const webcal = https.replace(/^https?:/, "webcal:");
  return {
    url: https,
    webcal,
    google: `https://calendar.google.com/calendar/render?cid=${encodeURIComponent(webcal)}`,
  };
}

/** The person's feed address, made the first time they ask for it. */
export async function myFeed(userId: string) {
  return asUser(userId, async (q) => {
    let [row] = await q<{ token: string }>("SELECT token FROM calendar_feeds WHERE user_id = wf_me()");
    if (!row) [row] = await q<{ token: string }>("INSERT INTO calendar_feeds (user_id, token) VALUES (wf_me(), $1) RETURNING token", [newToken()]);
    const [n] = await q<{ n: number }>("SELECT count(*)::int AS n FROM wf_my_calendar() WHERE starts_on >= current_date");
    return { ...links(row.token), upcoming: n?.n ?? 0 };
  });
}

/** A new address; the old one stops working (for when it was shared by mistake). */
export async function resetFeed(userId: string) {
  await asUser(userId, (q) => q("DELETE FROM calendar_feeds WHERE user_id = wf_me()"));
  return myFeed(userId);
}

export interface CalendarEvent {
  uid: string; kind: "board_meeting" | "checklist"; title: string; starts_on: string | Date; start_time: string | null;
  duration_minutes: number | null; time_zone: string | null; location: string | null; link_path: string;
  school_name: string | null; done: boolean;
}

/** The events behind a feed address, read as its owner, or null when the address is unknown. */
export async function eventsForToken(token: string): Promise<CalendarEvent[] | null> {
  if (!/^[A-Za-z0-9_-]{32,64}$/.test(token)) return null;
  const owner = await asSystem(async (q) => {
    const [r] = await q<{ user_id: string }>("UPDATE calendar_feeds SET last_read_at = now() WHERE token = $1 RETURNING user_id", [token]);
    return r?.user_id ?? null;
  });
  if (!owner) return null;
  return asUser(owner, (q) => q<CalendarEvent>("SELECT * FROM wf_my_calendar() ORDER BY starts_on, start_time NULLS FIRST"));
}

const esc = (s: string) => s.replace(/\\/g, "\\\\").replace(/;/g, "\;").replace(/,/g, "\\,").replace(/\r?\n/g, "\\n");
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
const ymd = (d: string | Date) => (typeof d === "string" ? d.slice(0, 10) : d.toISOString().slice(0, 10));
const compact = (d: string) => d.replace(/-/g, "");
function nextDay(d: string): string {
  const [y, m, day] = d.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, day + 1)).toISOString().slice(0, 10);
}

/** The feed itself (RFC 5545). Checklist items are all-day events on their due date; meetings keep their time. */
export function buildFeed(events: CalendarEvent[], now = new Date()): string {
  const base = siteBase();
  const stamp = now.toISOString().replace(/[-:]/g, "").replace(/\.\d{3}/, "");
  const lines = [
    "BEGIN:VCALENDAR", "PRODID:-//Wildflower Schools//MyWildflower//EN", "VERSION:2.0", "CALSCALE:GREGORIAN", "METHOD:PUBLISH",
    "X-WR-CALNAME:Wildflower", "X-WR-CALDESC:Your school's checklist due dates and board meetings from MyWildflower",
    "REFRESH-INTERVAL;VALUE=DURATION:PT6H", "X-PUBLISHED-TTL:PT6H",
  ];
  for (const e of events) {
    const day = ymd(e.starts_on);
    const page = `${base}${e.link_path}`;
    const title = e.kind === "checklist"
      ? `${e.done ? "Done: " : "Due: "}${e.title}${e.school_name ? ` (${e.school_name})` : ""}`
      : e.title;
    lines.push("BEGIN:VEVENT", `UID:${e.uid}@mywildflower`, `DTSTAMP:${stamp}`);
    if (e.kind === "board_meeting" && e.start_time) {
      const tz = e.time_zone || "America/Chicago";
      lines.push(`DTSTART;TZID=${tz}:${localPlus(day, e.start_time, 0)}`, `DTEND;TZID=${tz}:${localPlus(day, e.start_time, e.duration_minutes ?? 90)}`);
    } else {
      lines.push(`DTSTART;VALUE=DATE:${compact(day)}`, `DTEND;VALUE=DATE:${compact(nextDay(day))}`, "TRANSP:TRANSPARENT");
    }
    lines.push(`SUMMARY:${esc(title)}`);
    if (e.location) lines.push(`LOCATION:${esc(e.location)}`);
    lines.push(`DESCRIPTION:${esc(`${e.kind === "checklist" ? "Open school checklist" : "Board meeting"}${e.school_name ? `, ${e.school_name}` : ""}. Open it in MyWildflower: ${page}`)}`);
    lines.push(`URL:${page}`, "END:VEVENT");
  }
  lines.push("END:VCALENDAR");
  return lines.map(fold).join("\r\n") + "\r\n";
}

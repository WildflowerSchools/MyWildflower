// "Fill in from the listing": a team pastes a listing link or the listing's text, and the AI reads the space's
// numbers (size, asking rent, lease type, NNN and CAM, landlord money for renovations, lease length). Nothing is
// saved here: the browser fills only empty fields, each tagged "AI · please confirm" with where it came from.
//
// The link is fetched by the server, so it is fenced in (no server-side request forgery):
//   - http and https only, on the usual ports, with no user name or password in the link;
//   - the host name is looked up once and every address must be public: no localhost, private networks
//     (10/8, 172.16/12, 192.168/16, fc00::/7), link-local (169.254/16, fe80::/10, the cloud metadata address),
//     carrier-grade NAT, multicast or reserved ranges. The connection goes to the address that was checked,
//     so a name that changes its answer between the check and the connection gets nowhere;
//   - redirects are followed by hand (at most 3), and each new address is checked the same way;
//   - 10 seconds and 2 MB at most; only web pages and plain text are read.
// Many listing sites refuse automated reads. Then the team is asked to paste the listing's text instead.

import { lookup as dnsLookup } from "node:dns";
import http from "node:http";
import https from "node:https";
import { BlockList, isIP } from "node:net";
import type { ListingRead } from "@shared/facilities/dealFlow";
import * as ai from "./ai";
import { FacilitiesError } from "./service";

export const FETCH_TIMEOUT_MS = 10_000;
export const MAX_BYTES = 2 * 1024 * 1024;
const MAX_REDIRECTS = 3;

// Two lists: Node matches an IPv4 address against IPv4-mapped IPv6 ranges too, so one list would block every IPv4 address.
const blocked4 = new BlockList(), blocked6 = new BlockList();
for (const [net, bits] of [
  ["0.0.0.0", 8], ["10.0.0.0", 8], ["100.64.0.0", 10], ["127.0.0.0", 8], ["169.254.0.0", 16], ["172.16.0.0", 12],
  ["192.0.0.0", 24], ["192.0.2.0", 24], ["192.88.99.0", 24], ["192.168.0.0", 16], ["198.18.0.0", 15], ["198.51.100.0", 24],
  ["203.0.113.0", 24], ["224.0.0.0", 4], ["240.0.0.0", 4],
] as const) blocked4.addSubnet(net, bits, "ipv4");
for (const [net, bits] of [
  ["::", 96], ["::ffff:0:0", 96], ["64:ff9b::", 96], ["64:ff9b:1::", 48], ["100::", 64], ["2001::", 23], ["2001:db8::", 32],
  ["2002::", 16], ["fc00::", 7], ["fe80::", 10], ["fec0::", 10], ["ff00::", 8],
] as const) blocked6.addSubnet(net, bits, "ipv6");

/** Is this address on the public internet? (IPv4-mapped IPv6 addresses are judged as the IPv4 address.) */
export function isPublicAddress(address: string): boolean {
  const v = isIP(address);
  if (!v) return false;
  if (v === 6) {
    const mapped = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/i.exec(address);
    if (mapped) return isPublicAddress(mapped[1]);
    return !blocked6.check(address, "ipv6");
  }
  return !blocked4.check(address, "ipv4");
}

/** The link as a URL the server may fetch, or a plain-language reason it may not. */
export function checkListingUrl(raw: string): URL {
  let u: URL;
  try { u = new URL(raw.trim()); } catch { throw new FacilitiesError("That isn't a web link. Paste the whole link, starting with https://, or paste the listing's text."); }
  if (u.protocol !== "https:" && u.protocol !== "http:") throw new FacilitiesError("Only web links (http or https) can be read.");
  if (u.username || u.password) throw new FacilitiesError("Links with a user name or password in them can't be read.");
  if (u.port && !["80", "443"].includes(u.port)) throw new FacilitiesError("Links to unusual ports can't be read. Paste the listing's text instead.");
  const host = u.hostname.replace(/^\[|\]$/g, "").toLowerCase();
  if (!host || host === "localhost" || host.endsWith(".localhost") || host.endsWith(".local") || host.endsWith(".internal") || (!isIP(host) && !host.includes("."))) {
    throw new FacilitiesError("That link points inside a private network, so MyWildflower won't open it.");
  }
  if (isIP(host) && !isPublicAddress(host)) throw new FacilitiesError("That link points inside a private network, so MyWildflower won't open it.");
  return u;
}

/** dns.lookup, refusing any answer that isn't public. Used by the connection itself, so the checked address is the one used. */
export function safeLookup(hostname: string, options: any, cb: (err: NodeJS.ErrnoException | null, address: any, family?: number) => void) {
  dnsLookup(hostname, { ...options, all: true }, (err, addresses: any) => {
    if (err) return cb(err, "");
    const list = (addresses as { address: string; family: number }[]) ?? [];
    if (!list.length || list.some((a) => !isPublicAddress(a.address))) {
      const e: NodeJS.ErrnoException = new Error("private address"); e.code = "EPRIVATE";
      return cb(e, "");
    }
    if (options?.all) return cb(null, list);
    cb(null, list[0].address, list[0].family);
  });
}

export class FetchRefused extends Error { constructor(message: string, public code: string) { super(message); } }

function getOnce(u: URL, deadline: number): Promise<{ status: number; location?: string; type: string; body: string }> {
  return new Promise((resolve, reject) => {
    const mod = u.protocol === "https:" ? https : http;
    const req = mod.request(u, {
      method: "GET", lookup: safeLookup as any, agent: false,
      timeout: Math.max(1, deadline - Date.now()),
      headers: { "user-agent": "MyWildflower listing reader (+https://mywildflower.org)", accept: "text/html,application/xhtml+xml,text/plain;q=0.9,*/*;q=0.1", "accept-language": "en-US,en;q=0.8" },
    }, (res) => {
      const status = res.statusCode ?? 0;
      if (status >= 300 && status < 400 && res.headers.location) { res.resume(); resolve({ status, location: res.headers.location, type: "", body: "" }); return; }
      const type = String(res.headers["content-type"] ?? "").toLowerCase();
      if (status >= 400) { res.resume(); reject(new FetchRefused(`The site answered ${status}.`, "status")); return; }
      if (type && !/text\/html|application\/xhtml|text\/plain|application\/ld\+json|application\/json/.test(type)) { res.resume(); reject(new FetchRefused("The link isn't a web page.", "type")); return; }
      const declared = Number(res.headers["content-length"] ?? 0);
      if (declared > MAX_BYTES) { res.destroy(); reject(new FetchRefused("The page is too large to read.", "size")); return; }
      const chunks: Buffer[] = []; let size = 0;
      res.on("data", (c: Buffer) => {
        size += c.length;
        if (size > MAX_BYTES) { res.destroy(); reject(new FetchRefused("The page is too large to read.", "size")); return; }
        chunks.push(c);
      });
      res.on("end", () => resolve({ status, type, body: Buffer.concat(chunks).toString("utf8") }));
      res.on("error", (e) => reject(e));
    });
    const timer = setTimeout(() => req.destroy(new FetchRefused("The site took too long to answer.", "timeout")), Math.max(1, deadline - Date.now()));
    req.on("timeout", () => req.destroy(new FetchRefused("The site took too long to answer.", "timeout")));
    req.on("error", (e: any) => { clearTimeout(timer); reject(e?.code === "EPRIVATE" ? new FetchRefused("That link points inside a private network.", "private") : e instanceof FetchRefused ? e : new FetchRefused("The site couldn't be reached.", "network")); });
    req.on("close", () => clearTimeout(timer));
    req.end();
  });
}

/** Tests swap this for a stand-in, so no test reaches the network. */
export let fetchPage = async (raw: string): Promise<{ url: string; type: string; body: string }> => {
  let u = checkListingUrl(raw);
  const deadline = Date.now() + FETCH_TIMEOUT_MS;
  for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
    const r = await getOnce(u, deadline);
    if (!r.location) return { url: u.toString(), type: r.type, body: r.body };
    let next: URL;
    try { next = checkListingUrl(new URL(r.location, u).toString()); } catch { throw new FetchRefused("The site sent us somewhere we won't go.", "redirect"); }
    u = next;
  }
  throw new FetchRefused("The site kept redirecting.", "redirect");
};
export function setPageFetcher(fn: typeof fetchPage) { fetchPage = fn; }

const ENTITIES: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " ", ndash: "-", mdash: "-", rsquo: "'", lsquo: "'", rdquo: '"', ldquo: '"', sup2: "2" };
/** The words on a web page, with the structured data listing sites put in (JSON-LD, meta descriptions) kept. */
export function pageText(html: string, type = "text/html"): string {
  if (!/html|xml/.test(type) && !/<html|<body|<div/i.test(html.slice(0, 2000))) return html.slice(0, 80_000);
  const ld = Array.from(html.matchAll(/<script[^>]+application\/ld\+json[^>]*>([\s\S]*?)<\/script>/gi)).map((m) => m[1].trim()).join("\n").slice(0, 20_000);
  const metas = Array.from(html.matchAll(/<meta[^>]+(?:name|property)=["'](?:description|og:title|og:description|twitter:description)["'][^>]*>/gi))
    .map((m) => /content=["']([^"']*)["']/i.exec(m[0])?.[1] ?? "").filter(Boolean).join("\n");
  const title = /<title[^>]*>([\s\S]*?)<\/title>/i.exec(html)?.[1] ?? "";
  const body = html
    .replace(/<(script|style|noscript|svg|iframe|template)[\s\S]*?<\/\1>/gi, " ")
    .replace(/<\/(p|div|li|tr|h[1-6]|section|article|br|dd|dt)>/gi, "\n").replace(/<br\s*\/?>/gi, "\n")
    .replace(/<[^>]+>/g, " ")
    .replace(/&(#\d+|#x[0-9a-f]+|[a-z]+\d?);/gi, (m, e: string) => (e[0] === "#" ? String.fromCodePoint(e[1] === "x" || e[1] === "X" ? parseInt(e.slice(2), 16) : Number(e.slice(1))) : ENTITIES[e.toLowerCase()] ?? m))
    .replace(/[ \t\f\r]+/g, " ").replace(/\n\s*\n+/g, "\n").trim();
  return [title.trim(), metas, ld ? `Structured data on the page:\n${ld}` : "", body].filter(Boolean).join("\n\n").slice(0, 80_000);
}

export interface ListingResult { read: ListingRead; source: string; link: string | null }

/** Read a listing from a link (fetched here) or from text the team pasted. */
export async function readListing(input: { url?: unknown; text?: unknown }): Promise<ListingResult> {
  const url = typeof input.url === "string" ? input.url.trim() : "";
  const pasted = typeof input.text === "string" ? input.text.trim() : "";
  if (!url && !pasted) throw new FacilitiesError("Paste the listing's link or its text first.");
  if (pasted.length > 100_000) throw new FacilitiesError("That's more text than a listing; paste just the listing part.");
  let text = pasted, source = "the listing text you pasted", link: string | null = null;
  if (!pasted) {
    const u = checkListingUrl(url);
    link = u.toString().slice(0, 1000);
    source = `the listing at ${u.hostname.replace(/^www\./, "")}`;
    try {
      const page = await fetchPage(link);
      text = pageText(page.body, page.type);
    } catch (e: any) {
      if (e instanceof FacilitiesError) throw e;
      const why = e instanceof FetchRefused ? e.message : "The site couldn't be reached.";
      throw new FacilitiesError(`MyWildflower couldn't read that page. ${why} Many listing sites block automated reads: open the listing, copy its text, and paste it here instead.`, 409, { pasteText: true });
    }
    if (text.replace(/\s+/g, " ").length < 200) throw new FacilitiesError("That page came back nearly empty (many listing sites block automated reads). Open the listing, copy its text, and paste it here instead.", 409, { pasteText: true });
  }
  let read: ListingRead;
  try { read = await ai.readListing({ text, from: link ?? "pasted text" }); }
  catch (e) { if (e instanceof ai.AiError) throw new FacilitiesError(e.message, 409); throw e; }
  if (!read.found) throw new FacilitiesError(link ? "That page doesn't look like a listing for a space. If the listing is there, copy its text and paste it here instead." : "That text doesn't look like a listing for a space.", 409, link ? { pasteText: true } : {});
  return { read, source, link };
}

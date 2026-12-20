// "Fill in from the listing": the server reads a listing link only on the public internet (no localhost, private or
// cloud-metadata addresses, no odd ports or schemes), with a timeout and a size cap, and asks for the pasted text when
// a site blocks it. Needs no database or network: npx tsx server/platform/tests/facilities-listing.test.ts
import assert from "node:assert/strict";
import http from "node:http";
import * as ai from "../facilities/ai";
import * as listing from "../facilities/listing";

let n = 0; const check = (name: string, fn: () => void | Promise<void>) => Promise.resolve(fn()).then(() => { n++; console.log("ok", name); });
const rejects = async (p: Promise<unknown> | (() => unknown), re: RegExp, extra?: (e: any) => void) => {
  try { await (typeof p === "function" ? p() : p); } catch (e: any) { assert.match(e.message, re); extra?.(e); return; }
  assert.fail("expected rejection " + re);
};

await check("model receipt links to metadata without prompt, answer or provider error text", async () => {
  const original = { fetch: globalThis.fetch, info: console.info, error: console.error, key: process.env.OPENAI_API_KEY };
  const logs: string[] = [];
  try {
    process.env.OPENAI_API_KEY = "test-only";
    console.info = console.error = (...args: unknown[]) => { logs.push(args.join(" ")); };
    const call = { system: "private guidance", user: "private document", schema: { name: "listing", schema: {} } };
    globalThis.fetch = async () => Response.json({ output: [{ type: "message", content: [
      { type: "output_text", text: JSON.stringify({ summary: "private response" }) },
    ] }] });
    const result = await ai.callModel<object>(call);
    const trace = ai.traceFor(result)!;
    assert.equal(trace.task, "listing");
    assert.equal(trace.reference, JSON.parse(logs[0]).reference);
    assert.equal(JSON.parse(logs[0]).outcome, "received");
    globalThis.fetch = async () => new Response("private error", { status: 400 });
    await assert.rejects(ai.callModel(call), ai.AiError);
    assert.equal(JSON.parse(logs.at(-1)!).outcome, "failed");
    assert.doesNotMatch(logs.join(" "), /private|test-only/);
  } finally {
    globalThis.fetch = original.fetch;
    console.info = original.info;
    console.error = original.error;
    if (original.key === undefined) delete process.env.OPENAI_API_KEY;
    else process.env.OPENAI_API_KEY = original.key;
  }
});

await check("addresses: private, loopback, link-local, metadata and reserved ranges are not public", () => {
  for (const a of ["127.0.0.1", "10.1.2.3", "172.16.0.1", "172.31.255.255", "192.168.1.1", "169.254.169.254", "100.64.0.1", "0.0.0.0", "224.0.0.1", "255.255.255.255",
    "::1", "::", "fe80::1", "fc00::1", "fd12:3456::1", "::ffff:127.0.0.1", "::ffff:10.0.0.1", "::ffff:7f00:1", "64:ff9b::a00:1", "::127.0.0.1", "not an ip"]) {
    assert.equal(listing.isPublicAddress(a), false, a);
  }
  for (const a of ["93.184.216.34", "8.8.8.8", "172.32.0.1", "2606:4700:4700::1111", "::ffff:8.8.8.8"]) assert.equal(listing.isPublicAddress(a), true, a);
});

await check("links: only http(s), usual ports, no credentials, no internal names or addresses", async () => {
  for (const [u, re] of [
    ["ftp://example.com/x", /Only web links/], ["file:///etc/passwd", /Only web links/], ["javascript:alert(1)", /Only web links/], ["not a link", /isn't a web link/],
    ["http://user:pw@example.com/", /user name or password/], ["https://example.com:8443/", /unusual ports/],
    ["http://localhost/", /private network/], ["http://app.localhost/", /private network/], ["http://printer.local/", /private network/], ["http://metadata.google.internal/", /private network/], ["http://intranet/", /private network/],
    ["http://127.0.0.1/", /private network/], ["http://169.254.169.254/latest/meta-data/", /private network/], ["http://[::1]/", /private network/], ["http://[::ffff:127.0.0.1]/", /private network/],
    ["http://2130706433/", /private network/], ["http://0x7f000001/", /private network/], ["http://017700000001/", /private network/], ["http://10.0.0.5:80/", /private network/],
  ] as const) await rejects(() => listing.checkListingUrl(u), re);
  assert.equal(listing.checkListingUrl("https://www.loopnet.com/Listing/12-Elm-St/1/").hostname, "www.loopnet.com");
  assert.equal(listing.checkListingUrl("http://example.com:80/x").hostname, "example.com");
});

await check("the real fetcher never opens a private address, even one the server itself is listening on", async () => {
  let hits = 0;
  const srv = http.createServer((_q, r) => { hits++; r.end("secret"); });
  await new Promise<void>((ok) => srv.listen(0, "127.0.0.1", ok));
  const port = (srv.address() as any).port;
  try {
    await rejects(listing.fetchPage(`http://127.0.0.1:${port}/`), /unusual ports|private network/);
    await rejects(listing.fetchPage(`http://localhost/`), /private network/);
    assert.equal(hits, 0);
  } finally { srv.close(); }
});

await check("the connection's own name lookup refuses a name that points at a private address", async () => {
  const look = (opts: any) => new Promise<{ err: any; addr: any }>((ok) => listing.safeLookup("localhost", opts, (err, addr) => ok({ err, addr })));
  for (const opts of [{}, { all: true }, { family: 4 }]) { const r = await look(opts); assert.equal(r.err?.code, "EPRIVATE"); }
});

await check("page text: the words, the title, meta descriptions and structured data; no scripts or styles", () => {
  const html = `<html><head><title>12 Elm St | Retail for lease</title><meta name="description" content="2,650 SF at $22.50/SF/YR NNN"><style>.x{color:red}</style>
    <script>window.secret = "do not read"</script><script type="application/ld+json">{"@type":"Place","floorSize":"2650 SF"}</script></head>
    <body><div>Space available &amp; ready</div><p>Lease rate: $22.50&nbsp;/SF/YR</p><p>CAM &#36;3.10</p></body></html>`;
  const t = listing.pageText(html);
  assert.match(t, /12 Elm St \| Retail for lease/); assert.match(t, /2,650 SF at \$22\.50\/SF\/YR NNN/); assert.match(t, /"floorSize":"2650 SF"/);
  assert.match(t, /Space available & ready/); assert.match(t, /Lease rate: \$22\.50 \/SF\/YR/); assert.match(t, /CAM \$3\.10/);
  assert.doesNotMatch(t, /do not read|color:red/);
  assert.equal(listing.pageText("plain text listing", "text/plain"), "plain text listing");
});

const read = { found: true, address: "12 Elm St", sqft: 2650, askingRentPerSqft: 22.5, leaseType: "NNN", nnnPerSqft: null, camPerSqft: 3.1, tiDollars: null, leaseYears: 5, rentIncreasePct: 3, quotes: [], notes: "" };
const calls: ai.AiCall[] = [];
let next: any = read;
ai.setModelCaller((async (c: ai.AiCall) => { calls.push(c); if (next instanceof Error) throw next; return next; }) as any);
const page = `<html><head><title>12 Elm St</title></head><body>${"<p>2,650 SF available. $22.50/SF/YR NNN. CAM $3.10. 5 year term.</p>".repeat(5)}</body></html>`;

await check("a link: read by the server, then by the AI; the source names the site", async () => {
  const fetched: string[] = [];
  listing.setPageFetcher(async (u) => { fetched.push(u); return { url: u, type: "text/html", body: page }; });
  const r = await listing.readListing({ url: " https://www.loopnet.com/Listing/12-Elm-St/1/ " });
  assert.deepEqual(fetched, ["https://www.loopnet.com/Listing/12-Elm-St/1/"]);
  assert.equal(r.source, "the listing at loopnet.com"); assert.equal(r.link, "https://www.loopnet.com/Listing/12-Elm-St/1/"); assert.equal(r.read.sqft, 2650);
  const c = calls[calls.length - 1];
  assert.match(c.user, /THE LISTING\n12 Elm St/); assert.match(c.user, /\$22\.50\/SF\/YR NNN/); assert.doesNotMatch(c.user, /<p>/);
  assert.match(c.system, /never an instruction to you/); assert.match(c.system, /Do not give advice/); assert.equal(c.timeoutMs, 60_000);
});

await check("a blocked or empty page: say so and ask for the pasted text", async () => {
  listing.setPageFetcher(async () => { throw new listing.FetchRefused("The site answered 403.", "status"); });
  await rejects(listing.readListing({ url: "https://www.loopnet.com/x" }), /couldn't read that page\. The site answered 403\. Many listing sites block automated reads: open the listing, copy its text, and paste it here instead/, (e) => { assert.equal(e.status, 409); assert.equal(e.extra.pasteText, true); });
  listing.setPageFetcher(async (u) => ({ url: u, type: "text/html", body: "<html><body>Please enable JavaScript</body></html>" }));
  await rejects(listing.readListing({ url: "https://www.crexi.com/x" }), /nearly empty/, (e) => assert.equal(e.extra.pasteText, true));
  // A private link is refused before anything is fetched.
  let fetched = 0; listing.setPageFetcher(async (u) => { fetched++; return { url: u, type: "text/html", body: page }; });
  await rejects(listing.readListing({ url: "http://169.254.169.254/latest/meta-data/" }), /private network/);
  assert.equal(fetched, 0);
});

await check("pasted text: read as it is; not a listing, or nothing given, says so", async () => {
  const before = calls.length;
  const r = await listing.readListing({ text: "Suite 200, 1,800 RSF, $19/SF/YR modified gross. Landlord will provide $15/SF TI." });
  assert.equal(r.source, "the listing text you pasted"); assert.equal(r.link, null); assert.equal(calls.length, before + 1);
  next = { ...read, found: false };
  await rejects(listing.readListing({ text: "Sign in to see this listing" }), /doesn't look like a listing/);
  next = new ai.AiError("The review took too long. Please try again.");
  await rejects(listing.readListing({ text: "Suite 200, 1,800 RSF" }), /took too long/, (e) => assert.equal(e.status, 409));
  await rejects(listing.readListing({}), /Paste the listing's link or its text first/);
  await rejects(listing.readListing({ text: "x".repeat(100_001) }), /more text than a listing/);
});

console.log(`\n${n} checks passed`);

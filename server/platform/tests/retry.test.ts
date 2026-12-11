// Start with the database down, bring it up a few seconds later: facilities must come on by itself.
import express from "express";
import { execSync } from "node:child_process";
process.env.SESSION_SECRET ||= "x".repeat(32);
execSync("service postgresql stop");
const { setupPlatform, platformReady } = await import("../server/platform/index");
const app = express();
const t0 = Date.now();
const p = setupPlatform(app);
const srv = app.listen(0); const base = `http://localhost:${(srv.address() as any).port}`;
await new Promise((r) => setTimeout(r, 1000));
let r = await fetch(base + "/api/facilities/me"); console.log("during", r.status, await r.text(), "ready", platformReady());
setTimeout(() => execSync("service postgresql start"), 6000);
await p; console.log("setup resolved after", Math.round((Date.now() - t0) / 1000), "s ready", platformReady());
while (!platformReady()) await new Promise((r) => setTimeout(r, 500));
console.log("ready after", Math.round((Date.now() - t0) / 1000), "s");
r = await fetch(base + "/api/facilities/me"); console.log("after", r.status);
r = await fetch(base + "/mcp", { method: "POST" }); console.log("mcp", r.status);
srv.close(); process.exit(0);

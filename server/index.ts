import "./staging-env"; // must stay first: in the staging copy, staging's own address and bucket
import express, { type Request, Response, NextFunction } from "express";
import { createServer } from "http";
import { registerRoutes } from "./routes";
import { databaseAwake } from "./platform/db";
import { startUpDone } from "./after-start";
import { setupVite, serveStatic, log } from "./vite";
import { installStagingGuards } from "./staging";

// In the staging copy (MW_STAGING=1): email only to the allowlist, no outside writes. Does nothing on the live app.
installStagingGuards();

const app = express();

// The server answers from its first moment, before the routes are in place. Getting everything ready takes a minute or
// more on a fresh publish (the site, the Library's index, the database rules), and until this the port stayed closed
// for all of it: the host's health check gave up, and anyone who came by got an error. Now the health check gets its
// 200 at once, a person gets a page that says the app is starting and reloads itself, and API calls get a 503 to retry.
let started = false;
const STARTING_PAGE = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<meta http-equiv="refresh" content="5"><title>MyWildflower is starting</title>
<style>body{font-family:system-ui,sans-serif;display:grid;place-items:center;min-height:100vh;margin:0;background:#f7f9f8;color:#294844}main{text-align:center;padding:24px}p{color:#566c66}</style></head>
<body><main><h1>MyWildflower is starting</h1><p>This takes about a minute after an update. The page will reload by itself.</p></main></body></html>`;
app.use((req, res, next) => {
  if (started) return next();
  res.set("Cache-Control", "no-store").set("Retry-After", "5");
  const wantsPage = (req.method === "GET" || req.method === "HEAD") && !/^\/(api|mw|mcp|oauth|library-api)(\/|$)/.test(req.path) && !/\.[a-z0-9]{2,5}$/i.test(req.path);
  // "/" is the health check's address: it gets a 200 so the host knows the server is up.
  if (wantsPage) res.status(req.path === "/" ? 200 : 503).type("html").send(STARTING_PAGE);
  else res.status(503).json({ message: "MyWildflower is starting. Try again in a moment." });
});
const jsonBody = express.json();
// Feedback reads larger bodies itself; SendGrid's events need the raw bytes for their signature check.
app.use((req, res, next) => (req.path.startsWith("/api/feedback") || req.path === "/api/sendgrid/events" ? next() : jsonBody(req, res, next)));
app.use(express.urlencoded({ extended: false }));

app.use((req, res, next) => {
  const start = Date.now();
  const path = req.path;
  res.on("finish", () => {
    const duration = Date.now() - start;
    if (path.startsWith("/api")) {
      // Method, path, status and time only: response bodies hold people's names and school data,
      // so they stay out of the log.
      log(`${req.method} ${path} ${res.statusCode} in ${duration}ms`);
    }
  });

  next();
});

const server = createServer(app);
// ALWAYS serve the app on port 5000
// this serves both the API and the client.
// It is the only port that is not firewalled.
const port = parseInt(process.env.PORT || "5000", 10);
const began = Date.now();
server.listen({
  port,
  host: "0.0.0.0",
  reusePort: true,
}, () => {
  log(`serving on port ${port} (starting up)`);
});

(async () => {
  // Everything below opens database connections; wait for the database to answer once instead of letting each
  // part time out against a database that is still waking.
  if (!(await databaseAwake(90_000, (line) => log(line)))) log("the database has not answered in 90 seconds; starting anyway");
  await registerRoutes(app, server);

  app.use((err: any, _req: Request, res: Response, _next: NextFunction) => {
    const status = err.status || err.statusCode || 500;
    const message = err.message || "Internal Server Error";

    if (!res.headersSent) {
      res.status(status).json({ message });
    }
    
    console.error("Error:", err);
  });

  // importantly only setup vite in development and after
  // setting up all the other routes so the catch-all route
  // doesn't interfere with the other routes
  if (app.get("env") === "development") {
    await setupVite(app, server);
  } else {
    serveStatic(app);
  }

  started = true;
  startUpDone();
  log(`ready in ${Math.round((Date.now() - began) / 1000)}s`);
})().catch((err) => {
  // A start that cannot finish must not sit behind the "starting" page for good: stop, so the host starts it again.
  console.error("Start-up failed:", err);
  process.exit(1);
});

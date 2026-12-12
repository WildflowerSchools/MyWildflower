#!/usr/bin/env node
// Prints the API address baked into the site at build time (npm run build:site).
// Live: APP_BASE_URL. Staging (MW_STAGING=1): STAGING_APP_BASE_URL, because the repository's .replit
// carries the live app's APP_BASE_URL. Staging refuses to build against the live address.
const staging = ["1", "true"].includes(process.env.MW_STAGING ?? "");
const first = (v) => (v ?? "").split(",")[0].trim();
let base = staging
  ? process.env.STAGING_APP_BASE_URL?.trim() || (first(process.env.REPLIT_DOMAINS) ? `https://${first(process.env.REPLIT_DOMAINS)}` : "")
  : process.env.APP_BASE_URL?.trim() || "https://mywildflower.replit.app";
base = base.replace(/\/+$/, "");
if (staging && (!base || base === "https://mywildflower.replit.app")) {
  console.error("build:site: set the Secret STAGING_APP_BASE_URL to the staging app's address (https://<name>.replit.app).");
  process.exit(1);
}
process.stdout.write(`${base}/mw`);

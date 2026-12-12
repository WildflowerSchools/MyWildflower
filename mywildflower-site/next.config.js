const { i18n } = require("./next-i18next.config");

module.exports = {
  reactStrictMode: true,
  // The site runs from its full folder on Replit, so the per-page file lists Vercel uses are skipped.
  outputFileTracing: false,
  // No page uses next/image, so its resizing service stays off.
  images: { unoptimized: true },
  env: {
    // Where the API lives. On Replit the API is served by the same app, under /mw.
    API_URL: process.env.API_URL,
    ENV: process.env.VERCEL_ENV,
    APP_ENV: process.env.APP_ENV,
    // "1" on the staging copy (MW_STAGING): shows the staging banner on every page.
    STAGING: process.env.MW_STAGING || "",
  },
  i18n,
};

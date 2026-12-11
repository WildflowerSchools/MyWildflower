const path = require("path");
module.exports = {
  i18n: {
    defaultLocale: "en",
    locales: ["en", "es"],
  },
  // MW_SITE_DIR is set when the site runs inside another app (Replit) whose working folder is not this one.
  localePath: path.resolve(process.env.MW_SITE_DIR || ".", "public/locales"),
  returnEmptyString: false, // Treat empty strings as missing keys
  returnNull: false, // Treat null as missing keys
};

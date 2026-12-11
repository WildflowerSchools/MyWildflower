// Wisdom's code was written for Express 5 and runs on it (the "express5" alias in package.json), while
// the rest of the app runs on Express 4. The two share their type definitions here; the Express 4 types
// cover everything Wisdom's code uses.
declare module "express5" {
  import e = require("express");
  export = e;
}

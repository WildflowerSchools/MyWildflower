import { test } from "node:test";
import assert from "node:assert/strict";
import { nightlyEnabled, nightlySlot } from "./scheduler.js";

test("only a live Library runs, even if staging allows other jobs", () => {
  const live = { NODE_ENV: "production", REPLIT_DEPLOYMENT: "1", MW_LIBRARY: "1" };
  assert.equal(nightlyEnabled(live), true);
  for (const off of [{ MW_STAGING: "true" }, { MW_STAGING: "1", STAGING_JOBS: "1" },
    { MW_LIBRARY: "0" }, { MW_LIBRARY_NIGHTLY: "0" }, { REPLIT_DEPLOYMENT: "" }, { NODE_ENV: "development" }]) {
    assert.equal(nightlyEnabled({ ...live, ...off }), false);
  }
});

test("restart catches the most recent 03:10 UTC, including across New Year", () => {
  const slot = (time: string) => new Date(nightlySlot(new Date(time))).toISOString();
  assert.equal(slot("2027-01-01T03:09:59Z"), "2026-12-31T03:10:00.000Z");
  assert.equal(slot("2027-01-01T03:10:00Z"), "2027-01-01T03:10:00.000Z");
  assert.equal(slot("2027-01-01T23:59:00Z"), "2027-01-01T03:10:00.000Z");
});

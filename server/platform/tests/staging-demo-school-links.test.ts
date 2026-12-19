// Run on disposable PostgreSQL only. The synthetic schema always rolls back.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { asSystem, closePlatformPool } from "../db";

const sql = readFileSync(new URL("../sql/058_staging_demo_school_links.sql", import.meta.url), "utf8")
  .replaceAll(/(mywildflower|platform|public)\./g, "fixture_demo.");
const rollback = new Error("rollback fixture");
try {
  await asSystem(async q => {
    await q(`CREATE SCHEMA fixture_demo;
      SET LOCAL search_path = fixture_demo;
      CREATE TABLE schools (id int PRIMARY KEY, name text, external_identifier text, fg_school_id uuid, deleted_at timestamp);
      CREATE TABLE board_boards (id uuid PRIMARY KEY, fg_school_id uuid, school_name text, name text, archived_at timestamp);
      INSERT INTO schools VALUES (1,'Cloudflower Montessori (demo)','a',NULL,NULL),(2,'Sprout House (demo)','b',NULL,NULL),
        (3,'Another school','c',NULL,NULL),(4,'Sprout House (demo)','d',NULL,now());
      INSERT INTO board_boards SELECT fg, fg, name, name || ' board' FROM schools
        CROSS JOIN LATERAL (SELECT ('d3e30000-0000-4000-8000-0000000000c' || id)::uuid AS fg) src WHERE id < 4;`);
    const schools = () => q("SELECT * FROM schools ORDER BY id");
    const before = await schools();
    await q("SET LOCAL app.staging_origin = 'https://mywildflower-staging.replit.app'");
    await q(sql);
    assert.deepEqual(await schools(), before);
    await q(`CREATE TABLE mw_staging_copy(copied_at timestamp, source_host text);
      INSERT INTO mw_staging_copy VALUES(now(),'example.org');
      SET LOCAL app.staging_origin = '';`);
    await q(sql);
    assert.deepEqual(await schools(), before);
    await q("SET LOCAL app.staging_origin = 'https://mywildflower-staging.replit.app'");
    for (const change of [
      "UPDATE schools SET name='Sprout House (demo)' WHERE id=3",
      "UPDATE schools SET external_identifier='b' WHERE id=3",
      "UPDATE schools SET fg_school_id='d3e30000-0000-4000-8000-0000000000c2' WHERE id=3",
      "UPDATE schools SET fg_school_id=gen_random_uuid() WHERE id=2",
      "UPDATE board_boards SET archived_at=now() WHERE school_name='Sprout House (demo)'",
      "UPDATE board_boards SET school_name='Different school' WHERE school_name='Sprout House (demo)'",
    ]) {
      await q("SAVEPOINT scenario");
      await q(change);
      const expected = await schools();
      expected[0].fg_school_id = "d3e30000-0000-4000-8000-0000000000c1";
      await q(sql);
      assert.deepEqual(await schools(), expected, change);
      await q("ROLLBACK TO scenario");
    }
    await q(sql);
    await q(sql);
    before[0].fg_school_id = "d3e30000-0000-4000-8000-0000000000c1";
    before[1].fg_school_id = "d3e30000-0000-4000-8000-0000000000c2";
    assert.deepEqual(await schools(), before);
    throw rollback;
  });
} catch (e) {
  if (e !== rollback) throw e;
  console.log("ok only the two verified staging demo schools acquire missing links");
} finally {
  await closePlatformPool();
}

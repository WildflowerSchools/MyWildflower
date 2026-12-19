// Disposable PostgreSQL only. Run the staging cleanup against a synthetic
// schema inside a transaction that always rolls back. No school data needed.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { asSystem, closePlatformPool } from "../db";

const origin = "https://mywildflower-staging.replit.app";
const sql = readFileSync(new URL("../sql/057_staging_facilities_cleanup.sql", import.meta.url), "utf8")
  .replaceAll("platform.", "cleanup_fixture.").replaceAll("public.", "cleanup_fixture.");
const rollback = new Error("rollback fixture");

try {
  await asSystem(async q => {
    await q(`CREATE SCHEMA cleanup_fixture;
      SET LOCAL search_path = cleanup_fixture;
      CREATE TABLE facilities_projects (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), school_key text,
        archived_at timestamptz, fg_window_id uuid, fg_search_school_id uuid, fg_site_links jsonb DEFAULT '{}',
        name text, version int DEFAULT 1, state jsonb DEFAULT '{}');
      CREATE TABLE facilities_members (project_id uuid REFERENCES facilities_projects ON DELETE CASCADE,
        CONSTRAINT facilities_members_keep_owner UNIQUE (project_id) DEFERRABLE INITIALLY DEFERRED);
      CREATE TABLE facilities_events (project_id uuid REFERENCES facilities_projects ON DELETE CASCADE,
        action text, detail jsonb);
      CREATE TABLE plan_exercises (facility_draft jsonb);
      INSERT INTO facilities_projects(name) SELECT 'Example ' || n FROM generate_series(1,7) n;
      INSERT INTO facilities_members SELECT id FROM facilities_projects;
      INSERT INTO facilities_events SELECT id,'created',jsonb_build_object('sample',row_number() OVER () <= 5)
        FROM facilities_projects;
      INSERT INTO facilities_events SELECT id,'edited','{}' FROM facilities_projects LIMIT 2;`);
    for (const table of ["lois", "documents", "questions", "upload_links", "ai_helpers", "deal_terms", "lessons"]) {
      await q(`CREATE TABLE facilities_${table} (project_id uuid)`);
    }
    await q("INSERT INTO facilities_lessons VALUES (NULL)");
    const [{ digest }] = await q(`SELECT md5(string_agg(id::text || ':' || version::text || ':' || md5(state::text), ',' ORDER BY id)) AS digest
      FROM facilities_projects`);
    const reviewed = sql.replace(/'[0-9a-f]{32}'/, "'" + digest + "'");
    const counts = async () => (await q(`SELECT (SELECT count(*)::int FROM facilities_projects) AS analyses,
      (SELECT count(*)::int FROM facilities_events) AS events, (SELECT count(*)::int FROM facilities_lessons) AS lessons,
      to_regclass('cleanup_fixture.facilities_members') IS NOT NULL AS roster,
      EXISTS (SELECT FROM pg_attribute WHERE attrelid = 'cleanup_fixture.facilities_projects'::regclass
        AND attname = 'name' AND NOT attisdropped) AS names`))[0];
    const original = await counts();
    await q("SELECT set_config('app.staging_origin',$1,true)", [origin]);
    await q(reviewed); // No staging marker
    assert.deepEqual(await counts(), original);
    await q(`CREATE TABLE mw_staging_copy (copied_at timestamptz,source_host text);
      INSERT INTO mw_staging_copy VALUES (now(),'example.org');
      SET LOCAL app.staging_origin = '';`);
    await q(reviewed); // Marker alone cannot authorize deletion
    assert.deepEqual(await counts(), original);
    await q("SELECT set_config('app.staging_origin',$1,true)", [origin]);
    for (const change of [
      "UPDATE facilities_projects SET version=2",
      "UPDATE facilities_projects SET school_key='test-school'",
      "UPDATE facilities_projects SET fg_window_id=gen_random_uuid() WHERE name='Example 1'",
      "INSERT INTO facilities_lessons SELECT id FROM facilities_projects LIMIT 1",
      "INSERT INTO facilities_documents SELECT id FROM facilities_projects LIMIT 1",
      "INSERT INTO plan_exercises VALUES ('{}')",
    ]) {
      await q("SAVEPOINT unchanged");
      await q(change);
      await assert.rejects(q(reviewed), /changed staging inventory/);
      await q("ROLLBACK TO unchanged");
      assert.deepEqual(await counts(), original);
    }
    await q(reviewed);
    await q(reviewed);
    assert.deepEqual(await counts(), { analyses: 0, events: 0, lessons: 1, roster: false, names: false });
    throw rollback;
  });
} catch (e) {
  if (e !== rollback) throw e;
  console.log("ok only reviewed staging samples removed, dependencies protected and repeat run harmless");
} finally {
  await closePlatformPool();
}

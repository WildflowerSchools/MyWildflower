// Beta switches (server/platform/sql/003_features.sql + server/mywildflower/api/features.ts).
// Needs a scratch database (never the app's) on which the platform SQL has run, e.g. after one start of the
// app against it. Seeds its own users/people in a throwaway schema "mwtest" and drops it at the end.
//   DATABASE_URL=... npx tsx server/platform/tests/features.test.ts
import express from "express";
import pg from "pg";
import { featureAdminRoutes, featuresFor, requireFeature } from "../../mywildflower/api/features";
const url = process.env.DATABASE_URL;
const setup = new pg.Pool({ connectionString: url });
await setup.query(`DROP SCHEMA IF EXISTS mwtest CASCADE; CREATE SCHEMA mwtest;
  CREATE TABLE mwtest.people (id serial primary key, first_name text, last_name text);
  CREATE TABLE mwtest.users (id serial primary key, email text, external_identifier text, person_id int, is_admin boolean, deleted_at timestamptz);
  INSERT INTO mwtest.people(first_name, last_name) VALUES ('Ada','Admin'), ('Tess','Tester');
  INSERT INTO mwtest.users(email, external_identifier, person_id, is_admin) VALUES
    ('admin@x.org','u-admin',1,true), ('tess@x.org','u-tess',2,false), ('other@x.org','u-other',null,false);
  DELETE FROM platform.feature_flag_members WHERE flag_key = 'library';
  UPDATE platform.feature_flags SET enabled_for_everyone = false WHERE key = 'library';`);
const pool = new pg.Pool({ connectionString: url, options: "-c search_path=mwtest" });
const app = express(); app.use(express.json());
app.use((req, _res, next) => { req.mwUser = { id: Number(req.get("x-user") ?? 1), is_admin: true } as any; next(); });
app.use("/v1/features", featureAdminRoutes({ pool }));
app.get("/lib", requireFeature({ pool }, "library"), (_q, r) => r.json({ ok: true }));
const srv = app.listen(0); const base = `http://127.0.0.1:${(srv.address() as any).port}`;
const j = async (m: string, p: string, b?: unknown, u = "1") => { const r = await fetch(base + p, { method: m, headers: { "content-type": "application/json", "x-user": u }, body: b ? JSON.stringify(b) : undefined }); return [r.status, await r.json()] as const; };
const ok = (c: boolean, m: string) => { console.log(c ? "PASS" : "FAIL", m); if (!c) process.exitCode = 1; };
ok((await featuresFor(pool, 2)).length === 0, "off for tester by default");
ok((await j("GET", "/lib", undefined, "2"))[0] === 404, "library route 404 when off");
let [s, b] = await j("POST", "/v1/features/library/members", { email: "TESS@x.org " });
ok(s === 200 && b.flags[0].members[0].firstName === "Tess", "add tester by email (case/space-insensitive)");
ok(JSON.stringify(await featuresFor(pool, 2)) === '["library"]', "on for tester");
ok((await featuresFor(pool, 3)).length === 0, "still off for others");
ok((await j("GET", "/lib", undefined, "2"))[0] === 200, "library route 200 for tester");
ok((await j("POST", "/v1/features/library/members", { email: "nobody@x.org" }))[0] === 404, "unknown email 404");
ok((await j("POST", "/v1/features/nope/members", { email: "tess@x.org" }))[0] === 404, "unknown switch 404");
ok((await j("PATCH", "/v1/features/library", { enabledForEveryone: "yes" }))[0] === 422, "bad body 422");
[s, b] = await j("PATCH", "/v1/features/library", { enabledForEveryone: true });
ok(s === 200 && b.flags[0].enabledForEveryone === true, "turn on for everyone");
ok(JSON.stringify(await featuresFor(pool, 3)) === '["library"]', "on for others now");
await j("PATCH", "/v1/features/library", { enabledForEveryone: false });
[s, b] = await j("DELETE", "/v1/features/library/members/u-tess");
ok(s === 200 && b.flags[0].members.length === 0, "remove tester");
ok((await featuresFor(pool, 2)).length === 0, "off again for tester");
srv.close(); await pool.end();
await setup.query("DELETE FROM platform.feature_flag_members WHERE flag_key = 'library'; DROP SCHEMA mwtest CASCADE");
await setup.end();

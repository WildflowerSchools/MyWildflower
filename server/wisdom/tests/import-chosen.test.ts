// Bringing chosen resources over from Connected (staff_import_from_connected), on a scratch database (never the
// app's) with a stand-in for Connected. A dry run of chosen items reads only those items and changes nothing.
//   DATABASE_URL=... npx tsx server/wisdom/tests/import-chosen.test.ts
import http from "node:http";
import express from "express";
import { mountLibrary } from "../mount";
import { getPool } from "../db/index";

const ok = (c: unknown, m: string) => { console.log(c ? "PASS" : "FAIL", m); if (!c) process.exitCode = 1; };

// A stand-in for Connected: signs in, and answers for any post, noting which were asked for.
const asked: string[] = [];
const connected = http.createServer((req, res) => {
  res.setHeader("content-type", "application/json");
  if (req.url?.startsWith("/api/v2/login")) { res.end(JSON.stringify({ session_token: "t" })); return; }
  asked.push(req.url ?? "");
  const id = Number(req.url?.match(/\/posts\/(\d+)/)?.[1]);
  res.end(JSON.stringify({ id, title: `Post ${id}`, post_body: "<p>A short note.</p>", contents: [] }));
}).listen(0);
process.env.BLOOMFIRE_BASE_URL = `http://127.0.0.1:${(connected.address() as { port: number }).port}`;
process.env.BLOOMFIRE_API_KEY = "k"; process.env.BLOOMFIRE_LOGIN_EMAIL = "robot@example.org";

ok(await mountLibrary(express(), { identify: async () => null }), "mounts (migrate + seed)");
const db = getPool();
const add = async (sourceId: number, title: string) => (await db.query(
  `insert into wisdom.items (source_kind, source_id, title, url, body_text, has_text, language) values ('post', $1, $2, 'https://example.org/p', 'A short note.', true, 'en') returning id`, [sourceId, title])).rows[0].id as string;
const first = await add(880001, "First post"); const second = await add(880002, "Second post"); const third = await add(880003, "Third post");

const { importStatus, runImport } = await import("../api/services/import-connected");
const finished = async (runId: string) => {
  for (let i = 0; i < 100; i++) {
    const [r] = (await db.query("select status, log, stats from wisdom.index_runs where id = $1", [runId])).rows;
    if (r.status !== "running") return r as { status: string; log: string; stats: { imported: number; failed: number } };
    await new Promise((d) => setTimeout(d, 100));
  }
  throw new Error("the run did not finish");
};

const run = await finished(await runImport("Test Staff <staff@example.org>", { ids: [first, third], dryRun: true }));
ok(run.status === "done", `the dry run finishes (${run.status})`);
ok(run.stats.imported === 2 && run.stats.failed === 0, "two items, none failed");
ok(/would import post 880001/.test(run.log) && /would import post 880003/.test(run.log), "the log says what each chosen item would become");
ok(!/880002/.test(run.log) && !asked.some((u) => u.includes("/posts/880002")), "the item that was not chosen is neither read nor named");
ok(/chosen items only: 2 asked for, 2 still in Connected/.test(run.log), "the log says the run was for chosen items");
const kinds = (await db.query("select source_kind, imported_at from wisdom.items where id = any($1)", [[first, second, third]])).rows;
ok(kinds.every((k) => k.source_kind === "post" && k.imported_at === null), "a dry run changes nothing");
const st = await importStatus();
ok(st.counts.remainingPosts >= 3 && st.running === false, "all three are still counted as in Connected");

const none = await finished(await runImport("Test Staff <staff@example.org>", { ids: ["00000000-0000-4000-8000-000000000000"], dryRun: true }));
ok(none.stats.imported === 0 && /0 still in Connected/.test(none.log), "an id that is not waiting in Connected imports nothing");

await db.query("delete from wisdom.items where id = any($1)", [[first, second, third]]);
connected.close(); await db.end();

// Pure model test. Run with node --import tsx server/platform/tests/plan-classrooms.test.ts
import assert from "node:assert/strict";
import { cleanRooms, roomPath, type Room } from "../plan/classrooms";

const normalize = (rooms: unknown, year = 2027) => cleanRooms(rooms, {}, year);
const [room] = cleanRooms(undefined, { firstYear: 2027 });
const path = roomPath(room);
const get = (patch: Partial<Room>) => roomPath(normalize([{ ...room, ...patch }])[0]);
assert.equal(room.seats, 12);
assert.equal(room.fill, 92);
assert.deepEqual(path.students, [10, 11, 11, 11, 11]);
assert.deepEqual(get({ pattern: "young" }).counts, [[4, 4, 3, 4, 4], [0, 4, 4, 3, 4], [0, 0, 4, 4, 3]]);
assert.deepEqual(get({ pattern: "young" }).students, [4, 8, 11, 11, 11]);
assert.deepEqual(path.checks, []);
const earlier = { [path.keys[1][1]]: 2 };
assert.match(get({ cells: earlier }).checks.join(" "), /2 returning children/);
assert.match(get({ cells: { [path.keys[1][1]]: 6 } }).checks.join(" "), /2 older starters/);
const changed = get({ cells: { ...earlier, [path.keys[0][4]]: 3 } });
assert.equal(changed.students[4], 10);
assert.equal(changed.counts[1][1], 2);
assert.equal(get({ cells: earlier }).students[4], 11);
const zero = Object.fromEntries(path.keys.map(keys => [keys[0], 0]));
assert.equal(get({ cells: zero }).students[0], 0);
assert.equal(get({ fill: 0 }).students[4], 0);
assert.equal(get({ fill: 100 }).students[4], 12);
for (const bad of [-1, 1.5, NaN, null, "", "2", true, 10001]) {
  assert.throws(() => normalize([{ ...room, cells: { [path.keys[0][0]]: bad } }]));
}
assert.throws(() => normalize([{ ...room, cells: { "2:2027:5": 3 } }]));
assert.throws(() => normalize([{ ...room, seats: 0 }]));
assert.throws(() => normalize([{ ...room, days: [1, 1, 1] }]));
assert.throws(() => normalize([{ ...room, days: [1, 1, 1, 1, 0.75] }]));
assert.throws(() => normalize([{ ...room, cutoff: "02-31" }]));
assert.throws(() => normalize([room, room]));

const first = { ...room, seats: 6 };
const second = { ...first, id: "room-2", name: "Classroom 2" };
const split = normalize([first, second]);
assert.deepEqual(split.map(r => r.target), [6, 5]); // 11 overall, not 12
assert.deepEqual(normalize([second, first]).map(r => r.target), [5, 6]);
const crowd = normalize([{ ...first, cells: { [path.keys[0][4]]: 3 } }, { ...second, cells: { [path.keys[0][4]]: 1 } }]).map(roomPath);
assert.deepEqual(crowd.map(p => p.students[4]), [7, 4]);
assert.match(crowd[0].checks.join(" "), /1 over/);
assert.doesNotMatch(crowd[1].checks.join(" "), /over/);

const switched = normalize([{ ...room, cells: earlier, band: path.bands[0] }])[0];
assert.deepEqual(roomPath(switched).levels, ["0–11 months", "12–17 months"]);
assert.deepEqual(get({ band: path.bands[1] }).levels, ["18–23 months", "24–35 months"]);
assert.match(roomPath(switched).checks.join(" "), /another age group/);
assert.equal(get({ ...switched, band: room.band }).counts[1][1], 2);
assert.match(get({ band: path.bands[5], pattern: "young" }).checks.join(" "), /older starter/);
assert.equal(roomPath(normalize([{ ...room, cells: earlier }], 2028)[0]).counts[1][0], 2);
assert.equal(path.hours, 32.5);
assert.equal(get({ days: [.5, .5, .5, .5, .5] }).hours, 17.5);
assert.equal(get({ days: [1, 1, 1, 1, .5] }).hours, 29.5);
assert.equal(get({ days: [1, .5, 0, .5, 1] }).hours, 20);
assert.equal(get({ days: [1, .5, 0, .5, 1], fullHours: 7, halfHours: 4 }).hours, 22);
const [yearRound] = normalize([{ ...room, weeks: 48, summer: true, aftercare: true }]);
assert.equal(yearRound.summer, false);
assert.equal(yearRound.aftercare, true);
assert.deepEqual(normalize([yearRound]), [yearRound]);
const [restored] = normalize([{ ...yearRound, weeks: 36 }]);
assert.equal(restored.summer, true);
assert.equal(normalize([{ ...restored, summer: false }])[0].summer, false);

const legacy = cleanRooms(undefined, { firstYear: 2027, capacity: 24, tuitionFull: 12000,
  programDetails: [["Primary", "12", "14000", "0", "8"], ["Primary", "12"]],
  enrollmentByYear: [6, 16, 20, 21, 22, 23, 24] });
assert.deepEqual(legacy.map(r => r.tuition), [14000, 12000]);
assert.deepEqual(legacy.map(r => r.name), ["Primary", "Primary 2"]);
assert.deepEqual(legacy.map(r => roomPath(r).students), [[0, 8, 10, 11, 11], [6, 8, 10, 10, 11]]);
assert.deepEqual(normalize(legacy), legacy);
assert.deepEqual(normalize(legacy, 2029).map(r => roomPath(r).students[4]), [12, 12]);
console.log("ok classroom defaults, paths, enrollment edits, dates, pace, hours, calendar, legacy migration and safety");

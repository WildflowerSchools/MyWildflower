// node lib/searchPaging.test.cjs   (no database, no browser)
const assert = require("node:assert/strict");
const { PAGE_SIZE, searchKey, addPage } = require("./searchPaging.js");

const rows = (from, n) => Array.from({ length: n }, (_, i) => ({ type: "person", id: String(from + i) }));
/** Load every page of a list of `total` rows the way the page does, and return what ends up shown. */
function loadAll(total) {
  const all = rows(1, total);
  let shown = [], page = 1, hasMore = true, noResults = false, requests = 0;
  while (hasMore) {
    const got = all.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE);
    const next = addPage(shown, got, page);
    requests++;
    shown = next.results; hasMore = next.hasMore; if (page === 1) noResults = next.noResults;
    page++;
  }
  return { shown, noResults, requests };
}

for (const total of [0, 10, 11, 12, 20, 21, 22, 33, 34]) {
  const { shown, noResults } = loadAll(total);
  assert.equal(shown.length, total, `${total} matches: every one is shown`);
  assert.equal(new Set(shown.map((r) => r.id)).size, total, `${total} matches: each exactly once`);
  assert.deepEqual(shown.map((r) => r.id), rows(1, total).map((r) => r.id), `${total} matches: in the server's order`);
  assert.equal(noResults, total === 0, `${total} matches: "nothing found" only when there are none`);
}

// A full last page asks once more and finds nothing: the list stays, and it is not "nothing found".
{
  const one = addPage([], rows(1, 11), 1);
  assert.equal(one.hasMore, true);
  const two = addPage(one.results, [], 2);
  assert.equal(two.results.length, 11);
  assert.equal(two.hasMore, false);
  assert.equal(two.noResults, false);
  assert.equal(two.added, 0);
}

// A later page never clears or repeats what is shown, even if the server sends a row again.
{
  const one = addPage([], rows(1, 11), 1);
  const two = addPage(one.results, [...rows(11, 1), ...rows(12, 10)], 2);
  assert.equal(two.results.length, 21);
  assert.equal(two.added, 10);
}

// A person and a school with the same id are different rows.
assert.equal(addPage([{ type: "person", id: "7" }], [{ type: "school", id: "7" }], 2).results.length, 2);

// The same search is the same key however the filters are ordered; paging is not part of it.
assert.equal(searchKey("Ana ", { models: "people", people_filters: { roles: ["a"], address_state: ["MN"] } }),
  searchKey("ana", { people_filters: { address_state: ["MN"], roles: ["a"] }, models: "people" }));
assert.notEqual(searchKey("ana", { models: "people" }), searchKey("ana", { models: "schools" }));
assert.notEqual(searchKey("ana", {}), searchKey("anab", {}));

console.log("searchPaging: all checks pass");

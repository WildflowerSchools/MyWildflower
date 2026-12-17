// How the Network page puts pages of search results together (hooks/useSearch.js). Kept apart from React so the
// rules can be checked on their own (lib/searchPaging.test.cjs).

/** Rows asked for per page. The server skips (page - 1) x PAGE_SIZE rows, so pages never overlap or leave a gap. */
const PAGE_SIZE = 11;

/** One search: the words, the kind (people or schools) and the filters, in a fixed order. Paging is not part of it. */
function searchKey(query, filters) {
  const sorted = (value) => {
    if (Array.isArray(value)) return value.map(sorted);
    if (value && typeof value === "object") return Object.keys(value).sort().reduce((o, k) => ({ ...o, [k]: sorted(value[k]) }), {});
    return value;
  };
  return JSON.stringify([String(query ?? "").trim().toLowerCase(), sorted(filters ?? {})]);
}

/**
 * The list after a page arrives. Page 1 replaces what was there; a later page is added to it, without a row that is
 * already shown. A full page means there may be more. An empty first page is the only "nothing found".
 */
function addPage(shown, rows, page, size = PAGE_SIZE) {
  const first = page <= 1;
  const have = new Set(first ? [] : shown.map((r) => `${r.type ?? ""}:${r.id}`));
  const fresh = [];
  for (const r of rows) {
    const k = `${r.type ?? ""}:${r.id}`;
    if (have.has(k)) continue;
    have.add(k);
    fresh.push(r);
  }
  return {
    results: first ? fresh : [...shown, ...fresh],
    added: fresh.length,
    hasMore: rows.length >= size,
    noResults: first && rows.length === 0,
  };
}

module.exports = { PAGE_SIZE, searchKey, addPage };

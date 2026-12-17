import { useState, useEffect, useRef, useCallback } from "react";
import searchApi from "@api/search";
import { PAGE_SIZE, searchKey, addPage } from "@lib/searchPaging";

// The Network page's search. A search is its words and filters; pages are added to it as the person scrolls.
//
// Before, asking for the next page of a typed search cleared the list and went back to page 1, every page waited a
// second as if it were typing, and an answer that arrived late could land on top of a newer search. Now only a changed
// search starts the list again; the next page is asked for at once and added below what is shown; an answer for a
// search that is no longer the current one is dropped; and a page that fails leaves the list in place with a way to
// try that page again.
const useSearch = () => {
  const [query, setQuery] = useState("");
  const [filters, setFilters] = useState({});
  const [results, setShown] = useState([]);
  const shown = useRef([]);
  const setResults = useCallback((next) => {
    shown.current = typeof next === "function" ? next(shown.current) : next;
    setShown(shown.current);
  }, []);
  const [isSearching, setIsSearching] = useState(false);
  const [error, setError] = useState(false); // the first page could not be loaded
  const [pageError, setPageError] = useState(null); // a later page could not be loaded: its number
  const [currentPage, setCurrentPage] = useState(1);
  const [perPage, setPerPage] = useState(PAGE_SIZE);
  const [hasMore, setHasMore] = useState(false);
  const [noResults, setNoResults] = useState(false);
  const [lastAdded, setLastAdded] = useState(0); // rows the latest page added, for the screen-reader note
  const [again, setAgain] = useState(0);

  const key = searchKey(query, filters);
  const shownKey = useRef(null); // the search the list on screen belongs to
  const latest = useRef(0); // the newest request; an answer to an older one is dropped
  const firstSearch = useRef(true);

  useEffect(() => {
    if (query === "") return; // nothing asked yet
    const fresh = shownKey.current !== key;
    // A changed search always starts at page 1. Setting the page runs this again with the same (new) search.
    if (fresh && currentPage !== 1) { setCurrentPage(1); return; }
    const request = ++latest.current;
    const page = currentPage;
    const run = () => {
      setIsSearching(true);
      searchApi
        .search(query, filters, { page, perPage })
        .then((res) => {
          if (request !== latest.current) return;
          const rows = res.data?.data ?? [];
          shownKey.current = key;
          const next = addPage(shown.current, rows, page, perPage);
          setResults(next.results);
          setHasMore(next.hasMore);
          if (page === 1) setNoResults(next.noResults);
          setLastAdded(page === 1 ? 0 : next.added);
          setError(false);
          setPageError(null);
          setIsSearching(false);
        })
        .catch((err) => {
          if (request !== latest.current) return;
          setIsSearching(false);
          if (page === 1) setError(err);
          else setPageError(page); // the list stays; "Try again" asks for this page again
        });
    };
    if (!fresh) { run(); return; } // the next page: no waiting
    setIsSearching(true);
    setPageError(null);
    // Typing waits for a pause; the first load and a cleared box do not.
    const wait = firstSearch.current || query === "*" ? 0 : 400;
    firstSearch.current = false;
    const timer = setTimeout(run, wait);
    return () => clearTimeout(timer);
  }, [key, currentPage, perPage, again]);

  const handlePageChange = (newPage) => setCurrentPage(newPage);

  /** Ask for the next page, once: nothing happens while a page is already on its way. */
  const loadMore = useCallback(() => {
    if (isSearching || !hasMore) return;
    if (pageError != null) { setPageError(null); setAgain((n) => n + 1); return; } // the page that failed, not the one after
    setCurrentPage((p) => p + 1);
  }, [isSearching, hasMore, pageError]);

  /** Ask again for the page that failed. */
  const retryPage = useCallback(() => {
    if (pageError == null) return;
    setPageError(null);
    setAgain((n) => n + 1);
  }, [pageError]);

  return {
    query,
    setQuery,
    filters,
    setFilters,
    results,
    setResults,
    isSearching,
    setIsSearching,
    error,
    pageError,
    currentPage,
    handlePageChange,
    loadMore,
    retryPage,
    hasMore,
    noResults,
    lastAdded,
    perPage,
    setPerPage,
  };
};

export default useSearch;

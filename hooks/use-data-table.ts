"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import type { SortDirection } from "@/components/ui/table";

/**
 * Client-side table state.
 *
 * Every list endpoint in this API returns the full collection with no `limit`,
 * `offset`, sort or filter parameters, so searching, sorting and paging all
 * happen here over the already-fetched array.
 */

export type SortState<K extends string> = { key: K; direction: Exclude<SortDirection, null> } | null;

export type UseDataTableOptions<T, K extends string> = {
  rows: T[];
  /** Fields concatenated for the free-text search box. */
  searchFields?: (row: T) => (string | null | undefined)[];
  /** Comparable value per sort key. Strings compare case-insensitively. */
  sortAccessors?: Record<K, (row: T) => string | number | null | undefined>;
  initialSort?: SortState<K>;
  pageSize?: number;
  /** Stable row identity, used for selection. */
  getRowId: (row: T) => string;
};

export function useDataTable<T, K extends string = string>({
  rows,
  searchFields,
  sortAccessors,
  initialSort = null,
  pageSize: initialPageSize = 25,
  getRowId
}: UseDataTableOptions<T, K>) {
  const [search, setSearch] = useState("");
  const [sort, setSort] = useState<SortState<K>>(initialSort);
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(initialPageSize);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [filters, setFilters] = useState<Record<string, string>>({});

  const filtered = useMemo(() => {
    let result = rows;

    const query = search.trim().toLowerCase();
    if (query && searchFields) {
      result = result.filter((row) =>
        searchFields(row).some((field) => field?.toLowerCase().includes(query))
      );
    }

    // Every active filter must match; "all" is the inert sentinel.
    const active = Object.entries(filters).filter(([, value]) => value && value !== "all");
    if (active.length > 0) {
      result = result.filter((row) =>
        active.every(([key, value]) => {
          const candidate = (row as Record<string, unknown>)[key];
          return String(candidate ?? "").toLowerCase() === value.toLowerCase();
        })
      );
    }

    return result;
  }, [rows, search, searchFields, filters]);

  const sorted = useMemo(() => {
    if (!sort || !sortAccessors) return filtered;
    const accessor = sortAccessors[sort.key];
    if (!accessor) return filtered;

    const factor = sort.direction === "asc" ? 1 : -1;
    // Copy first — Array.sort mutates, and `filtered` may be the source array.
    return [...filtered].sort((left, right) => {
      const a = accessor(left);
      const b = accessor(right);

      // Missing values sort last regardless of direction.
      if (a === null || a === undefined) return 1;
      if (b === null || b === undefined) return -1;

      if (typeof a === "number" && typeof b === "number") return (a - b) * factor;
      return String(a).localeCompare(String(b), undefined, { numeric: true, sensitivity: "base" }) * factor;
    });
  }, [filtered, sort, sortAccessors]);

  const pageCount = Math.max(1, Math.ceil(sorted.length / pageSize));
  const safePage = Math.min(page, pageCount);

  const paged = useMemo(
    () => sorted.slice((safePage - 1) * pageSize, safePage * pageSize),
    [sorted, safePage, pageSize]
  );

  // Narrowing the result set should return the user to the first page.
  useEffect(() => {
    setPage(1);
  }, [search, filters, pageSize]);

  const toggleSort = useCallback((key: K) => {
    setSort((current) => {
      if (current?.key !== key) return { key, direction: "asc" };
      if (current.direction === "asc") return { key, direction: "desc" };
      return null;
    });
  }, []);

  const directionFor = useCallback(
    (key: K): SortDirection => (sort?.key === key ? sort.direction : null),
    [sort]
  );

  /* -- Selection ---------------------------------------------------------- */

  const toggleRow = useCallback((id: string) => {
    setSelectedIds((current) => {
      const next = new Set(current);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }, []);

  const pageIds = useMemo(() => paged.map(getRowId), [paged, getRowId]);

  const allOnPageSelected = pageIds.length > 0 && pageIds.every((id) => selectedIds.has(id));
  const someOnPageSelected = pageIds.some((id) => selectedIds.has(id)) && !allOnPageSelected;

  const toggleAllOnPage = useCallback(() => {
    setSelectedIds((current) => {
      const next = new Set(current);
      const everySelected = pageIds.every((id) => next.has(id));
      pageIds.forEach((id) => (everySelected ? next.delete(id) : next.add(id)));
      return next;
    });
  }, [pageIds]);

  const clearSelection = useCallback(() => setSelectedIds(new Set()), []);

  // Drop selections whose rows no longer exist after a refetch.
  useEffect(() => {
    const present = new Set(rows.map(getRowId));
    setSelectedIds((current) => {
      const next = new Set(Array.from(current).filter((id) => present.has(id)));
      return next.size === current.size ? current : next;
    });
  }, [rows, getRowId]);

  const selectedRows = useMemo(
    () => rows.filter((row) => selectedIds.has(getRowId(row))),
    [rows, selectedIds, getRowId]
  );

  const setFilter = useCallback((key: string, value: string) => {
    setFilters((current) => ({ ...current, [key]: value }));
  }, []);

  const resetFilters = useCallback(() => {
    setFilters({});
    setSearch("");
  }, []);

  const hasActiveFilters =
    search.trim().length > 0 || Object.values(filters).some((value) => value && value !== "all");

  return {
    // data
    rows: paged,
    allFilteredRows: sorted,
    totalCount: rows.length,
    filteredCount: sorted.length,

    // search & filters
    search,
    setSearch,
    filters,
    setFilter,
    resetFilters,
    hasActiveFilters,

    // sorting
    sort,
    toggleSort,
    directionFor,

    // pagination
    page: safePage,
    pageCount,
    pageSize,
    setPage,
    setPageSize,

    // selection
    selectedIds,
    selectedRows,
    selectedCount: selectedIds.size,
    toggleRow,
    toggleAllOnPage,
    clearSelection,
    allOnPageSelected,
    someOnPageSelected
  };
}

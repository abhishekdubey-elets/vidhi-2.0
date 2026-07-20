"use client";

import * as React from "react";
import { ChevronLeft, ChevronRight, ChevronsLeft, ChevronsRight } from "lucide-react";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Select } from "@/components/ui/input";
import { formatNumber } from "@/lib/format";

export function Pagination({
  page,
  pageCount,
  pageSize,
  filteredCount,
  totalCount,
  onPageChange,
  onPageSizeChange,
  pageSizeOptions = [10, 25, 50, 100],
  className
}: {
  page: number;
  pageCount: number;
  pageSize: number;
  filteredCount: number;
  /** Shown alongside the filtered count when a filter is narrowing results. */
  totalCount?: number;
  onPageChange: (page: number) => void;
  onPageSizeChange?: (size: number) => void;
  pageSizeOptions?: number[];
  className?: string;
}) {
  const first = filteredCount === 0 ? 0 : (page - 1) * pageSize + 1;
  const last = Math.min(page * pageSize, filteredCount);
  const narrowed = totalCount !== undefined && totalCount !== filteredCount;

  return (
    <div
      className={cn(
        "flex flex-col-reverse items-center justify-between gap-3 border-t border-border px-4 py-3 sm:flex-row",
        className
      )}
    >
      <p className="text-xs text-muted-foreground tabular">
        {filteredCount === 0 ? (
          "No results"
        ) : (
          <>
            <span className="font-medium text-foreground">
              {formatNumber(first)}–{formatNumber(last)}
            </span>{" "}
            of <span className="font-medium text-foreground">{formatNumber(filteredCount)}</span>
            {narrowed ? <span className="text-subtle-foreground"> (filtered from {formatNumber(totalCount)})</span> : null}
          </>
        )}
      </p>

      <div className="flex items-center gap-3">
        {onPageSizeChange ? (
          <label className="hidden items-center gap-2 text-xs text-muted-foreground sm:flex">
            Rows
            <Select
              value={pageSize}
              onChange={(event) => onPageSizeChange(Number(event.target.value))}
              className="h-7 w-[4.5rem] text-xs"
              aria-label="Rows per page"
            >
              {pageSizeOptions.map((option) => (
                <option key={option} value={option}>
                  {option}
                </option>
              ))}
            </Select>
          </label>
        ) : null}

        <div className="flex items-center gap-1">
          <Button
            variant="ghost"
            size="icon-sm"
            onClick={() => onPageChange(1)}
            disabled={page <= 1}
            aria-label="First page"
          >
            <ChevronsLeft />
          </Button>
          <Button
            variant="ghost"
            size="icon-sm"
            onClick={() => onPageChange(page - 1)}
            disabled={page <= 1}
            aria-label="Previous page"
          >
            <ChevronLeft />
          </Button>
          <span className="px-2 text-xs text-muted-foreground tabular">
            {page} / {pageCount}
          </span>
          <Button
            variant="ghost"
            size="icon-sm"
            onClick={() => onPageChange(page + 1)}
            disabled={page >= pageCount}
            aria-label="Next page"
          >
            <ChevronRight />
          </Button>
          <Button
            variant="ghost"
            size="icon-sm"
            onClick={() => onPageChange(pageCount)}
            disabled={page >= pageCount}
            aria-label="Last page"
          >
            <ChevronsRight />
          </Button>
        </div>
      </div>
    </div>
  );
}

/** Floating action bar shown while rows are selected. */
export function BulkActionBar({
  count,
  onClear,
  children,
  className
}: {
  count: number;
  onClear: () => void;
  children: React.ReactNode;
  className?: string;
}) {
  if (count === 0) return null;

  return (
    <div
      className={cn(
        "fixed bottom-6 left-1/2 z-40 -translate-x-1/2 animate-fade-up",
        "flex items-center gap-3 rounded-xl border border-border bg-overlay px-3 py-2.5 shadow-xl backdrop-blur",
        className
      )}
    >
      <span className="pl-1 text-xs font-medium tabular">
        {formatNumber(count)} selected
      </span>
      <span className="h-5 w-px bg-border" aria-hidden />
      <div className="flex items-center gap-1.5">{children}</div>
      <span className="h-5 w-px bg-border" aria-hidden />
      <Button variant="ghost" size="sm" onClick={onClear}>
        Clear
      </Button>
    </div>
  );
}

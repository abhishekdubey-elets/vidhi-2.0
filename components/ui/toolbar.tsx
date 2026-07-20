"use client";

import * as React from "react";
import { FilterX } from "lucide-react";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { SearchInput, Select } from "@/components/ui/input";

export type FilterOption = { value: string; label: string; count?: number };

/**
 * Search + filter row shared by every list screen. Filtering runs client-side
 * because no list endpoint accepts query parameters.
 */
export function Toolbar({
  search,
  onSearchChange,
  searchPlaceholder = "Search…",
  filters,
  onFilterChange,
  activeFilters,
  onReset,
  hasActiveFilters,
  children,
  className
}: {
  search: string;
  onSearchChange: (value: string) => void;
  searchPlaceholder?: string;
  filters?: { key: string; label: string; options: FilterOption[] }[];
  onFilterChange?: (key: string, value: string) => void;
  activeFilters?: Record<string, string>;
  onReset?: () => void;
  hasActiveFilters?: boolean;
  /** Trailing actions — export, create, view switches. */
  children?: React.ReactNode;
  className?: string;
}) {
  return (
    <div className={cn("flex flex-col gap-2.5 lg:flex-row lg:items-center", className)}>
      <div className="w-full lg:max-w-xs">
        <SearchInput
          value={search}
          onChange={(event) => onSearchChange(event.target.value)}
          onClear={() => onSearchChange("")}
          placeholder={searchPlaceholder}
          aria-label={searchPlaceholder}
        />
      </div>

      <div className="flex flex-wrap items-center gap-2">
        {filters?.map((filter) => (
          <Select
            key={filter.key}
            value={activeFilters?.[filter.key] ?? "all"}
            onChange={(event) => onFilterChange?.(filter.key, event.target.value)}
            aria-label={filter.label}
            className="h-9 w-auto min-w-[8.5rem] text-xs"
          >
            <option value="all">All {filter.label.toLowerCase()}</option>
            {filter.options.map((option) => (
              <option key={option.value} value={option.value}>
                {option.label}
                {option.count !== undefined ? ` (${option.count})` : ""}
              </option>
            ))}
          </Select>
        ))}

        {hasActiveFilters && onReset ? (
          <Button variant="ghost" size="sm" onClick={onReset}>
            <FilterX />
            Clear
          </Button>
        ) : null}
      </div>

      {children ? <div className="flex flex-wrap items-center gap-2 lg:ml-auto">{children}</div> : null}
    </div>
  );
}

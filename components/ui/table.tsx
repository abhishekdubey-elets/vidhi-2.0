import * as React from "react";
import { ArrowDown, ArrowUp, ChevronsUpDown } from "lucide-react";
import { cn } from "@/lib/utils";

/** Wraps the table so wide content scrolls inside the card, not the page. */
export function TableWrap({ className, ...props }: React.HTMLAttributes<HTMLDivElement>) {
  return <div className={cn("w-full overflow-x-auto", className)} {...props} />;
}

export function Table({ className, ...props }: React.TableHTMLAttributes<HTMLTableElement>) {
  return <table className={cn("w-full caption-bottom border-collapse text-sm", className)} {...props} />;
}

export function THead({ className, ...props }: React.HTMLAttributes<HTMLTableSectionElement>) {
  return (
    <thead
      className={cn("sticky top-0 z-10 bg-surface-2 [&_tr]:border-b [&_tr]:border-border", className)}
      {...props}
    />
  );
}

export function TBody({ className, ...props }: React.HTMLAttributes<HTMLTableSectionElement>) {
  return <tbody className={cn("[&_tr:last-child]:border-0", className)} {...props} />;
}

export function TR({
  className,
  selected,
  ...props
}: React.HTMLAttributes<HTMLTableRowElement> & { selected?: boolean }) {
  return (
    <tr
      data-selected={selected || undefined}
      className={cn(
        "border-b border-border transition-colors duration-100",
        "hover:bg-surface-2/70 data-[selected]:bg-primary/[0.07]",
        className
      )}
      {...props}
    />
  );
}

export function TH({ className, ...props }: React.ThHTMLAttributes<HTMLTableCellElement>) {
  return (
    <th
      className={cn(
        "h-10 whitespace-nowrap px-3 text-left align-middle",
        "text-2xs font-semibold uppercase tracking-wider text-subtle-foreground",
        className
      )}
      {...props}
    />
  );
}

export function TD({ className, ...props }: React.TdHTMLAttributes<HTMLTableCellElement>) {
  return <td className={cn("px-3 py-2.5 align-middle", className)} {...props} />;
}

export type SortDirection = "asc" | "desc" | null;

/** Header cell that toggles sorting; renders the active direction. */
export function SortableTH({
  label,
  direction,
  onSort,
  align = "left",
  className
}: {
  label: React.ReactNode;
  direction: SortDirection;
  onSort: () => void;
  align?: "left" | "right" | "center";
  className?: string;
}) {
  const Icon = direction === "asc" ? ArrowUp : direction === "desc" ? ArrowDown : ChevronsUpDown;

  return (
    <TH
      className={cn("p-0", className)}
      aria-sort={direction === "asc" ? "ascending" : direction === "desc" ? "descending" : "none"}
    >
      <button
        type="button"
        onClick={onSort}
        className={cn(
          "group inline-flex h-10 w-full items-center gap-1.5 px-3 transition-colors hover:text-foreground",
          align === "right" && "justify-end",
          align === "center" && "justify-center"
        )}
      >
        {label}
        <Icon
          className={cn(
            "size-3 transition-opacity",
            direction ? "text-primary opacity-100" : "opacity-0 group-hover:opacity-60"
          )}
          aria-hidden
        />
      </button>
    </TH>
  );
}

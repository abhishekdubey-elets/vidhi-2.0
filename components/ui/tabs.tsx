"use client";

import * as React from "react";
import * as TabsPrimitive from "@radix-ui/react-tabs";
import { cn } from "@/lib/utils";

export const Tabs = TabsPrimitive.Root;

/**
 * `underline` suits page-level section switching; `pill` suits compact,
 * in-card filters.
 */
export const TabsList = React.forwardRef<
  React.ElementRef<typeof TabsPrimitive.List>,
  React.ComponentPropsWithoutRef<typeof TabsPrimitive.List> & { variant?: "underline" | "pill" }
>(function TabsList({ className, variant = "underline", ...props }, ref) {
  return (
    <TabsPrimitive.List
      ref={ref}
      className={cn(
        "flex items-center gap-1 overflow-x-auto no-scrollbar",
        variant === "underline"
          ? "border-b border-border"
          : "rounded-lg border border-border bg-surface-2 p-1",
        className
      )}
      data-variant={variant}
      {...props}
    />
  );
});

export const TabsTrigger = React.forwardRef<
  React.ElementRef<typeof TabsPrimitive.Trigger>,
  React.ComponentPropsWithoutRef<typeof TabsPrimitive.Trigger> & {
    variant?: "underline" | "pill";
    count?: number;
  }
>(function TabsTrigger({ className, variant = "underline", count, children, ...props }, ref) {
  return (
    <TabsPrimitive.Trigger
      ref={ref}
      className={cn(
        "relative inline-flex shrink-0 items-center gap-2 whitespace-nowrap text-sm font-medium",
        "transition-colors duration-150 disabled:pointer-events-none disabled:opacity-50",
        "[&_svg]:size-4 [&_svg]:shrink-0",
        variant === "underline"
          ? [
              "-mb-px border-b-2 border-transparent px-3 py-2.5 text-muted-foreground",
              "hover:text-foreground",
              "data-[state=active]:border-primary data-[state=active]:text-foreground"
            ]
          : [
              "rounded-md px-3 py-1.5 text-muted-foreground",
              "hover:text-foreground",
              "data-[state=active]:bg-surface-1 data-[state=active]:text-foreground data-[state=active]:shadow-xs"
            ],
        className
      )}
      {...props}
    >
      {children}
      {count !== undefined ? (
        <span className="rounded-full bg-surface-3 px-1.5 py-0.5 text-2xs font-semibold tabular">
          {count}
        </span>
      ) : null}
    </TabsPrimitive.Trigger>
  );
});

export const TabsContent = React.forwardRef<
  React.ElementRef<typeof TabsPrimitive.Content>,
  React.ComponentPropsWithoutRef<typeof TabsPrimitive.Content>
>(function TabsContent({ className, ...props }, ref) {
  return (
    <TabsPrimitive.Content
      ref={ref}
      className={cn("outline-none data-[state=active]:animate-fade-in", className)}
      {...props}
    />
  );
});

/**
 * Standalone segmented control for view switching that is not tab-shaped
 * (chart ranges, list/grid toggles).
 */
export function Segmented<T extends string>({
  value,
  onChange,
  options,
  size = "md",
  className,
  ariaLabel
}: {
  value: T;
  onChange: (value: T) => void;
  options: { value: T; label: React.ReactNode; icon?: React.ElementType }[];
  size?: "sm" | "md";
  className?: string;
  ariaLabel?: string;
}) {
  return (
    <div
      role="radiogroup"
      aria-label={ariaLabel}
      className={cn(
        "inline-flex items-center gap-0.5 rounded-lg border border-border bg-surface-2 p-0.5",
        className
      )}
    >
      {options.map((option) => {
        const active = option.value === value;
        const Icon = option.icon;
        return (
          <button
            key={option.value}
            type="button"
            role="radio"
            aria-checked={active}
            onClick={() => onChange(option.value)}
            className={cn(
              "inline-flex items-center gap-1.5 whitespace-nowrap rounded-md font-medium transition-all duration-150",
              size === "sm" ? "h-6 px-2 text-2xs" : "h-7 px-2.5 text-xs",
              active
                ? "bg-surface-1 text-foreground shadow-xs"
                : "text-muted-foreground hover:text-foreground"
            )}
          >
            {Icon ? <Icon className={size === "sm" ? "size-3" : "size-3.5"} aria-hidden /> : null}
            {option.label}
          </button>
        );
      })}
    </div>
  );
}

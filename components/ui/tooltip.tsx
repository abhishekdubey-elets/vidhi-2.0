"use client";

import * as React from "react";
import { cn } from "@/lib/utils";

/**
 * Hover/focus tooltip.
 *
 * Hand-rolled rather than pulled from Radix because `@radix-ui/react-tooltip`
 * is not a dependency of this project and a tooltip does not justify one.
 * Shows on hover and on keyboard focus, and hides on Escape.
 */
export function Tooltip({
  content,
  side = "top",
  delay = 300,
  className,
  children
}: {
  content: React.ReactNode;
  side?: "top" | "bottom" | "left" | "right";
  delay?: number;
  className?: string;
  children: React.ReactNode;
}) {
  const [open, setOpen] = React.useState(false);
  const timerRef = React.useRef<number | undefined>(undefined);
  const id = React.useId();

  const show = React.useCallback(() => {
    window.clearTimeout(timerRef.current);
    timerRef.current = window.setTimeout(() => setOpen(true), delay);
  }, [delay]);

  const hide = React.useCallback(() => {
    window.clearTimeout(timerRef.current);
    setOpen(false);
  }, []);

  React.useEffect(() => () => window.clearTimeout(timerRef.current), []);

  React.useEffect(() => {
    if (!open) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") hide();
    };
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [open, hide]);

  if (!content) return <>{children}</>;

  const position = {
    top: "bottom-full left-1/2 -translate-x-1/2 mb-2",
    bottom: "top-full left-1/2 -translate-x-1/2 mt-2",
    left: "right-full top-1/2 -translate-y-1/2 mr-2",
    right: "left-full top-1/2 -translate-y-1/2 ml-2"
  }[side];

  return (
    <span
      className="relative inline-flex"
      onMouseEnter={show}
      onMouseLeave={hide}
      onFocusCapture={show}
      onBlurCapture={hide}
    >
      <span aria-describedby={open ? id : undefined} className="contents">
        {children}
      </span>
      {open ? (
        <span
          role="tooltip"
          id={id}
          className={cn(
            "pointer-events-none absolute z-50 w-max max-w-64 rounded-md border border-border",
            "bg-overlay px-2.5 py-1.5 text-xs font-medium leading-4 text-foreground shadow-lg",
            "animate-scale-in",
            position,
            className
          )}
        >
          {content}
        </span>
      ) : null}
    </span>
  );
}

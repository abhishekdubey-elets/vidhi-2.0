"use client";

import * as React from "react";
import { cn } from "@/lib/utils";

/**
 * Renders a keyboard shortcut. `mod` resolves to ⌘ on Apple platforms and Ctrl
 * elsewhere, resolved after mount so server and client markup agree.
 */
export function Kbd({
  keys,
  className
}: {
  keys: string | string[];
  className?: string;
}) {
  const [isApple, setIsApple] = React.useState(false);

  React.useEffect(() => {
    setIsApple(/Mac|iPhone|iPad|iPod/.test(navigator.platform ?? navigator.userAgent));
  }, []);

  const list = Array.isArray(keys) ? keys : [keys];

  const render = (key: string) => {
    const lower = key.toLowerCase();
    if (lower === "mod") return isApple ? "⌘" : "Ctrl";
    if (lower === "shift") return isApple ? "⇧" : "Shift";
    if (lower === "alt" || lower === "option") return isApple ? "⌥" : "Alt";
    if (lower === "enter") return "↵";
    if (lower === "esc" || lower === "escape") return "Esc";
    if (lower === "up") return "↑";
    if (lower === "down") return "↓";
    if (lower === "left") return "←";
    if (lower === "right") return "→";
    return key.length === 1 ? key.toUpperCase() : key;
  };

  return (
    <span className={cn("inline-flex items-center gap-0.5", className)}>
      {list.map((key, index) => (
        <kbd
          key={`${key}-${index}`}
          className={cn(
            "inline-flex h-5 min-w-5 items-center justify-center rounded border border-border",
            "bg-surface-2 px-1.5 font-sans text-2xs font-medium text-muted-foreground",
            "shadow-[inset_0_-1px_0_hsl(var(--border))]"
          )}
        >
          {render(key)}
        </kbd>
      ))}
    </span>
  );
}

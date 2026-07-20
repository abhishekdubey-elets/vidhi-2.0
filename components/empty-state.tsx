import * as React from "react";
import {
  AlertCircle,
  Construction,
  Database,
  Inbox,
  PlugZap,
  SearchX,
  ShieldAlert,
  WifiOff
} from "lucide-react";
import { cn } from "@/lib/utils";
import { Card } from "@/components/ui/card";

/**
 * Every "no data" surface in the product renders through here, so the reason a
 * screen is empty is always explicit: nothing created yet, a filter excluded
 * everything, auth failed, the backend is unreachable, or the capability is not
 * wired up yet. Fabricating sample data in place of any of these is never an
 * option.
 */
export type EmptyStateKind =
  | "empty"
  | "search"
  | "auth"
  | "error"
  | "offline"
  | "todo"
  | "integration";

const config: Record<EmptyStateKind, { icon: React.ElementType; tone: string }> = {
  empty: { icon: Database, tone: "text-primary bg-primary/10 border-primary/20" },
  search: { icon: SearchX, tone: "text-muted-foreground bg-surface-3 border-border" },
  auth: { icon: ShieldAlert, tone: "text-warning bg-warning/10 border-warning/20" },
  error: { icon: AlertCircle, tone: "text-danger bg-danger/10 border-danger/20" },
  offline: { icon: WifiOff, tone: "text-danger bg-danger/10 border-danger/20" },
  todo: { icon: Construction, tone: "text-warning bg-warning/10 border-warning/20" },
  integration: { icon: PlugZap, tone: "text-accent bg-accent/10 border-accent/20" }
};

export function EmptyState({
  title,
  description,
  kind = "empty",
  icon,
  action,
  secondaryAction,
  hint,
  compact = false,
  bordered = true,
  className
}: {
  title: string;
  description: string;
  kind?: EmptyStateKind;
  /** Overrides the icon implied by `kind`. */
  icon?: React.ElementType;
  action?: React.ReactNode;
  secondaryAction?: React.ReactNode;
  /** Small print under the actions — shortcuts, docs pointers, prerequisites. */
  hint?: React.ReactNode;
  compact?: boolean;
  bordered?: boolean;
  className?: string;
}) {
  const { icon: DefaultIcon, tone } = config[kind] ?? config.empty;
  const Icon = icon ?? DefaultIcon;

  const body = (
    <div
      className={cn(
        "flex flex-col items-center justify-center px-6 text-center animate-fade-up",
        compact ? "min-h-40 py-8" : "min-h-64 py-12"
      )}
    >
      <div className={cn("grid place-items-center rounded-xl border", tone, compact ? "size-10" : "size-12")}>
        <Icon className={compact ? "size-4" : "size-5"} aria-hidden />
      </div>
      <h3 className={cn("mt-4 font-semibold tracking-tight", compact ? "text-sm" : "text-base")}>{title}</h3>
      <p className="mx-auto mt-1.5 max-w-md text-sm leading-6 text-muted-foreground">{description}</p>
      {action || secondaryAction ? (
        <div className="mt-5 flex flex-wrap items-center justify-center gap-2">
          {action}
          {secondaryAction}
        </div>
      ) : null}
      {hint ? <div className="mt-4 text-xs text-subtle-foreground">{hint}</div> : null}
    </div>
  );

  if (!bordered) return <div className={className}>{body}</div>;
  return <Card className={cn("overflow-hidden", className)}>{body}</Card>;
}

/** Inline error banner for failures that do not blank the whole screen. */
export function ErrorBanner({
  title,
  description,
  action,
  className
}: {
  title: string;
  description?: string;
  action?: React.ReactNode;
  className?: string;
}) {
  return (
    <div
      role="alert"
      className={cn(
        "flex items-start gap-3 rounded-lg border border-danger/25 bg-danger/[0.07] p-3.5 animate-fade-in",
        className
      )}
    >
      <AlertCircle className="mt-0.5 size-4 shrink-0 text-danger" aria-hidden />
      <div className="min-w-0 flex-1">
        <p className="text-sm font-medium text-foreground">{title}</p>
        {description ? (
          <p className="mt-0.5 break-words text-xs leading-5 text-muted-foreground">{description}</p>
        ) : null}
      </div>
      {action ? <div className="shrink-0">{action}</div> : null}
    </div>
  );
}

/**
 * For capabilities whose backend does not exist yet. Deliberately states what
 * is missing instead of rendering a plausible-looking placeholder.
 */
export function NotWiredState({
  title,
  description,
  requirement,
  className
}: {
  title: string;
  description: string;
  /** The concrete backend work this screen is waiting on. */
  requirement: string;
  className?: string;
}) {
  return (
    <EmptyState
      kind="todo"
      title={title}
      description={description}
      className={className}
      hint={
        <span className="inline-flex items-center gap-1.5 rounded-md border border-border bg-surface-2 px-2.5 py-1.5 font-mono text-2xs">
          <Inbox className="size-3" aria-hidden />
          {requirement}
        </span>
      }
    />
  );
}

"use client";

import * as React from "react";
import { AlertTriangle, CheckCircle2, Info, Loader2, X, XCircle } from "lucide-react";
import { cn } from "@/lib/utils";

export type ToastVariant = "success" | "error" | "warning" | "info" | "loading";

export type Toast = {
  id: string;
  title: string;
  description?: string;
  variant: ToastVariant;
  /** ms before auto-dismiss; `loading` toasts never auto-dismiss. */
  duration?: number;
  action?: { label: string; onClick: () => void };
};

type ToastInput = Omit<Toast, "id" | "variant"> & { variant?: ToastVariant };

type ToastContextValue = {
  toast: (input: ToastInput) => string;
  success: (title: string, description?: string) => string;
  error: (title: string, description?: string) => string;
  warning: (title: string, description?: string) => string;
  info: (title: string, description?: string) => string;
  /** Returns an id that can be handed to `update` when the work resolves. */
  loading: (title: string, description?: string) => string;
  update: (id: string, input: ToastInput) => void;
  dismiss: (id: string) => void;
};

const ToastContext = React.createContext<ToastContextValue | null>(null);

export function useToast() {
  const context = React.useContext(ToastContext);
  if (!context) throw new Error("useToast must be used inside <ToastProvider>.");
  return context;
}

const DEFAULT_DURATION = 5000;
let counter = 0;

export function ToastProvider({ children }: { children: React.ReactNode }) {
  const [toasts, setToasts] = React.useState<Toast[]>([]);
  const timers = React.useRef(new Map<string, number>());

  const dismiss = React.useCallback((id: string) => {
    setToasts((current) => current.filter((item) => item.id !== id));
    const timer = timers.current.get(id);
    if (timer) {
      window.clearTimeout(timer);
      timers.current.delete(id);
    }
  }, []);

  const schedule = React.useCallback(
    (id: string, variant: ToastVariant, duration?: number) => {
      const existing = timers.current.get(id);
      if (existing) window.clearTimeout(existing);
      // A loading toast stays until the caller resolves it.
      if (variant === "loading") return;
      const timer = window.setTimeout(() => dismiss(id), duration ?? DEFAULT_DURATION);
      timers.current.set(id, timer);
    },
    [dismiss]
  );

  const toast = React.useCallback(
    (input: ToastInput) => {
      counter += 1;
      const id = `toast-${counter}`;
      const variant = input.variant ?? "info";
      setToasts((current) => {
        const next = [...current, { ...input, id, variant }];
        // Cap the stack, and clear timers for anything evicted so a dropped
        // toast cannot fire a dismiss for an id that is no longer mounted.
        const evicted = next.slice(0, Math.max(0, next.length - 4));
        evicted.forEach((item) => {
          const timer = timers.current.get(item.id);
          if (timer) {
            window.clearTimeout(timer);
            timers.current.delete(item.id);
          }
        });
        return next.slice(-4);
      });
      schedule(id, variant, input.duration);
      return id;
    },
    [schedule]
  );

  const update = React.useCallback(
    (id: string, input: ToastInput) => {
      const variant = input.variant ?? "info";
      setToasts((current) =>
        current.map((item) => (item.id === id ? { ...item, ...input, id, variant } : item))
      );
      schedule(id, variant, input.duration);
    },
    [schedule]
  );

  React.useEffect(() => {
    const pending = timers.current;
    return () => pending.forEach((timer) => window.clearTimeout(timer));
  }, []);

  const value = React.useMemo<ToastContextValue>(
    () => ({
      toast,
      update,
      dismiss,
      success: (title, description) => toast({ title, description, variant: "success" }),
      error: (title, description) => toast({ title, description, variant: "error", duration: 8000 }),
      warning: (title, description) => toast({ title, description, variant: "warning" }),
      info: (title, description) => toast({ title, description, variant: "info" }),
      loading: (title, description) => toast({ title, description, variant: "loading" })
    }),
    [toast, update, dismiss]
  );

  return (
    <ToastContext.Provider value={value}>
      {children}
      <ToastViewport toasts={toasts} onDismiss={dismiss} />
    </ToastContext.Provider>
  );
}

const variantConfig: Record<ToastVariant, { icon: React.ElementType; className: string }> = {
  success: { icon: CheckCircle2, className: "text-success" },
  error: { icon: XCircle, className: "text-danger" },
  warning: { icon: AlertTriangle, className: "text-warning" },
  info: { icon: Info, className: "text-info" },
  loading: { icon: Loader2, className: "text-primary animate-spin" }
};

function ToastViewport({ toasts, onDismiss }: { toasts: Toast[]; onDismiss: (id: string) => void }) {
  return (
    <div
      // `polite` so a background success never interrupts a screen reader.
      aria-live="polite"
      aria-atomic="false"
      className="pointer-events-none fixed bottom-4 right-4 z-[100] flex w-[calc(100vw-2rem)] max-w-sm flex-col gap-2.5"
    >
      {toasts.map((item) => {
        const { icon: Icon, className } = variantConfig[item.variant];
        return (
          <div
            key={item.id}
            role={item.variant === "error" ? "alert" : "status"}
            className={cn(
              "pointer-events-auto flex items-start gap-3 rounded-lg border border-border",
              "bg-overlay p-3.5 shadow-xl backdrop-blur",
              "animate-fade-up"
            )}
          >
            <Icon className={cn("mt-0.5 size-4 shrink-0", className)} aria-hidden />
            <div className="min-w-0 flex-1">
              <p className="text-sm font-medium leading-5 text-foreground">{item.title}</p>
              {item.description ? (
                <p className="mt-0.5 break-words text-xs leading-5 text-muted-foreground">
                  {item.description}
                </p>
              ) : null}
              {item.action ? (
                <button
                  type="button"
                  onClick={() => {
                    item.action?.onClick();
                    onDismiss(item.id);
                  }}
                  className="mt-2 text-xs font-medium text-primary transition hover:underline"
                >
                  {item.action.label}
                </button>
              ) : null}
            </div>
            <button
              type="button"
              onClick={() => onDismiss(item.id)}
              aria-label="Dismiss notification"
              className="grid size-6 shrink-0 place-items-center rounded text-muted-foreground transition hover:bg-surface-3 hover:text-foreground"
            >
              <X className="size-3.5" />
            </button>
          </div>
        );
      })}
    </div>
  );
}

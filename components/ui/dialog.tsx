"use client";

import * as React from "react";
import * as DialogPrimitive from "@radix-ui/react-dialog";
import { X } from "lucide-react";
import { cn } from "@/lib/utils";

export const Dialog = DialogPrimitive.Root;
export const DialogTrigger = DialogPrimitive.Trigger;
export const DialogClose = DialogPrimitive.Close;

const overlayClasses = cn(
  "fixed inset-0 z-50 bg-black/55 backdrop-blur-sm",
  "data-[state=open]:animate-fade-in data-[state=closed]:animate-fade-in data-[state=closed]:direction-reverse"
);

const sizeClasses = {
  sm: "max-w-sm",
  md: "max-w-lg",
  lg: "max-w-2xl",
  xl: "max-w-4xl"
} as const;

/**
 * Placement and entry animation are chosen together on purpose.
 *
 * A filled animation's final `transform` wins over Tailwind's translate
 * utilities, so the keyframes have to carry the same translate the placement
 * relies on. Pairing them here means a caller cannot override one without the
 * other and knock the panel off centre.
 */
const positionClasses = {
  center: "left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 data-[state=open]:animate-dialog-in",
  top: "left-1/2 top-[12vh] -translate-x-1/2 data-[state=open]:animate-dialog-in-top"
} as const;

/** Modal panel. Radix handles focus trapping, scroll lock and Escape. */
export const DialogContent = React.forwardRef<
  React.ElementRef<typeof DialogPrimitive.Content>,
  React.ComponentPropsWithoutRef<typeof DialogPrimitive.Content> & {
    size?: keyof typeof sizeClasses;
    /** `top` pins the panel near the top of the viewport, as a palette wants. */
    position?: keyof typeof positionClasses;
    hideClose?: boolean;
  }
>(function DialogContent(
  { className, children, size = "md", position = "center", hideClose, ...props },
  ref
) {
  return (
    <DialogPrimitive.Portal>
      <DialogPrimitive.Overlay className={overlayClasses} />
      <DialogPrimitive.Content
        ref={ref}
        className={cn(
          "fixed z-50 w-[calc(100vw-2rem)]",
          "rounded-xl border border-border bg-surface-1 shadow-xl",
          "max-h-[calc(100vh-4rem)] overflow-y-auto",
          positionClasses[position],
          sizeClasses[size],
          className
        )}
        {...props}
      >
        {children}
        {!hideClose ? (
          <DialogPrimitive.Close
            aria-label="Close dialog"
            className="absolute right-3.5 top-3.5 grid size-7 place-items-center rounded-md text-muted-foreground transition hover:bg-surface-3 hover:text-foreground"
          >
            <X className="size-4" />
          </DialogPrimitive.Close>
        ) : null}
      </DialogPrimitive.Content>
    </DialogPrimitive.Portal>
  );
});

/**
 * Right-hand drawer. Same Radix primitive as `DialogContent` — the difference
 * is purely positional, so focus management stays identical.
 */
export const DrawerContent = React.forwardRef<
  React.ElementRef<typeof DialogPrimitive.Content>,
  React.ComponentPropsWithoutRef<typeof DialogPrimitive.Content> & {
    side?: "right" | "left";
    width?: string;
  }
>(function DrawerContent({ className, children, side = "right", width = "max-w-xl", ...props }, ref) {
  return (
    <DialogPrimitive.Portal>
      <DialogPrimitive.Overlay className={overlayClasses} />
      <DialogPrimitive.Content
        ref={ref}
        className={cn(
          "fixed inset-y-0 z-50 flex w-full flex-col border-border bg-surface-1 shadow-xl",
          side === "right"
            ? "right-0 border-l data-[state=open]:animate-slide-in-right"
            : "left-0 border-r data-[state=open]:animate-slide-in-left",
          width,
          className
        )}
        {...props}
      >
        {children}
        <DialogPrimitive.Close
          aria-label="Close panel"
          className="absolute right-3.5 top-3.5 grid size-7 place-items-center rounded-md text-muted-foreground transition hover:bg-surface-3 hover:text-foreground"
        >
          <X className="size-4" />
        </DialogPrimitive.Close>
      </DialogPrimitive.Content>
    </DialogPrimitive.Portal>
  );
});

export function DialogHeader({ className, ...props }: React.HTMLAttributes<HTMLDivElement>) {
  return <div className={cn("space-y-1 border-b border-border px-5 py-4 pr-12", className)} {...props} />;
}

export const DialogTitle = React.forwardRef<
  React.ElementRef<typeof DialogPrimitive.Title>,
  React.ComponentPropsWithoutRef<typeof DialogPrimitive.Title>
>(function DialogTitle({ className, ...props }, ref) {
  return (
    <DialogPrimitive.Title
      ref={ref}
      className={cn("text-base font-semibold tracking-tight", className)}
      {...props}
    />
  );
});

export const DialogDescription = React.forwardRef<
  React.ElementRef<typeof DialogPrimitive.Description>,
  React.ComponentPropsWithoutRef<typeof DialogPrimitive.Description>
>(function DialogDescription({ className, ...props }, ref) {
  return (
    <DialogPrimitive.Description
      ref={ref}
      className={cn("text-xs leading-5 text-muted-foreground", className)}
      {...props}
    />
  );
});

export function DialogBody({ className, ...props }: React.HTMLAttributes<HTMLDivElement>) {
  return <div className={cn("flex-1 overflow-y-auto px-5 py-4", className)} {...props} />;
}

export function DialogFooter({ className, ...props }: React.HTMLAttributes<HTMLDivElement>) {
  return (
    <div
      className={cn(
        "flex flex-col-reverse gap-2 border-t border-border bg-surface-2/50 px-5 py-3.5 sm:flex-row sm:justify-end",
        className
      )}
      {...props}
    />
  );
}

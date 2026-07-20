import * as React from "react";
import { cva, type VariantProps } from "class-variance-authority";
import { cn } from "@/lib/utils";

const cardVariants = cva("rounded-lg text-foreground transition-shadow duration-200 ease-smooth", {
  variants: {
    variant: {
      default: "border border-border bg-surface-1 shadow-sm",
      elevated: "border border-border bg-surface-1 shadow-md",
      glass: "glass rounded-lg shadow-md",
      flat: "border border-border bg-surface-2",
      ghost: "border border-transparent bg-transparent"
    },
    /** Adds a lift on hover — only for cards that are themselves clickable. */
    interactive: {
      true: "cursor-pointer hover:border-border-strong hover:shadow-md",
      false: ""
    }
  },
  defaultVariants: { variant: "default", interactive: false }
});

export type CardProps = React.HTMLAttributes<HTMLDivElement> & VariantProps<typeof cardVariants>;

export const Card = React.forwardRef<HTMLDivElement, CardProps>(function Card(
  { className, variant, interactive, ...props },
  ref
) {
  return <div ref={ref} className={cn(cardVariants({ variant, interactive }), className)} {...props} />;
});

/** Header row. Lays title/description against optional trailing actions. */
export function CardHeader({
  className,
  action,
  children,
  ...props
}: React.HTMLAttributes<HTMLDivElement> & { action?: React.ReactNode }) {
  return (
    <div
      className={cn(
        "flex items-start justify-between gap-4 border-b border-border px-5 py-4",
        className
      )}
      {...props}
    >
      <div className="min-w-0 space-y-1">{children}</div>
      {action ? <div className="flex shrink-0 items-center gap-2">{action}</div> : null}
    </div>
  );
}

export function CardTitle({ className, ...props }: React.HTMLAttributes<HTMLHeadingElement>) {
  return <h3 className={cn("text-sm font-semibold tracking-tight", className)} {...props} />;
}

export function CardDescription({ className, ...props }: React.HTMLAttributes<HTMLParagraphElement>) {
  return <p className={cn("text-xs leading-5 text-muted-foreground", className)} {...props} />;
}

export function CardContent({ className, ...props }: React.HTMLAttributes<HTMLDivElement>) {
  return <div className={cn("p-5", className)} {...props} />;
}

export function CardFooter({ className, ...props }: React.HTMLAttributes<HTMLDivElement>) {
  return (
    <div
      className={cn(
        "flex items-center justify-between gap-3 border-t border-border bg-surface-2/50 px-5 py-3",
        className
      )}
      {...props}
    />
  );
}

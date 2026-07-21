"use client";

import * as React from "react";
import * as DropdownPrimitive from "@radix-ui/react-dropdown-menu";
import { Check, ChevronRight } from "lucide-react";
import { cn } from "@/lib/utils";

export const Dropdown = DropdownPrimitive.Root;
export const DropdownTrigger = DropdownPrimitive.Trigger;
export const DropdownGroup = DropdownPrimitive.Group;
export const DropdownSub = DropdownPrimitive.Sub;
export const DropdownRadioGroup = DropdownPrimitive.RadioGroup;

const contentClasses = cn(
  "z-50 min-w-48 overflow-hidden rounded-lg border border-border bg-overlay p-1 shadow-xl",
  "data-[state=open]:animate-scale-in",
  // Grow from whichever edge the menu is anchored to.
  "data-[side=bottom]:origin-top data-[side=top]:origin-bottom",
  "data-[side=left]:origin-right data-[side=right]:origin-left"
);

export const DropdownContent = React.forwardRef<
  React.ElementRef<typeof DropdownPrimitive.Content>,
  React.ComponentPropsWithoutRef<typeof DropdownPrimitive.Content>
>(function DropdownContent({ className, sideOffset = 6, ...props }, ref) {
  return (
    <DropdownPrimitive.Portal>
      <DropdownPrimitive.Content
        ref={ref}
        sideOffset={sideOffset}
        className={cn(contentClasses, className)}
        {...props}
      />
    </DropdownPrimitive.Portal>
  );
});

const itemClasses = cn(
  "relative flex cursor-pointer select-none items-center gap-2.5 rounded-md px-2.5 py-2",
  "text-sm text-muted-foreground outline-none transition-colors",
  "focus:bg-surface-3 focus:text-foreground data-[highlighted]:bg-surface-3 data-[highlighted]:text-foreground",
  "data-[disabled]:pointer-events-none data-[disabled]:opacity-50",
  "[&_svg]:size-4 [&_svg]:shrink-0"
);

export const DropdownItem = React.forwardRef<
  React.ElementRef<typeof DropdownPrimitive.Item>,
  React.ComponentPropsWithoutRef<typeof DropdownPrimitive.Item> & {
    /** Renders the item in the destructive tone. */
    destructive?: boolean;
    shortcut?: React.ReactNode;
  }
>(function DropdownItem({ className, destructive, shortcut, children, ...props }, ref) {
  return (
    <DropdownPrimitive.Item
      ref={ref}
      className={cn(
        itemClasses,
        destructive && "text-danger focus:bg-danger/10 focus:text-danger data-[highlighted]:bg-danger/10 data-[highlighted]:text-danger",
        className
      )}
      {...props}
    >
      {/* When `asChild` is set, Radix's Slot requires a *single* element child.
          Rendering `{children}{null}` here produced two children (the second
          being the falsy shortcut), which Slot rejects. So emit exactly the
          child unless there is a real shortcut to append. */}
      {shortcut ? (
        <>
          {children}
          <span className="ml-auto pl-4">{shortcut}</span>
        </>
      ) : (
        children
      )}
    </DropdownPrimitive.Item>
  );
});

export const DropdownCheckboxItem = React.forwardRef<
  React.ElementRef<typeof DropdownPrimitive.CheckboxItem>,
  React.ComponentPropsWithoutRef<typeof DropdownPrimitive.CheckboxItem>
>(function DropdownCheckboxItem({ className, children, ...props }, ref) {
  return (
    <DropdownPrimitive.CheckboxItem ref={ref} className={cn(itemClasses, "pr-8", className)} {...props}>
      {children}
      <span className="absolute right-2.5 grid place-items-center">
        <DropdownPrimitive.ItemIndicator>
          <Check className="size-3.5 text-primary" />
        </DropdownPrimitive.ItemIndicator>
      </span>
    </DropdownPrimitive.CheckboxItem>
  );
});

export const DropdownRadioItem = React.forwardRef<
  React.ElementRef<typeof DropdownPrimitive.RadioItem>,
  React.ComponentPropsWithoutRef<typeof DropdownPrimitive.RadioItem>
>(function DropdownRadioItem({ className, children, ...props }, ref) {
  return (
    <DropdownPrimitive.RadioItem ref={ref} className={cn(itemClasses, "pr-8", className)} {...props}>
      {children}
      <span className="absolute right-2.5 grid place-items-center">
        <DropdownPrimitive.ItemIndicator>
          <Check className="size-3.5 text-primary" />
        </DropdownPrimitive.ItemIndicator>
      </span>
    </DropdownPrimitive.RadioItem>
  );
});

export const DropdownSubTrigger = React.forwardRef<
  React.ElementRef<typeof DropdownPrimitive.SubTrigger>,
  React.ComponentPropsWithoutRef<typeof DropdownPrimitive.SubTrigger>
>(function DropdownSubTrigger({ className, children, ...props }, ref) {
  return (
    <DropdownPrimitive.SubTrigger ref={ref} className={cn(itemClasses, className)} {...props}>
      {children}
      <ChevronRight className="ml-auto size-3.5" />
    </DropdownPrimitive.SubTrigger>
  );
});

export const DropdownSubContent = React.forwardRef<
  React.ElementRef<typeof DropdownPrimitive.SubContent>,
  React.ComponentPropsWithoutRef<typeof DropdownPrimitive.SubContent>
>(function DropdownSubContent({ className, ...props }, ref) {
  return (
    <DropdownPrimitive.Portal>
      <DropdownPrimitive.SubContent ref={ref} className={cn(contentClasses, className)} {...props} />
    </DropdownPrimitive.Portal>
  );
});

export function DropdownLabel({
  className,
  ...props
}: React.ComponentPropsWithoutRef<typeof DropdownPrimitive.Label>) {
  return (
    <DropdownPrimitive.Label
      className={cn("px-2.5 py-1.5 text-2xs font-semibold uppercase tracking-wider text-subtle-foreground", className)}
      {...props}
    />
  );
}

export function DropdownSeparator({
  className,
  ...props
}: React.ComponentPropsWithoutRef<typeof DropdownPrimitive.Separator>) {
  return <DropdownPrimitive.Separator className={cn("-mx-1 my-1 h-px bg-border", className)} {...props} />;
}

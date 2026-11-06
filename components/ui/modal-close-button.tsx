"use client";

import * as React from "react";
import { X } from "lucide-react";

import { cn } from "@/lib/utils";

/**
 * The one close control every modal uses: a filled muted circle with a quiet X.
 *
 * Dialogs that draw their own chrome (rather than the shadcn `DialogContent`)
 * import this so the control cannot drift into a bordered pill — the border was
 * the part that read as an unwanted stroke next to the modal's own edge.
 */
export const ModalCloseButton = React.forwardRef<
  HTMLButtonElement,
  React.ComponentPropsWithoutRef<"button"> & {
    /** Icon edge in pixels; the circle stays 32 whatever the glyph. */
    iconSize?: number;
  }
>(({ className, type = "button", iconSize = 16, ...props }, ref) => (
  <button
    ref={ref}
    type={type}
    className={cn(
      "inline-flex h-8 w-8 shrink-0 cursor-pointer items-center justify-center rounded-full bg-muted text-muted-foreground outline-none transition-[color,background-color,transform] duration-150 hover:bg-muted/80 hover:text-foreground focus-visible:ring-2 focus-visible:ring-foreground/15 active:scale-90 motion-reduce:transform-none",
      className,
    )}
    {...props}
  >
    <X size={iconSize} strokeWidth={2} aria-hidden="true" />
  </button>
));

ModalCloseButton.displayName = "ModalCloseButton";

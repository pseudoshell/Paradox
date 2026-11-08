"use client";

import { cn } from "@/lib/utils";

/**
 * A presentational switch for rows that are themselves the toggle: the row owns
 * the click, so this must not be a nested interactive control. It mirrors the
 * geometry and fill of `components/ui/switch`, which is the real control when
 * the switch is used on its own.
 */
export function SwitchPill({ checked }: { checked: boolean }) {
  return (
    <span
      aria-hidden="true"
      className={cn(
        "relative h-6 w-11 shrink-0 rounded-full transition-colors duration-fast ease-out",
        checked ? "bg-foreground" : "bg-foreground/[0.16]",
      )}
    >
      <span
        className={cn(
          "absolute left-0.5 top-0.5 h-5 w-5 rounded-full transition-transform duration-fast ease-out",
          checked ? "translate-x-5 bg-background" : "bg-white dark:bg-zinc-300",
        )}
      />
    </span>
  );
}

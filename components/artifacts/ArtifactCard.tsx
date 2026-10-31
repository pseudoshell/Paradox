"use client";

import type { ReactNode } from "react";
import { AlertCircle, ArrowUpRight, FileText } from "lucide-react";
import { cn } from "@/lib/utils";
import { DotmSquare15 } from "@/components/ui/dotm-square-15";

export type ArtifactCardState = "streaming" | "ready" | "unavailable";

/**
 * One card for every artifact a message produces. The document and the research
 * report differ in what they open and what their meta line says, not in how they
 * look, so the shape lives here and the callers keep the data.
 *
 * The card sizes to its own content rather than spanning the message, and the
 * title is the only part allowed to truncate when it grows past the column.
 */
export function ArtifactCard({
  title,
  meta,
  state,
  onOpen,
  ariaLabel,
  loaderLabel,
  className,
}: {
  title: string;
  meta: ReactNode;
  state: ArtifactCardState;
  onOpen: () => void;
  ariaLabel: string;
  loaderLabel: string;
  className?: string;
}) {
  const isUnavailable = state === "unavailable";

  return (
    <button
      type="button"
      onClick={onOpen}
      disabled={isUnavailable}
      aria-label={ariaLabel}
      className={cn(
        "my-5 inline-flex max-w-full cursor-pointer items-center gap-3 rounded-[9px] bg-foreground/[0.035] px-3.5 py-2.5 text-left",
        "transition-colors duration-150 hover:bg-foreground/[0.06] active:bg-foreground/[0.075]",
        "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
        "disabled:cursor-default disabled:opacity-60 disabled:hover:bg-foreground/[0.035]",
        className,
      )}
    >
      <span
        className={cn(
          "flex size-4 shrink-0 items-center justify-center text-muted-foreground",
          isUnavailable && "text-foreground/45",
        )}
      >
        {state === "streaming" ? (
          <DotmSquare15
            size={16}
            dotSize={2.5}
            cellPadding={2}
            speed={1.2}
            opacityBase={0.12}
            opacityMid={0.48}
            opacityPeak={1}
            animated
            ariaLabel={loaderLabel}
            className="text-zinc-600 dark:text-zinc-300"
          />
        ) : isUnavailable ? (
          <AlertCircle className="size-4" strokeWidth={1.8} />
        ) : (
          <FileText className="size-4" strokeWidth={1.7} />
        )}
      </span>

      <span className="min-w-0">
        <span className="block truncate text-[13px] font-medium leading-5 text-foreground">{title}</span>
        <span className="mt-0.5 flex min-w-0 items-center gap-1.5 text-[12px] leading-4 text-foreground/60">
          {meta}
        </span>
      </span>

      {!isUnavailable && (
        <ArrowUpRight className="size-4 shrink-0 text-muted-foreground" strokeWidth={1.8} />
      )}
    </button>
  );
}

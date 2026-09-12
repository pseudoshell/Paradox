"use client";

import { memo, useCallback, useMemo, useState } from "react";

import { MobileBottomSheet } from "@/components/ui/mobile-bottom-sheet";
import { useIsMobile } from "@/hooks/use-mobile";
import { useMobileBackDismiss } from "@/hooks/use-mobile-back-dismiss";
import { FaviconImage } from "./FaviconImage";
import {
  dedupeSources,
  getSourceDomain,
  SourceList,
  type AnswerSource,
} from "./SourceList";
import { useSourcesPanel } from "./SourcesPanelContext";
import { SourcesSheetHeader } from "./SourcesSheetHeader";

export type { AnswerSource } from "./SourceList";

export const AnswerSources = memo(({ sources }: { sources: AnswerSource[] }) => {
  const [isMobileOpen, setIsMobileOpen] = useState(false);
  const isMobile = useIsMobile();
  const { toggleSources } = useSourcesPanel();
  const cleanSources = useMemo(() => dedupeSources(sources), [sources]);

  const { runAfterHistoryDismiss } = useMobileBackDismiss({
    isOpen: isMobileOpen,
    isMobile,
    stateKey: "paradoxAnswerSources",
    entryPrefix: "answer-sources",
    onDismiss: () => setIsMobileOpen(false),
  });
  const dismissMobileSources = useCallback(() => {
    runAfterHistoryDismiss(() => setIsMobileOpen(false));
  }, [runAfterHistoryDismiss]);

  if (cleanSources.length === 0) return null;

  const previewSources = cleanSources.slice(0, 3);
  const title = `${cleanSources.length} ${cleanSources.length === 1 ? "source" : "sources"}`;

  const trigger = (
    <button
      type="button"
      onClick={() => {
        const isDesktop = window.matchMedia("(min-width: 768px)").matches;
        if (isDesktop) {
          toggleSources(cleanSources);
        } else {
          setIsMobileOpen(true);
        }
      }}
      className="inline-flex h-7 items-center gap-1.5 rounded-full border border-zinc-200/80 bg-zinc-100/70 hover:bg-zinc-200/80 dark:border-white/[0.08] dark:bg-white/[0.05] dark:hover:bg-white/[0.09] pl-1.5 pr-2.5 text-xs text-muted-foreground hover:text-foreground transition-[background-color,border-color,color] duration-150 cursor-pointer select-none"
      aria-label={`View ${title}`}
    >
      <span className="flex -space-x-1 items-center shrink-0">
        {previewSources.map((source, index) => (
          <span
            key={`${source.url}-${index}`}
            className="flex h-3.5 w-3.5 items-center justify-center overflow-hidden rounded-full ring-1 ring-background bg-zinc-200 dark:bg-zinc-800 shrink-0"
            style={{ zIndex: previewSources.length - index }}
          >
            <FaviconImage domain={getSourceDomain(source.url)} className="h-full w-full rounded-full object-cover" />
          </span>
        ))}
      </span>
      <span className="tabular-nums font-normal leading-none">{title}</span>
    </button>
  );

  return (
    <>
      {trigger}

      <MobileBottomSheet
        open={isMobileOpen}
        onOpenChange={open => { if (!open) dismissMobileSources(); }}
        title="Sources"
        description={`${title} checked for this answer`}
        className="h-[82dvh] min-h-[320px] md:hidden"
      >
        <SourcesSheetHeader
          description={`${title} checked for this answer`}
          onClose={dismissMobileSources}
        />
        <div className="min-h-0 flex-1 overflow-y-auto px-5 pb-5 pt-[72px] sidebar-scroll">
          <SourceList sources={cleanSources} />
        </div>
      </MobileBottomSheet>
    </>
  );
});

AnswerSources.displayName = "AnswerSources";

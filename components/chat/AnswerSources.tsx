"use client";

import { memo, useMemo } from "react";

import { FaviconImage } from "./FaviconImage";
import {
  dedupeSources,
  getSourceDomain,
  type AnswerSource,
} from "./SourceList";
import { useSourcePanel } from "./use-source-panel";

export type { AnswerSource } from "./SourceList";

export const AnswerSources = memo(({ sources }: { sources: AnswerSource[] }) => {
  const cleanSources = useMemo(() => dedupeSources(sources), [sources]);
  const sourcePanel = useSourcePanel({ context: 'answer', historyKey: 'answer' });

  if (cleanSources.length === 0) return null;

  const previewSources = cleanSources.slice(0, 3);
  const title = `${cleanSources.length} ${cleanSources.length === 1 ? "source" : "sources"}`;

  return (
    <>
      <button
        type="button"
        onClick={() => sourcePanel.open(cleanSources)}
        className="inline-flex h-8 items-center gap-2 rounded-full bg-zinc-200/70 pl-2.5 pr-3 text-xs font-medium text-foreground/75 transition-colors hover:bg-zinc-200/90 hover:text-foreground dark:bg-white/[0.075] dark:text-zinc-300 dark:hover:bg-white/[0.12] dark:hover:text-zinc-100 cursor-pointer select-none"
        aria-label={`View ${title}`}
      >
        <span className="flex -space-x-1 items-center shrink-0">
          {previewSources.map((source, index) => (
            <span
              key={`${source.url}-${index}`}
              className="flex h-4 w-4 items-center justify-center overflow-hidden rounded-full shrink-0"
              style={{ zIndex: previewSources.length - index }}
            >
              <FaviconImage domain={getSourceDomain(source.url)} className="h-full w-full rounded-full object-cover" />
            </span>
          ))}
        </span>
        <span>{title}</span>
      </button>
      {sourcePanel.drawer}
    </>
  );
});

AnswerSources.displayName = "AnswerSources";

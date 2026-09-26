"use client";

import { motion, useReducedMotion } from 'framer-motion';
import { Search, X } from 'lucide-react';
import { Input } from '@/components/ui/input';
import { MOTION_EASE_OUT } from '@/lib/motion';
import { cn } from '@/lib/utils';
import type { LibraryBrowserController } from './use-library-browser';
import type { LibraryFilter } from './types';

const FILTERS: { id: LibraryFilter; label: string }[] = [
  { id: 'all', label: 'All' },
  { id: 'image', label: 'Images' },
  { id: 'pdf', label: 'Documents' },
];

export function LibraryToolbar({ browser }: { browser: LibraryBrowserController }) {
  const { query, setQuery, typeFilter, setTypeFilter } = browser;
  const reduceMotion = Boolean(useReducedMotion());

  return (
    <div className="flex shrink-0 flex-col gap-3 border-b border-zinc-200/80 pb-3 dark:border-white/[0.08] sm:flex-row sm:items-center sm:justify-between">
      <div
        className="flex w-fit shrink-0 items-center gap-1 rounded-full border border-zinc-200 bg-zinc-100 p-1 dark:border-white/[0.08] dark:bg-white/[0.045]"
        role="tablist"
        aria-label="Filter files by type"
      >
        {FILTERS.map(filter => (
          <button
            key={filter.id}
            type="button"
            role="tab"
            aria-selected={typeFilter === filter.id}
            onClick={() => setTypeFilter(filter.id)}
            className={cn(
              'relative cursor-pointer select-none whitespace-nowrap rounded-full px-4 py-1.5 text-xs font-medium outline-none transition-colors focus-visible:ring-2 focus-visible:ring-foreground/15',
              typeFilter === filter.id
                ? 'text-zinc-900 dark:text-zinc-50'
                : 'text-zinc-500 hover:text-zinc-900 dark:text-zinc-500 dark:hover:text-zinc-200',
            )}
          >
            {typeFilter === filter.id && (
              <motion.span
                layoutId="library-tab-indicator"
                className="pointer-events-none absolute inset-0 rounded-full bg-white shadow-xs dark:bg-white/[0.1] dark:shadow-none"
                transition={reduceMotion ? { duration: 0 } : { duration: 0.2, ease: MOTION_EASE_OUT }}
              />
            )}
            <span className="relative z-10">{filter.label}</span>
          </button>
        ))}
      </div>

      <div className="flex w-full items-center gap-2 sm:w-auto">
        <div className="relative w-full sm:w-60">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-zinc-400 dark:text-zinc-600" />
          <Input
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="Search files..."
            aria-label="Search files"
            className="h-9 rounded-full border-zinc-200/80 bg-white/70 pl-9 pr-8 text-xs shadow-none focus-visible:border-zinc-300 focus-visible:ring-2 focus-visible:ring-zinc-200/70 dark:border-white/[0.08] dark:bg-white/[0.025] dark:focus-visible:border-white/[0.15] dark:focus-visible:ring-white/[0.06]"
          />
          {query && (
            <button
              type="button"
              onClick={() => setQuery('')}
              aria-label="Clear search"
              className="absolute right-3 top-1/2 -translate-y-1/2 text-zinc-400 hover:text-zinc-600 dark:text-zinc-500 dark:hover:text-zinc-300 transition-colors cursor-pointer"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          )}
        </div>
      </div>
    </div>
  );
}

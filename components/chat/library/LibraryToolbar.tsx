"use client";

import { SearchField } from '@/components/ui/search-field';
import { SegmentedTabs, type SegmentedTab } from '@/components/ui/segmented-tabs';
import type { LibraryBrowserController } from './use-library-browser';
import type { LibraryFilter } from './types';

const FILTERS: SegmentedTab<LibraryFilter>[] = [
  { id: 'all', label: 'All' },
  { id: 'image', label: 'Images' },
  { id: 'pdf', label: 'Documents' },
];

export function LibraryToolbar({ browser }: { browser: LibraryBrowserController }) {
  const { query, setQuery, typeFilter, setTypeFilter } = browser;

  return (
    <div className="flex shrink-0 flex-col gap-3 border-b border-zinc-200/80 pb-3 dark:border-white/[0.08] sm:flex-row sm:items-center sm:justify-between">
      <SegmentedTabs
        tabs={FILTERS}
        activeTab={typeFilter}
        onChange={setTypeFilter}
        ariaLabel="Filter files by type"
        layoutId="library-tab-indicator"
      />
      <div className="flex w-full items-center gap-2 sm:w-auto">
        <SearchField value={query} onChange={setQuery} placeholder="Search files..." />
      </div>
    </div>
  );
}

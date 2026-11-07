"use client";

import { Plus, Puzzle, Wrench } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { SearchField } from '@/components/ui/search-field';
import { SegmentedTabs, type SegmentedTab } from '@/components/ui/segmented-tabs';

export function IntegrationsToolbar({
  activeTab,
  setActiveTab,
  searchQuery,
  setSearchQuery,
  onNewConnector,
}: {
  activeTab: 'skills' | 'connectors';
  setActiveTab: (tab: 'skills' | 'connectors') => void;
  searchQuery: string;
  setSearchQuery: (query: string) => void;
  onNewConnector?: () => void;
}) {
  const tabs: SegmentedTab<'skills' | 'connectors'>[] = [
    { id: 'connectors', label: 'Connectors', icon: Puzzle },
    { id: 'skills', label: 'All Tools', icon: Wrench },
  ];

  return (
    <div className="flex shrink-0 flex-col gap-3 border-b border-zinc-200/80 pb-3 dark:border-white/[0.08] sm:flex-row sm:items-center sm:justify-between">
      <SegmentedTabs
        tabs={tabs}
        activeTab={activeTab}
        onChange={setActiveTab}
        ariaLabel="Integration views"
        layoutId="integrations-tab-indicator"
      />

      <div className="flex w-full items-center gap-2 sm:w-auto">
        <SearchField
          value={searchQuery}
          onChange={setSearchQuery}
          placeholder={activeTab === 'skills' ? 'Search tools' : 'Search connectors'}
          ariaLabel={activeTab === 'skills' ? 'Search tools' : 'Search connectors'}
        />
        {onNewConnector && <Button
          onClick={onNewConnector}
          className="h-9 shrink-0 cursor-pointer gap-1.5 rounded-full border-0 bg-zinc-900 px-4 text-xs font-medium text-white shadow-none transition-colors hover:bg-zinc-700 dark:bg-zinc-100 dark:text-zinc-950 dark:hover:bg-white"
        >
          <Plus className="h-3.5 w-3.5" strokeWidth={2} />
          New Connector
        </Button>}
      </div>
    </div>
  );
}

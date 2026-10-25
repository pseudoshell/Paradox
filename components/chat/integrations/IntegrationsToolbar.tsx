"use client";

import { AnimatePresence, motion, useReducedMotion } from 'framer-motion';
import { Plus, Puzzle, Search, Wrench, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { MOTION_EASE_OUT } from '@/lib/motion';
import { cn } from '@/lib/utils';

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
  const reduceMotion = Boolean(useReducedMotion());

  const tabs = [
    {
      id: 'connectors' as const,
      label: 'Connectors',
      icon: Puzzle,
    },
    {
      id: 'skills' as const,
      label: 'All Tools',
      icon: Wrench,
    },
  ];

  return (
    <div className="flex shrink-0 flex-col gap-3 border-b border-zinc-200/80 pb-3 dark:border-white/[0.08] sm:flex-row sm:items-center sm:justify-between">
      <div
        className="flex w-fit shrink-0 items-center gap-1 rounded-full border border-zinc-200/80 bg-zinc-100/80 p-1 backdrop-blur-md dark:border-white/[0.08] dark:bg-white/[0.04]"
        role="tablist"
        aria-label="Integration views"
      >
        {tabs.map(tab => {
          const Icon = tab.icon;
          const isSelected = activeTab === tab.id;
          return (
            <motion.button
              key={tab.id}
              layout
              type="button"
              role="tab"
              aria-selected={isSelected}
              onClick={() => setActiveTab(tab.id)}
              className={cn(
                'relative flex items-center justify-center cursor-pointer select-none whitespace-nowrap rounded-full px-3.5 py-1.5 text-xs font-medium outline-none transition-colors duration-150 focus-visible:ring-2 focus-visible:ring-foreground/15',
                isSelected
                  ? 'text-zinc-950 dark:text-zinc-50'
                  : 'text-zinc-500 hover:text-zinc-800 dark:text-zinc-400 dark:hover:text-zinc-200',
              )}
              transition={reduceMotion ? { duration: 0 } : { type: 'spring', bounce: 0.15, duration: 0.3 }}
            >
              {isSelected && (
                <motion.span
                  layoutId="integrations-tab-indicator"
                  className="pointer-events-none absolute inset-0 rounded-full bg-white shadow-[0_1px_3px_rgba(0,0,0,0.08),0_1px_2px_rgba(0,0,0,0.04)] dark:bg-white/[0.12] dark:shadow-[0_2px_8px_rgba(0,0,0,0.35)] dark:border dark:border-white/[0.12]"
                  transition={reduceMotion ? { duration: 0 } : { type: 'spring', bounce: 0.15, duration: 0.3 }}
                />
              )}
              <span className="relative z-10 flex items-center">
                <AnimatePresence initial={false}>
                  {isSelected && (
                    <motion.span
                      key={`icon-${tab.id}`}
                      initial={reduceMotion ? false : { opacity: 0, width: 0, scale: 0.6 }}
                      animate={{ opacity: 1, width: 'auto', scale: 1 }}
                      exit={{ opacity: 0, width: 0, scale: 0.6 }}
                      transition={{ duration: 0.18, ease: MOTION_EASE_OUT }}
                      className="inline-flex shrink-0 items-center overflow-hidden"
                    >
                      <Icon
                        className="mr-1.5 h-3.5 w-3.5 shrink-0 text-zinc-900 dark:text-zinc-100"
                        strokeWidth={1.8}
                      />
                    </motion.span>
                  )}
                </AnimatePresence>
                <span>{tab.label}</span>
              </span>
            </motion.button>
          );
        })}
      </div>
      <div className="flex w-full items-center gap-2 sm:w-auto">
        <div className="relative flex h-9 w-full sm:w-60 items-center rounded-full border border-zinc-200/80 bg-zinc-100/70 pl-3.5 pr-3 shadow-none transition-[border-color,box-shadow,background-color] duration-200 hover:border-zinc-300 hover:bg-zinc-100 focus-within:border-blue-500/80 focus-within:bg-white focus-within:ring-2 focus-within:ring-blue-500/25 dark:border-transparent dark:bg-white/[0.05] dark:hover:bg-white/[0.08] dark:focus-within:border-blue-500/80 dark:focus-within:bg-transparent">
          <Search className="h-3.5 w-3.5 shrink-0 text-zinc-500 dark:text-zinc-400" />
          <input
            type="search"
            value={searchQuery}
            onChange={event => setSearchQuery(event.target.value)}
            placeholder={activeTab === 'skills' ? 'Search tools' : 'Search connectors'}
            aria-label={activeTab === 'skills' ? 'Search tools' : 'Search connectors'}
            className="min-w-0 flex-1 border-0 bg-transparent py-0 pl-2.5 pr-1 text-xs text-zinc-900 outline-none placeholder:text-zinc-400 focus:outline-none focus:ring-0 dark:text-zinc-100 dark:placeholder:text-zinc-500 [&::-webkit-search-cancel-button]:hidden"
          />
          {searchQuery && (
            <button
              type="button"
              onClick={() => setSearchQuery('')}
              aria-label="Clear search"
              className="ml-1 text-zinc-500 hover:text-zinc-700 dark:text-zinc-400 dark:hover:text-zinc-300 transition-colors cursor-pointer"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          )}
        </div>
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

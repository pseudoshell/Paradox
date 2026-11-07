"use client";

import { AnimatePresence, motion, useReducedMotion } from 'framer-motion';
import type { LucideIcon } from 'lucide-react';
import { MOTION_EASE_OUT } from '@/lib/motion';
import { cn } from '@/lib/utils';

export interface SegmentedTab<T extends string> {
  id: T;
  label: string;
  /** Drawn beside the label while the tab is selected. */
  icon?: LucideIcon;
}

interface SegmentedTabsProps<T extends string> {
  tabs: SegmentedTab<T>[];
  activeTab: T;
  onChange: (tab: T) => void;
  ariaLabel: string;
  /** Distinct per mounted control: the selected pill travels between tabs by this id. */
  layoutId: string;
}

/** The pill tab strip shared by the library and connector pages. */
export function SegmentedTabs<T extends string>({
  tabs,
  activeTab,
  onChange,
  ariaLabel,
  layoutId,
}: SegmentedTabsProps<T>) {
  const reduceMotion = Boolean(useReducedMotion());
  const indicatorTransition = reduceMotion
    ? { duration: 0 }
    : { type: 'spring' as const, bounce: 0.15, duration: 0.3 };

  return (
    <div
      className="flex w-fit shrink-0 items-center gap-1 rounded-full border border-zinc-200/80 bg-zinc-100/80 p-1 backdrop-blur-md dark:border-white/[0.08] dark:bg-white/[0.04]"
      role="tablist"
      aria-label={ariaLabel}
    >
      {tabs.map((tab) => {
        const Icon = tab.icon;
        const isSelected = activeTab === tab.id;
        return (
          <motion.button
            key={tab.id}
            layout
            type="button"
            role="tab"
            aria-selected={isSelected}
            onClick={() => onChange(tab.id)}
            className={cn(
              'relative flex cursor-pointer select-none items-center justify-center whitespace-nowrap rounded-full px-3.5 py-1.5 text-xs font-medium outline-none transition-colors duration-150 focus-visible:ring-2 focus-visible:ring-foreground/15',
              isSelected
                ? 'text-zinc-950 dark:text-zinc-50'
                : 'text-zinc-500 hover:text-zinc-800 dark:text-zinc-400 dark:hover:text-zinc-200',
            )}
            transition={indicatorTransition}
          >
            {isSelected && (
              <motion.span
                layoutId={layoutId}
                className="pointer-events-none absolute inset-0 rounded-full bg-white shadow-[0_1px_3px_rgba(0,0,0,0.08),0_1px_2px_rgba(0,0,0,0.04)] dark:border dark:border-white/[0.12] dark:bg-white/[0.12] dark:shadow-[0_2px_8px_rgba(0,0,0,0.35)]"
                transition={indicatorTransition}
              />
            )}
            <span className="relative z-10 flex items-center">
              {Icon && (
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
              )}
              <span>{tab.label}</span>
            </span>
          </motion.button>
        );
      })}
    </div>
  );
}

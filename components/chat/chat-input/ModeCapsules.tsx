"use client";

import { X } from 'lucide-react';
import { cn } from '@/lib/utils';
import { DeepResearchIcon, WebSearchIcon } from './icons';

export function ModeCapsules({
  searchEnabled,
  researchEnabled,
  toggleSearch,
  toggleResearch,
}: {
  searchEnabled: boolean;
  researchEnabled: boolean;
  searchHovered?: boolean;
  researchHovered?: boolean;
  setSearchHovered?: (hovered: boolean) => void;
  setResearchHovered?: (hovered: boolean) => void;
  toggleSearch?: (enabled: boolean) => void;
  toggleResearch?: (enabled: boolean) => void;
}) {
  return (
    <>
      {searchEnabled && (
        <button
          type="button"
          onClick={() => toggleSearch?.(false)}
          onMouseDown={event => event.preventDefault()}
          className={cn(
            'group/capsule flex items-center gap-1.5 px-3 h-8 rounded-full text-xs font-semibold select-none border shrink-0',
            'transition-[transform,background-color,border-color,box-shadow] duration-200 ease-out motion-reduce:transform-none shadow-[0_1px_2px_rgba(0,0,0,0.02)] active:scale-[0.93] active:duration-75',
            'bg-blue-500/5 hover:bg-blue-500/15 text-blue-600 dark:text-blue-400 border-blue-500/20 hover:border-blue-500/35 dark:border-blue-500/20 dark:hover:border-blue-500/35',
          )}
          title="Disable search mode"
        >
          <X className="w-4 h-4 text-blue-600 dark:text-blue-400 hidden group-hover/capsule:block" />
          <WebSearchIcon className="w-4 h-4 text-blue-600 dark:text-blue-400 block group-hover/capsule:hidden" />
          <span>Search</span>
        </button>
      )}
      {researchEnabled && (
        <button
          type="button"
          onClick={() => toggleResearch?.(false)}
          onMouseDown={event => event.preventDefault()}
          className={cn(
            'group/capsule flex items-center gap-1.5 px-3 h-8 rounded-full text-xs font-semibold select-none border shrink-0',
            'transition-[transform,background-color,border-color,box-shadow] duration-200 ease-out motion-reduce:transform-none shadow-[0_1px_2px_rgba(0,0,0,0.02)] active:scale-[0.93] active:duration-75',
            'bg-purple-500/5 hover:bg-purple-500/15 text-purple-600 dark:text-purple-400 border-purple-500/20 hover:border-purple-500/35 dark:border-purple-500/20 dark:hover:border-purple-500/35',
          )}
          title="Disable deep research mode"
        >
          <X className="w-4 h-4 text-purple-600 dark:text-purple-400 hidden group-hover/capsule:block" />
          <DeepResearchIcon className="w-4 h-4 text-purple-600 dark:text-purple-400 block group-hover/capsule:hidden" />
          <span>Deep Research</span>
        </button>
      )}
    </>
  );
}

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
            'group/capsule flex items-center gap-1.5 px-2.5 h-7 rounded-full text-[13px] font-medium select-none shrink-0',
            'transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
            'bg-foreground/[0.05] hover:bg-foreground/[0.08] text-foreground/70',
          )}
          title="Disable search mode"
        >
          <X className="size-3.5 hidden group-hover/capsule:block" />
          <WebSearchIcon className="size-3.5 block group-hover/capsule:hidden" />
          <span>Search</span>
        </button>
      )}
      {researchEnabled && (
        <button
          type="button"
          onClick={() => toggleResearch?.(false)}
          onMouseDown={event => event.preventDefault()}
          className={cn(
            'group/capsule flex items-center gap-1.5 px-2.5 h-7 rounded-full text-[13px] font-medium select-none shrink-0',
            'transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
            'bg-foreground/[0.05] hover:bg-foreground/[0.08] text-foreground/70',
          )}
          title="Disable deep research mode"
        >
          <X className="size-3.5 hidden group-hover/capsule:block" />
          <DeepResearchIcon className="size-3.5 block group-hover/capsule:hidden" />
          <span>Deep Research</span>
        </button>
      )}
    </>
  );
}

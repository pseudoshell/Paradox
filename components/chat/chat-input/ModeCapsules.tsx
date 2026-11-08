"use client";

import { X } from 'lucide-react';
import { cn } from '@/lib/utils';
import { DeepResearchIcon } from './icons';

export function ModeCapsules({
  researchEnabled,
  toggleResearch,
}: {
  researchEnabled: boolean;
  toggleResearch?: (enabled: boolean) => void;
}) {
  return (
    <>
      {researchEnabled && (
        <button
          type="button"
          onClick={() => toggleResearch?.(false)}
          onMouseDown={event => event.preventDefault()}
          className={cn(
            'group/capsule flex items-center gap-1.5 px-2.5 h-7 rounded-full text-[13px] font-medium select-none shrink-0',
            'transition-colors duration-150 outline-none',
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

"use client";

import { Check, Copy, Download } from 'lucide-react';
import { cn } from '@/lib/utils';

const ACTION_CLASS =
  'flex h-7 w-7 shrink-0 cursor-pointer select-none items-center justify-center rounded-md text-zinc-500 transition-all duration-150 hover:bg-zinc-500/[0.08] hover:text-zinc-900 active:scale-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-foreground/20 dark:text-zinc-400 dark:hover:bg-white/[0.08] dark:hover:text-white dark:active:scale-95';

export function TableActions({
  copied,
  onCopy,
  onDownload,
}: {
  copied: boolean;
  onCopy: () => void;
  onDownload: () => void;
}) {
  return (
    <div className="mb-1.5 flex items-center justify-end gap-0.5 pr-0.5">
      <button
        type="button"
        onClick={onDownload}
        className={ACTION_CLASS}
        title="Download as CSV"
        aria-label="Download as CSV"
      >
        <Download className="h-[15px] w-[15px]" strokeWidth={1.9} />
      </button>
      <button
        type="button"
        onClick={onCopy}
        className={cn(
          ACTION_CLASS,
          copied && 'text-emerald-600 hover:text-emerald-600 dark:text-emerald-400 dark:hover:text-emerald-300',
        )}
        title={copied ? 'Copied' : 'Copy table'}
        aria-label={copied ? 'Copied' : 'Copy table'}
        aria-live="polite"
      >
        {copied ? (
          <Check className="h-[15px] w-[15px] text-emerald-600 dark:text-emerald-400" strokeWidth={2.2} />
        ) : (
          <Copy className="h-[15px] w-[15px]" strokeWidth={1.9} />
        )}
      </button>
    </div>
  );
}

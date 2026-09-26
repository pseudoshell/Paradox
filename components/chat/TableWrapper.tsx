"use client";

import { useRef, useState, useCallback, memo, type ReactNode, useEffect } from 'react';
import { Download, Copy, Check, Table2 } from 'lucide-react';
import { tableToCSV, tableToTSV } from '@/utils/table';
import { cn } from '@/lib/utils';

interface TableWrapperProps {
  children: ReactNode;
  isStreaming: boolean;
  messageContent?: string;
}

const ACTION_CLASS =
  'flex h-7 w-7 shrink-0 cursor-pointer select-none items-center justify-center rounded-md text-zinc-500 transition-colors hover:bg-zinc-200/70 hover:text-zinc-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-foreground/15 dark:text-zinc-400 dark:hover:bg-white/[0.08] dark:hover:text-zinc-100';

export const TableWrapper = memo(function TableWrapper({
  children,
  isStreaming,
}: TableWrapperProps) {
  const tableRef = useRef<HTMLTableElement>(null);
  const copiedTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [copied, setCopied] = useState<boolean>(false);

  useEffect(() => {
    return () => {
      if (copiedTimerRef.current) clearTimeout(copiedTimerRef.current);
    };
  }, []);

  const flashCopied = useCallback(() => {
    setCopied(true);
    if (copiedTimerRef.current) clearTimeout(copiedTimerRef.current);
    copiedTimerRef.current = setTimeout(() => setCopied(false), 2000);
  }, []);

  const handleDownload = useCallback(() => {
    if (!tableRef.current) return;
    const csv = tableToCSV(tableRef.current);
    if (!csv) return;
    const blob = new Blob(['\uFEFF' + csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.setAttribute('href', url);
    const stamp = new Date().toISOString().slice(0, 16).split('-').join('').split(':').join('').split('T').join('');
    link.setAttribute('download', `table-${stamp}.csv`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  }, []);

  const handleCopy = useCallback(async () => {
    if (!tableRef.current) return;
    try {
      const table = tableRef.current;
      const tsvText = tableToTSV(table);
      const htmlText = table.outerHTML;

      const textBlob = new Blob([tsvText], { type: 'text/plain' });
      const htmlBlob = new Blob([htmlText], { type: 'text/html' });

      await navigator.clipboard.write([
        new ClipboardItem({
          'text/plain': textBlob,
          'text/html': htmlBlob,
        }),
      ]);

      flashCopied();
    } catch (err) {
      console.error('Failed to copy table: ', err);
      try {
        const tsvText = tableToTSV(tableRef.current);
        await navigator.clipboard.writeText(tsvText);
        flashCopied();
      } catch (fallbackErr) {
        console.error('Clipboard fallback failed: ', fallbackErr);
      }
    }
  }, [flashCopied]);

  return (
    <div data-not-typeset className="table-container my-3 max-w-full sm:my-4">
      <div className="overflow-hidden rounded-lg border border-zinc-200/70 bg-white dark:border-white/[0.08] dark:bg-[hsl(var(--surface-panel))]">
        {!isStreaming && (
          <div className="flex h-9 items-center justify-between border-b border-zinc-200/60 bg-zinc-50/70 py-0 pl-2.5 pr-1.5 dark:border-white/[0.06] dark:bg-white/[0.03]">
            <div className="flex min-w-0 select-none items-center gap-1.5">
              <Table2 aria-hidden="true" className="h-3.5 w-3.5 shrink-0 text-zinc-400 dark:text-zinc-500" strokeWidth={1.8} />
              <span className="text-[11px] font-medium leading-none text-zinc-500 dark:text-zinc-400">Table</span>
            </div>
            <div className="flex items-center gap-0.5">
              <button
                type="button"
                onClick={handleDownload}
                className={ACTION_CLASS}
                title="Download as CSV"
                aria-label="Download as CSV"
              >
                <Download className="h-3.5 w-3.5" />
              </button>
              <button
                type="button"
                onClick={handleCopy}
                className={cn(
                  ACTION_CLASS,
                  copied && 'text-emerald-600 hover:text-emerald-600 dark:text-emerald-400 dark:hover:text-emerald-300',
                )}
                title={copied ? 'Copied' : 'Copy table'}
                aria-label={copied ? 'Copied' : 'Copy table'}
                aria-live="polite"
              >
                {copied ? (
                  <Check className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400" />
                ) : (
                  <Copy className="h-3.5 w-3.5" />
                )}
              </button>
            </div>
          </div>
        )}
        <div
          className="overflow-x-auto custom-scrollbar"
          tabIndex={0}
          role="region"
          aria-label="Scrollable table"
        >
          <table
            ref={tableRef}
            className="answer-table-content w-full table-auto border-collapse text-sm"
          >
            {children}
          </table>
        </div>
      </div>
    </div>
  );
});

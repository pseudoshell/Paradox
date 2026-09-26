"use client";

import { useRef, useState, useCallback, memo, type ReactNode, useEffect } from 'react';
import { Download, Copy, Check } from 'lucide-react';
import { tableToCSV, tableToTSV } from '@/utils/table';
import { cn } from '@/lib/utils';

interface TableWrapperProps {
  children: ReactNode;
  isStreaming: boolean;
  messageContent?: string;
}

const ACTION_CLASS =
  'flex h-7 w-7 shrink-0 cursor-pointer select-none items-center justify-center rounded-md text-zinc-500 transition-all duration-150 hover:bg-zinc-500/[0.08] hover:text-zinc-900 active:scale-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-foreground/20 dark:text-zinc-400 dark:hover:bg-white/[0.08] dark:hover:text-white dark:active:scale-95';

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
      {!isStreaming && (
        <div className="mb-1.5 flex items-center justify-end gap-0.5 pr-0.5">
          <button
            type="button"
            onClick={handleDownload}
            className={ACTION_CLASS}
            title="Download as CSV"
            aria-label="Download as CSV"
          >
            <Download className="h-[15px] w-[15px]" strokeWidth={1.9} />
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
              <Check className="h-[15px] w-[15px] text-emerald-600 dark:text-emerald-400" strokeWidth={2.2} />
            ) : (
              <Copy className="h-[15px] w-[15px]" strokeWidth={1.9} />
            )}
          </button>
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
  );
});

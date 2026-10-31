"use client";

import { useCallback, useEffect, useRef, useState, type RefObject } from 'react';
import { tableToCSV, tableToTSV } from '@/utils/table';

const COPIED_FEEDBACK_MS = 2000;

function timestampSlug() {
  return new Date().toISOString().slice(0, 16).replace(/\D/g, '');
}

export function useTableActions(tableRef: RefObject<HTMLTableElement | null>) {
  const copiedTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    return () => {
      if (copiedTimerRef.current) clearTimeout(copiedTimerRef.current);
    };
  }, []);

  const flashCopied = useCallback(() => {
    setCopied(true);
    if (copiedTimerRef.current) clearTimeout(copiedTimerRef.current);
    copiedTimerRef.current = setTimeout(() => setCopied(false), COPIED_FEEDBACK_MS);
  }, []);

  const download = useCallback(() => {
    if (!tableRef.current) return;
    const csv = tableToCSV(tableRef.current);
    if (!csv) return;

    const blob = new Blob(['\uFEFF' + csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.setAttribute('href', url);
    link.setAttribute('download', `table-${timestampSlug()}.csv`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  }, [tableRef]);

  const copy = useCallback(async () => {
    const table = tableRef.current;
    if (!table) return;

    try {
      await navigator.clipboard.write([
        new ClipboardItem({
          'text/plain': new Blob([tableToTSV(table)], { type: 'text/plain' }),
          'text/html': new Blob([table.outerHTML], { type: 'text/html' }),
        }),
      ]);
      flashCopied();
    } catch (err) {
      console.error('Failed to copy table: ', err);
      try {
        await navigator.clipboard.writeText(tableToTSV(table));
        flashCopied();
      } catch (fallbackErr) {
        console.error('Clipboard fallback failed: ', fallbackErr);
      }
    }
  }, [tableRef, flashCopied]);

  return { copied, copy, download };
}

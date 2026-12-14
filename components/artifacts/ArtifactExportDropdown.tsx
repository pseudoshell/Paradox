"use client";

import { memo, useCallback, useMemo, useState } from 'react';
import { Download, FileCode, FileText, FileType, Loader2, Printer, X } from 'lucide-react';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { FloatingIconButton } from '@/components/ui/floating-icon-button';
import { MobileBottomSheet } from '@/components/ui/mobile-bottom-sheet';
import { useCustomToast } from '@/components/ui/custom-toast';
import { useIsMobile } from '@/hooks/use-mobile';
import { useMobileBackDismiss } from '@/hooks/use-mobile-back-dismiss';
import {
  exportToMarkdown,
  exportToDocx,
  exportToPdf,
  printArtifactDocument,
  type ExportDocumentData,
  type ExportFormat,
  type ExportSource,
} from '@/lib/export';
import { cn } from '@/lib/utils';

const exportItemClass =
  'group flex h-10 cursor-pointer items-center gap-2.5 rounded-xl px-2 text-[13px] text-zinc-800 outline-none transition-colors hover:bg-zinc-100/80 focus:bg-zinc-100/80 disabled:opacity-50 dark:text-zinc-100 dark:hover:bg-white/[0.06] dark:focus:bg-white/[0.06]';

const exportMetaClass =
  'shrink-0 rounded-md bg-zinc-100 px-1.5 py-0.5 font-mono text-[10px] leading-4 tabular-nums text-zinc-500 transition-colors group-hover:bg-zinc-200/70 group-hover:text-zinc-700 dark:bg-white/[0.06] dark:text-zinc-400 dark:group-hover:bg-white/[0.1] dark:group-hover:text-zinc-200';

interface ArtifactExportDropdownProps {
  title: string;
  markdown: string;
  sources?: ExportSource[];
  date?: string | number | Date;
  kind?: string;
  className?: string;
  align?: 'start' | 'center' | 'end';
  isMobile?: boolean;
}

export const ArtifactExportDropdown = memo(function ArtifactExportDropdown({
  title,
  markdown,
  sources = [],
  date,
  kind = 'deep-research-report',
  className,
  align = 'end',
  isMobile: isMobileProp,
}: ArtifactExportDropdownProps) {
  const isMobileDetected = useIsMobile();
  const isMobile = isMobileProp ?? isMobileDetected;
  const isResearchReport = kind === 'deep-research-report';
  const documentLabel = isResearchReport ? 'report' : 'document';

  const { showToast } = useCustomToast();
  const [exportingFormat, setExportingFormat] = useState<ExportFormat | null>(null);
  const [isMobileSheetOpen, setIsMobileSheetOpen] = useState(false);

  const { runAfterHistoryDismiss } = useMobileBackDismiss({
    isOpen: isMobileSheetOpen,
    isMobile,
    stateKey: 'paradoxArtifactExport',
    entryPrefix: 'artifact-export',
    onDismiss: () => setIsMobileSheetOpen(false),
  });

  const dismissMobileSheet = useCallback(() => {
    runAfterHistoryDismiss(() => setIsMobileSheetOpen(false));
  }, [runAfterHistoryDismiss]);

  const documentData: ExportDocumentData = useMemo(() => ({
    title,
    markdown,
    sources,
    date,
    kind,
  }), [title, markdown, sources, date, kind]);

  const handleExportMarkdown = useCallback(() => {
    try {
      exportToMarkdown(documentData);
      showToast({
        message: 'Downloaded as Markdown',
        type: 'success',
        mode: 'capsule',
      });
    } catch (error) {
      console.error('[Export] Markdown download error:', error);
      showToast({
        message: 'Failed to download Markdown',
        type: 'error',
        mode: 'capsule',
      });
    }
  }, [documentData, showToast]);

  const handleExportDocx = useCallback(async () => {
    if (exportingFormat) return;
    setExportingFormat('docx');
    try {
      await exportToDocx(documentData);
      showToast({
        message: 'Exported as Word (.docx)',
        type: 'success',
        mode: 'capsule',
      });
    } catch (error) {
      console.error('[Export] Word (.docx) export error:', error);
      showToast({
        message: 'Failed to export Word document',
        type: 'error',
        mode: 'capsule',
      });
    } finally {
      setExportingFormat(null);
    }
  }, [documentData, exportingFormat, showToast]);

  const handleExportPdf = useCallback(async () => {
    if (exportingFormat) return;

    // Client-side payload size guard to prevent excessive memory and network overhead
    const MAX_EXPORT_MARKDOWN_CHARS = 1_000_000;
    if ((markdown || '').length > MAX_EXPORT_MARKDOWN_CHARS) {
      showToast({
        message: 'Document is too large for vector PDF export (~1MB text limit). Please export as Word (.docx) or Print.',
        type: 'error',
        mode: 'capsule',
      });
      return;
    }

    setExportingFormat('pdf');
    try {
      await exportToPdf(documentData);
      showToast({
        message: 'Exported as PDF',
        type: 'success',
        mode: 'capsule',
      });
    } catch (error) {
      console.error('[Export] PDF export error:', error);
      showToast({
        message: 'Failed to export PDF',
        type: 'error',
        mode: 'capsule',
      });
    } finally {
      setExportingFormat(null);
    }
  }, [documentData, exportingFormat, markdown, showToast]);

  const handlePrint = useCallback(() => {
    try {
      printArtifactDocument(documentData);
    } catch (error) {
      console.error('[Export] Print document error:', error);
      showToast({
        message: 'Could not open print window',
        type: 'error',
        mode: 'capsule',
      });
    }
  }, [documentData, showToast]);

  const isExporting = exportingFormat !== null;

  if (isMobile) {
    return (
      <>
        <button
          type="button"
          onClick={() => setIsMobileSheetOpen(true)}
          disabled={isExporting}
          aria-label="Export document"
          title="Export options"
          className={cn(
            'inline-flex h-10 w-10 items-center justify-center text-muted-foreground transition-[background-color,color,transform] duration-150 hover:bg-foreground/[0.055] hover:text-foreground active:scale-[0.92] disabled:opacity-50 motion-reduce:transform-none',
            className,
          )}
        >
          {isExporting ? (
            <Loader2 className="h-4 w-4 animate-spin text-foreground" />
          ) : (
            <Download className="h-4 w-4" />
          )}
        </button>

        <MobileBottomSheet
          open={isMobileSheetOpen}
          onOpenChange={open => { if (!open) dismissMobileSheet(); }}
          title={isResearchReport ? 'Export Report' : 'Export Document'}
          description={`Download or print this ${documentLabel}`}
          className="md:hidden"
        >
          <div className="flex flex-col px-2 pb-6 pt-1">
            <div className="flex items-start justify-between gap-3 px-3 pt-1.5 pb-3">
              <div className="min-w-0 flex-1">
                <h2 className="text-base font-medium tracking-tight text-foreground">
                  {isResearchReport ? 'Export Report' : 'Export Document'}
                </h2>
                <p className="mt-0.5 text-xs font-normal text-muted-foreground">
                  Choose a format to download or print
                </p>
              </div>
              <FloatingIconButton onClick={dismissMobileSheet} aria-label="Close export options">
                <X className="h-4 w-4" />
              </FloatingIconButton>
            </div>

            <div className="space-y-0.5">
              <button
                type="button"
                onClick={() => {
                  dismissMobileSheet();
                  handleExportPdf();
                }}
                disabled={isExporting}
                className="group flex h-11 w-full cursor-pointer items-center justify-between rounded-xl px-3 text-[14px] text-foreground/90 transition-colors hover:bg-foreground/[0.055] active:bg-foreground/[0.08] active:scale-[0.98] disabled:opacity-50"
              >
                <div className="flex items-center gap-3 min-w-0">
                  {exportingFormat === 'pdf' ? (
                    <Loader2 className="h-4 w-4 animate-spin text-foreground shrink-0" />
                  ) : (
                    <FileText className="h-4 w-4 text-muted-foreground shrink-0 transition-colors group-hover:text-foreground" strokeWidth={1.75} />
                  )}
                  <span className="font-normal text-foreground truncate">PDF Document</span>
                </div>
                <span className="shrink-0 font-mono text-[11px] font-normal text-muted-foreground/60 transition-colors group-hover:text-muted-foreground">
                  {exportingFormat === 'pdf' ? 'Saving...' : '.pdf'}
                </span>
              </button>

              <button
                type="button"
                onClick={() => {
                  dismissMobileSheet();
                  handleExportDocx();
                }}
                disabled={isExporting}
                className="group flex h-11 w-full cursor-pointer items-center justify-between rounded-xl px-3 text-[14px] text-foreground/90 transition-colors hover:bg-foreground/[0.055] active:bg-foreground/[0.08] active:scale-[0.98] disabled:opacity-50"
              >
                <div className="flex items-center gap-3 min-w-0">
                  {exportingFormat === 'docx' ? (
                    <Loader2 className="h-4 w-4 animate-spin text-foreground shrink-0" />
                  ) : (
                    <FileType className="h-4 w-4 text-muted-foreground shrink-0 transition-colors group-hover:text-foreground" strokeWidth={1.75} />
                  )}
                  <span className="font-normal text-foreground truncate">Word Document</span>
                </div>
                <span className="shrink-0 font-mono text-[11px] font-normal text-muted-foreground/60 transition-colors group-hover:text-muted-foreground">
                  {exportingFormat === 'docx' ? 'Saving...' : '.docx'}
                </span>
              </button>

              <button
                type="button"
                onClick={() => {
                  dismissMobileSheet();
                  handleExportMarkdown();
                }}
                disabled={isExporting}
                className="group flex h-11 w-full cursor-pointer items-center justify-between rounded-xl px-3 text-[14px] text-foreground/90 transition-colors hover:bg-foreground/[0.055] active:bg-foreground/[0.08] active:scale-[0.98] disabled:opacity-50"
              >
                <div className="flex items-center gap-3 min-w-0">
                  <FileCode className="h-4 w-4 text-muted-foreground shrink-0 transition-colors group-hover:text-foreground" strokeWidth={1.75} />
                  <span className="font-normal text-foreground truncate">Markdown</span>
                </div>
                <span className="shrink-0 font-mono text-[11px] font-normal text-muted-foreground/60 transition-colors group-hover:text-muted-foreground">
                  .md
                </span>
              </button>

              <div className="my-1.5 mx-3 h-px bg-foreground/[0.06] dark:bg-white/[0.07]" />

              <button
                type="button"
                onClick={() => {
                  dismissMobileSheet();
                  handlePrint();
                }}
                disabled={isExporting}
                className="group flex h-11 w-full cursor-pointer items-center justify-between rounded-xl px-3 text-[14px] text-foreground/90 transition-colors hover:bg-foreground/[0.055] active:bg-foreground/[0.08] active:scale-[0.98] disabled:opacity-50"
              >
                <div className="flex items-center gap-3 min-w-0">
                  <Printer className="h-4 w-4 text-muted-foreground shrink-0 transition-colors group-hover:text-foreground" strokeWidth={1.75} />
                  <span className="font-normal text-foreground truncate">Print / Save as PDF</span>
                </div>

              </button>
            </div>
          </div>
        </MobileBottomSheet>
      </>
    );
  }

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <button
          type="button"
          disabled={isExporting}
          aria-label="Export document"
          title="Export options"
          className={cn(
            'inline-flex h-10 w-10 items-center justify-center text-muted-foreground transition-[background-color,color,transform] duration-150 hover:bg-foreground/[0.055] hover:text-foreground active:scale-[0.92] disabled:opacity-50 motion-reduce:transform-none',
            className,
          )}
        >
          {isExporting ? (
            <Loader2 className="h-4 w-4 animate-spin text-foreground" />
          ) : (
            <Download className="h-4 w-4" />
          )}
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent
        align={align}
        sideOffset={8}
        className="z-[80] w-[268px] rounded-2xl border-0 bg-white p-1.5 text-zinc-900 shadow-[0_16px_44px_-8px_rgba(0,0,0,0.18),0_3px_10px_rgba(0,0,0,0.06)] outline-none select-none dark:bg-[hsl(var(--surface-panel))] dark:text-zinc-100 dark:shadow-[0_20px_56px_-10px_rgba(0,0,0,0.72),0_3px_12px_rgba(0,0,0,0.45)]"
      >
        <div className="px-2.5 pb-2 pt-1.5">
          <p className="text-[11px] font-semibold uppercase leading-4 tracking-[0.08em] text-zinc-500 dark:text-zinc-400">
            Export
          </p>
          <p className="mt-0.5 truncate text-[12px] leading-4 text-zinc-700 dark:text-zinc-300" title={title}>
            {title}
          </p>
        </div>

        <DropdownMenuItem onClick={handleExportPdf} disabled={isExporting} className={exportItemClass}>
          {exportingFormat === 'pdf' ? (
              <Loader2 className="h-4 w-4 shrink-0 animate-spin text-foreground" />
            ) : (
              <FileText className="h-4 w-4 shrink-0 text-zinc-500 dark:text-zinc-400" strokeWidth={1.75} />
            )}
          <span className="min-w-0 flex-1 truncate">PDF document</span>
          <span className={exportMetaClass}>{exportingFormat === 'pdf' ? 'saving' : '.pdf'}</span>
        </DropdownMenuItem>

        <DropdownMenuItem onClick={handleExportDocx} disabled={isExporting} className={exportItemClass}>
          {exportingFormat === 'docx' ? (
              <Loader2 className="h-4 w-4 shrink-0 animate-spin text-foreground" />
            ) : (
              <FileType className="h-4 w-4 shrink-0 text-zinc-500 dark:text-zinc-400" strokeWidth={1.75} />
            )}
          <span className="min-w-0 flex-1 truncate">Word document</span>
          <span className={exportMetaClass}>{exportingFormat === 'docx' ? 'saving' : '.docx'}</span>
        </DropdownMenuItem>

        <DropdownMenuItem onClick={handleExportMarkdown} disabled={isExporting} className={exportItemClass}>
          <FileCode className="h-4 w-4 shrink-0 text-zinc-500 dark:text-zinc-400" strokeWidth={1.75} />
          <span className="min-w-0 flex-1 truncate">Markdown</span>
          <span className={exportMetaClass}>.md</span>
        </DropdownMenuItem>

        <DropdownMenuSeparator className="mx-1 my-1.5 h-px bg-zinc-200/70 dark:bg-white/[0.07]" />

        <DropdownMenuItem onClick={handlePrint} disabled={isExporting} className={exportItemClass}>
          <Printer className="h-4 w-4 shrink-0 text-zinc-500 dark:text-zinc-400" strokeWidth={1.75} />
          <span className="min-w-0 flex-1 truncate">Print or save as PDF</span>
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
});

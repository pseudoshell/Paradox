"use client";

import { Download, ExternalLink, FileText, Trash2 } from 'lucide-react';
import { motion } from 'framer-motion';
import type { LibraryFile } from '@/lib/library/ui-types';
import { useLibraryCardPayload } from './use-library-card-payload';

interface LibraryCardProps {
  file: LibraryFile;
  onDelete: (id: number | string, name: string) => void;
  onDownload: (data: string, name: string) => void;
  onJumpToChat: (chatId: string) => void;
  onOpenLightbox: (data: string) => void;
}

function formatDate(timestamp: number) {
  return new Date(timestamp).toLocaleDateString(undefined, {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  });
}

export function LibraryCard({
  file,
  onDelete,
  onDownload,
  onJumpToChat,
  onOpenLightbox,
}: LibraryCardProps) {
  const { cardRef, dataUrl, imgSrc } = useLibraryCardPayload(file);

  return (
    <motion.div
      className="group relative flex flex-col rounded-xl overflow-hidden border border-foreground/[0.06] bg-foreground/[0.015] dark:bg-foreground/[0.005] hover:bg-foreground/[0.03] dark:hover:bg-foreground/[0.01] hover:border-foreground/[0.12] transition-[background-color,border-color] duration-[var(--motion-duration-content)] ease-[var(--motion-ease-out)]"
      layoutId={`file-card-${file.id}`}
      ref={cardRef}
    >
      <div
        className="aspect-square relative w-full bg-foreground/[0.02] border-b border-foreground/[0.04] flex items-center justify-center cursor-zoom-in overflow-hidden"
        onClick={() => file.type === 'image' && imgSrc && onOpenLightbox(imgSrc)}
      >
        {file.type === 'image' ? (
          imgSrc ? (
            <img
              alt={file.name}
              className="absolute inset-0 w-full h-full object-cover transition-transform duration-[var(--motion-duration-panel)] ease-[var(--motion-ease-out)] group-hover:scale-105 motion-reduce:transform-none"
              src={imgSrc}
            />
          ) : (
            <div className="absolute inset-0 flex items-center justify-center bg-foreground/[0.02]">
              <div className="w-4 h-4 border-2 border-foreground/20 border-t-transparent rounded-full animate-spin" />
            </div>
          )
        ) : (
          <div className="flex flex-col items-center gap-2 text-muted-foreground opacity-30">
            <FileText className="w-8 h-8 stroke-[1.25] text-red-500" />
            <span className="text-[10px] font-semibold bg-foreground/[0.04] px-1.5 py-0.5 rounded border border-foreground/[0.04]">
              PDF
            </span>
          </div>
        )}

        <div className="absolute inset-0 bg-background/50 dark:bg-black/60 backdrop-blur-[2px] opacity-0 group-hover:opacity-100 transition-opacity duration-200 flex items-center justify-center gap-2 pointer-events-none group-hover:pointer-events-auto">
          <button
            className="p-2 rounded-lg bg-background/80 hover:bg-background text-foreground shadow-sm hover:scale-110 active:scale-95 transition-all duration-150 border border-border/50 disabled:opacity-40 disabled:hover:scale-100 cursor-pointer"
            disabled={!dataUrl && file.type === 'image'}
            onClick={(event) => {
              event.stopPropagation();
              if (dataUrl) onDownload(dataUrl, file.name);
            }}
            title="Download"
            type="button"
          >
            <Download className="w-4 h-4" />
          </button>
          {file.chatId && (
            <button
              className="p-2 rounded-lg bg-background/80 hover:bg-background text-foreground shadow-sm hover:scale-110 active:scale-95 transition-all duration-150 border border-border/50 cursor-pointer"
              onClick={(event) => {
                event.stopPropagation();
                onJumpToChat(file.chatId);
              }}
              title="Go to Chat"
              type="button"
            >
              <ExternalLink className="w-4 h-4" />
            </button>
          )}
          {file.id !== undefined && (
            <button
              className="p-2 rounded-lg bg-background/80 hover:bg-red-500 hover:text-white text-foreground shadow-sm hover:scale-110 active:scale-95 transition-all duration-150 border border-border/50 cursor-pointer"
              onClick={(event) => {
                event.stopPropagation();
                onDelete(file.id!, file.name);
              }}
              title="Delete"
              type="button"
            >
              <Trash2 className="w-4 h-4" />
            </button>
          )}
        </div>
      </div>

      <div className="p-3 flex flex-col justify-between gap-1 flex-1">
        <span
          className="text-xs font-medium text-foreground/90 truncate"
          title={file.name}
        >
          {file.name}
        </span>
        <span className="text-[10px] text-muted-foreground/60">
          {formatDate(file.createdAt)}
        </span>
      </div>
    </motion.div>
  );
}

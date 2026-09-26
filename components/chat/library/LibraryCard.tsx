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
      className="group relative flex flex-col rounded-xl overflow-hidden border border-zinc-200/80 bg-white/70 shadow-none transition-[background-color,border-color] duration-[var(--motion-duration-fast)] ease-[var(--motion-ease-out)] hover:border-zinc-300 hover:bg-white dark:border-white/[0.08] dark:bg-white/[0.025] dark:hover:border-white/[0.15] dark:hover:bg-white/[0.045]"
      layoutId={`file-card-${file.id}`}
      ref={cardRef}
    >
      <div
        className="aspect-square relative w-full bg-zinc-100/50 dark:bg-white/[0.02] border-b border-zinc-200/60 dark:border-white/[0.06] flex items-center justify-center cursor-zoom-in overflow-hidden"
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
            <div className="absolute inset-0 flex items-center justify-center bg-zinc-100/50 dark:bg-white/[0.02]">
              <div className="w-4 h-4 border-2 border-zinc-400/40 border-t-transparent rounded-full animate-spin dark:border-white/20 dark:border-t-transparent" />
            </div>
          )
        ) : (
          <div className="flex flex-col items-center gap-2 text-zinc-400 dark:text-zinc-500">
            <FileText className="w-8 h-8 stroke-[1.25] text-red-500" />
            <span className="text-[10px] font-semibold bg-zinc-100 dark:bg-white/[0.06] text-zinc-600 dark:text-zinc-300 px-1.5 py-0.5 rounded border border-zinc-200/80 dark:border-white/[0.08]">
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
          className="text-xs font-medium text-zinc-900 dark:text-zinc-100 truncate"
          title={file.name}
        >
          {file.name}
        </span>
        <span className="text-[10px] text-zinc-400 dark:text-zinc-500">
          {formatDate(file.createdAt)}
        </span>
      </div>
    </motion.div>
  );
}

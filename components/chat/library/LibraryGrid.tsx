"use client";

import { FolderOpen } from 'lucide-react';
import { AnimatePresence, motion } from 'framer-motion';
import type { LibraryActionsController } from './use-library-actions';
import type { LibraryBrowserController } from './use-library-browser';
import { LibraryCard } from './LibraryCard';

interface LibraryGridProps {
  browser: LibraryBrowserController;
  actions: LibraryActionsController;
}

export function LibraryGrid({ browser, actions }: LibraryGridProps) {
  const { files, hasMore, query, sentinelRef } = browser;

  return (
    <AnimatePresence mode="popLayout">
      {files === undefined ? (
        <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-4" aria-label="Loading library">
          {Array.from({ length: 8 }, (_, index) => (
            <div key={index} className="aspect-square animate-pulse rounded-xl bg-zinc-100 dark:bg-white/[0.04]" />
          ))}
        </div>
      ) : files.length === 0 ? (
        <motion.div
          initial={{ opacity: 0, y: 10 }}
          animate={{ opacity: 1, y: 0 }}
          exit={{ opacity: 0, y: 10 }}
          className="flex flex-col items-center justify-center rounded-lg border border-dashed border-zinc-200 bg-zinc-50/50 p-10 dark:border-white/[0.08] dark:bg-white/[0.015]"
        >
          <FolderOpen className="mb-3 h-8 w-8 text-zinc-400 dark:text-zinc-600" strokeWidth={1.5} />
          <p className="text-center text-xs font-medium text-zinc-700 dark:text-zinc-300">
            {query.trim() ? 'No files found matching your search.' : 'No files found'}
          </p>
          <p className="text-center text-[11px] text-zinc-400 dark:text-zinc-500 mt-1">
            {query.trim()
              ? 'Try modifying your search text or filters.'
              : 'Files shared in your chats will appear here.'}
          </p>
        </motion.div>
      ) : (
        <div className="flex flex-col gap-6">
          <motion.div
            layout
            className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-4"
          >
            {files.map((file) => (
              <LibraryCard
                key={file.id}
                file={file}
                onDownload={actions.download}
                onJumpToChat={actions.jumpToChat}
                onDelete={actions.requestDelete}
                onOpenLightbox={actions.openLightbox}
              />
            ))}
          </motion.div>
          {hasMore && (
            <div ref={sentinelRef} className="h-10 flex items-center justify-center mt-4">
              <div className="w-4 h-4 border-2 border-zinc-400/40 border-t-transparent rounded-full animate-spin dark:border-white/20 dark:border-t-transparent" />
            </div>
          )}
        </div>
      )}
    </AnimatePresence>
  );
}

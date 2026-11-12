"use client";

import { memo } from 'react';

/**
 * Shown while an opened chat's first page is in flight. Switching chats used
 * to blank the transcript for a beat and then pop the new conversation in;
 * holding the column's shape keeps the switch continuous.
 */
export const ConversationSkeleton = memo(function ConversationSkeleton() {
  return (
    <div
      className="space-y-6 pb-20 sm:pb-24 animate-pulse"
      aria-busy="true"
      aria-live="polite"
      aria-label="Loading conversation"
    >
      {[0, 1, 2].map((group) => (
        <div key={group} className="space-y-6">
          <div className="flex justify-end px-2 sm:px-4">
            <div className="h-9 w-2/5 rounded-2xl bg-zinc-200/70 dark:bg-zinc-700/40" />
          </div>
          <div className="px-2 sm:px-4 space-y-3">
            <div className="h-3.5 w-11/12 rounded-full bg-zinc-200/70 dark:bg-zinc-700/40" />
            <div className="h-3.5 w-10/12 rounded-full bg-zinc-200/60 dark:bg-zinc-700/30" />
            <div className="h-3.5 w-8/12 rounded-full bg-zinc-200/50 dark:bg-zinc-700/25" />
          </div>
        </div>
      ))}
    </div>
  );
});

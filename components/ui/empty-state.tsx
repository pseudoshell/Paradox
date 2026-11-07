"use client";

import type { LucideIcon } from 'lucide-react';
import { cn } from '@/lib/utils';

interface EmptyStateProps {
  icon: LucideIcon;
  title: string;
  description?: string;
  isLoading?: boolean;
  className?: string;
}

/** The borderless panel a list falls back to when it has nothing to show. */
export function EmptyState({ icon: Icon, title, description, isLoading, className }: EmptyStateProps) {
  return (
    <div
      className={cn(
        'flex flex-col items-center justify-center rounded-2xl bg-white/70 p-9 dark:bg-white/[0.02]',
        className,
      )}
    >
      <Icon
        className={cn('mb-3 h-9 w-9 text-zinc-400 dark:text-zinc-600', isLoading && 'animate-pulse')}
        strokeWidth={1.5}
      />
      <p className="text-center text-xs font-medium text-zinc-600 dark:text-zinc-300">{title}</p>
      {description && (
        <p className="mt-1 text-center text-[11px] text-zinc-500 dark:text-zinc-500">{description}</p>
      )}
    </div>
  );
}

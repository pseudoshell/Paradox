"use client";

import type { ComponentType } from 'react';
import { cn } from '@/lib/utils';

export function ProviderLogo({
  icon: Icon,
  variant = 'list',
  className,
}: {
  icon: ComponentType;
  variant?: 'list' | 'dialog';
  className?: string;
}) {
  return (
    <span
      aria-hidden="true"
      className={cn(
        'inline-flex shrink-0 items-center justify-center overflow-hidden [&>img]:block [&>img]:object-contain [&>svg]:block',
        variant === 'dialog'
          ? 'h-11 w-11 rounded-[14px] bg-zinc-100 text-zinc-700 [&>img]:h-6 [&>img]:w-6 [&>svg]:h-6 [&>svg]:w-6 dark:bg-white/[0.055] dark:text-zinc-200'
          : 'h-9 w-9 [&>img]:h-7 [&>img]:w-7 [&>svg]:h-7 [&>svg]:w-7',
        className,
      )}
    >
      <Icon />
    </span>
  );
}

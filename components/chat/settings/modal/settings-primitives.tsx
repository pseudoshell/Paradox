"use client";

import type { ComponentType, ReactNode } from 'react';
import { cn } from '@/lib/utils';

/**
 * The settings panes share one layout vocabulary: an inset group per section,
 * 44px rows, a micro section label, and a single content column that does not
 * stretch. Keeping the measurements here is what stops each tab from
 * reinventing its own row height, border and label style.
 */
export function SettingsStack({ children }: { children: ReactNode }) {
  return <div className="space-y-6">{children}</div>;
}

export function SettingsSection({
  children,
  title,
}: {
  children: ReactNode;
  title: string;
}) {
  return (
    <section>
      <h3 className="mb-2 text-[11px] font-semibold uppercase leading-4 tracking-[0.08em] text-foreground/60">
        {title}
      </h3>
      {children}
    </section>
  );
}

export function SettingsGroup({
  children,
  className,
}: {
  children: ReactNode;
  className?: string;
}) {
  return (
    <div
      className={cn(
        'divide-y divide-border/40 overflow-hidden rounded-xl bg-foreground/[0.03]',
        className,
      )}
    >
      {children}
    </div>
  );
}

export function SettingsRow({
  children,
  className,
  icon: Icon,
  label,
}: {
  children: ReactNode;
  className?: string;
  icon?: ComponentType<{ className?: string; strokeWidth?: number }>;
  label: string;
}) {
  return (
    <div className={cn('flex min-h-[44px] items-center justify-between gap-4 px-3', className)}>
      <span className="flex min-w-0 items-center gap-2 text-[13px] text-foreground">
        {Icon ? <Icon className="size-4 shrink-0 text-muted-foreground" strokeWidth={1.75} /> : null}
        {label}
      </span>
      <div className="flex shrink-0 items-center gap-2">{children}</div>
    </div>
  );
}

/**
 * The field every settings pane uses: a filled pill with no edge, so it reads
 * as the same control family as the pills and the dialog's own surface.
 */
export const settingsFieldClass =
  'h-9 rounded-full border border-transparent bg-foreground/[0.05] px-3.5 text-[13px] text-foreground outline-none '
  + 'transition-[background-color,border-color] duration-fast placeholder:text-foreground/40 '
  + 'hover:bg-foreground/[0.07] focus:bg-foreground/[0.08] '
  + 'focus:ring-0 focus:ring-offset-0 focus-visible:ring-0 focus-visible:ring-offset-0';

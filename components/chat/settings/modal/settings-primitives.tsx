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
      <h3 className="mb-2 text-[11px] font-semibold uppercase leading-4 tracking-[0.08em] text-muted-foreground/75">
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
        'divide-y divide-border/50 overflow-hidden rounded-[9px] bg-foreground/[0.03]',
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
        {Icon ? <Icon className="size-3.5 shrink-0 text-muted-foreground" strokeWidth={1.7} /> : null}
        {label}
      </span>
      <div className="flex shrink-0 items-center gap-2">{children}</div>
    </div>
  );
}

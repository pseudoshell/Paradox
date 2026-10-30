"use client";

import type { ComponentType, ReactNode } from 'react';
import { cn } from '@/lib/utils';

/**
 * Shared layout for every settings pane: one column, one rhythm, one surface
 * treatment. Keeping the measurements here is what stops each tab from
 * reinventing its own row height and border style.
 */
export function SettingsStack({ children }: { children: ReactNode }) {
  return <div className="max-w-[520px] space-y-7">{children}</div>;
}

export function SettingsSection({
  children,
  description,
  title,
}: {
  children: ReactNode;
  description?: string;
  title: string;
}) {
  return (
    <section>
      <h3 className="text-[13px] font-medium leading-5 text-foreground">{title}</h3>
      {description ? (
        <p className="mt-0.5 text-[12px] leading-5 text-muted-foreground">{description}</p>
      ) : null}
      <div className="mt-2.5">{children}</div>
    </section>
  );
}

export function SettingsCard({
  children,
  className,
}: {
  children: ReactNode;
  className?: string;
}) {
  return (
    <div
      className={cn(
        'divide-y divide-border/60 overflow-hidden rounded-xl border border-border/70 bg-foreground/[0.015]',
        className,
      )}
    >
      {children}
    </div>
  );
}

export function SettingsRow({
  children,
  hint,
  icon: Icon,
  label,
}: {
  children: ReactNode;
  hint?: string;
  icon?: ComponentType<{ className?: string; strokeWidth?: number }>;
  label: string;
}) {
  return (
    <div className="flex min-h-[46px] items-center justify-between gap-4 px-3.5 py-2.5">
      <div className="flex min-w-0 items-center gap-2.5">
        {Icon ? <Icon className="size-4 shrink-0 text-muted-foreground" strokeWidth={1.7} /> : null}
        <div className="min-w-0">
          <p className="text-[13px] leading-5 text-foreground">{label}</p>
          {hint ? (
            <p className="text-[11.5px] leading-4 text-muted-foreground/80">{hint}</p>
          ) : null}
        </div>
      </div>
      <div className="flex shrink-0 items-center gap-2">{children}</div>
    </div>
  );
}

export function SettingsEmpty({ children }: { children: ReactNode }) {
  return (
    <div className="rounded-xl border border-dashed border-border/80 px-3.5 py-6 text-center text-[12px] leading-5 text-muted-foreground">
      {children}
    </div>
  );
}

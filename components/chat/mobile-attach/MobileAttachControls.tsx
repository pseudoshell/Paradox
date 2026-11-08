"use client";

import { Puzzle } from 'lucide-react';
import { cn } from '@/lib/utils';
import { SwitchPill } from '@/components/ui/switch-pill';
import {
  getProviderPresentation,
  PROVIDER_LOGOS,
} from '@/components/chat/integrations/provider-catalog';
import type { MCPIntegration } from '@/lib/connectors/ui-types';
import { resolveCatalogKey } from '@/lib/connectors/catalog-key';


export function ActionTile({
  icon,
  label,
  onClick,
}: {
  icon: React.ReactNode;
  label: string;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="flex h-[92px] min-w-[116px] flex-1 flex-col justify-center rounded-2xl bg-foreground/[0.05] px-4 text-left outline-none transition-colors focus-visible:bg-foreground/[0.08] active:bg-foreground/[0.09] dark:bg-white/[0.05] dark:focus-visible:bg-white/[0.08] dark:active:bg-white/[0.09]"
    >
      <span className="mb-3 flex h-6 w-6 items-center justify-center text-foreground/68 dark:text-foreground/76">{icon}</span>
      <span className="text-[15px] font-medium leading-tight text-foreground">{label}</span>
    </button>
  );
}

export function OptionRow({
  icon,
  label,
  checked,
  onClick,
}: {
  icon: React.ReactNode;
  label: string;
  checked: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="flex min-h-[54px] w-full items-center justify-between gap-4 rounded-xl px-2 text-left outline-none [-webkit-tap-highlight-color:transparent] transition-colors focus-visible:bg-foreground/[0.04] active:bg-foreground/[0.05]"
    >
      <span className="flex min-w-0 items-center gap-3">
        <span className="flex h-8 w-8 shrink-0 items-center justify-center text-foreground/62">{icon}</span>
        <span className="truncate text-[15px] font-medium leading-tight text-foreground">{label}</span>
      </span>
      <SwitchPill checked={checked} />
    </button>
  );
}

export function AppToggleRow({
  app,
  selected,
  onToggle,
}: {
  app: MCPIntegration;
  selected: boolean;
  onToggle: () => void;
}) {
  const logoTemplate = PROVIDER_LOGOS[resolveCatalogKey(app)];
  const AppIcon = logoTemplate || Puzzle;
  const isCustom = !logoTemplate;
  const presentation = getProviderPresentation(app);
  return (
    <button
      type="button"
      onClick={onToggle}
      className="flex min-h-[56px] w-full items-center justify-between gap-4 rounded-xl px-3.5 text-left outline-none [-webkit-tap-highlight-color:transparent] transition-colors focus-visible:bg-foreground/[0.04] active:bg-foreground/[0.05]"
    >
      <span className="flex min-w-0 items-center gap-3.5">
        <span className="flex h-9 w-9 shrink-0 items-center justify-center">
          {isCustom ? (
            <AppIcon className="h-4 w-4 text-foreground/65" strokeWidth={1.7} />
          ) : (
            <AppIcon className="h-4 w-4" />
          )}
        </span>
        <span className="truncate text-[15px] font-medium text-foreground">
          {presentation.name}
        </span>
      </span>
      <SwitchPill checked={selected} />
    </button>
  );
}

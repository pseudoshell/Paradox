'use client';

import { Puzzle } from 'lucide-react';
import { PROVIDER_LOGOS } from '@/components/chat/integrations/provider-catalog';
import { cn } from '@/lib/utils';
import { DeepResearchIcon, WebSearchIcon } from '../icons';
import type { ComposerCommandDefinition } from './registry';
import { resolveCatalogKey } from '@/lib/connectors/catalog-key';

interface ComposerCommandIconProps {
  command: ComposerCommandDefinition;
  className?: string;
}

export function ComposerCommandIcon({
  command,
  className,
}: ComposerCommandIconProps) {
  if (command.action.type === 'set-mode') {
    const Icon = command.action.mode === 'search' ? WebSearchIcon : DeepResearchIcon;
    return (
      <Icon
        className={cn(
          className,
          command.action.mode === 'search'
            ? 'text-blue-600 dark:text-blue-400'
            : 'text-purple-600 dark:text-purple-400',
        )}
      />
    );
  }

  if (command.action.type === 'toggle-app') {
    const AppIcon = PROVIDER_LOGOS[resolveCatalogKey({ catalogId: command.action.catalogId, id: command.action.appId })];
    if (AppIcon) return <AppIcon className={className} />;
  }

  return (
    <Puzzle
      className={cn(className, 'text-muted-foreground')}
      strokeWidth={1.7}
    />
  );
}

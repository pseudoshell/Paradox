import type { ApiKeys } from '@/hooks/use-api-keys';

export type SettingsTabId =
  | 'appearance'
  | 'cloud-byok'
  | 'ai-providers'
  | 'search-scraping';

export interface SettingsTabDefinition {
  description: string;
  icon: React.ElementType;
  id: SettingsTabId;
  label: string;
}

export interface SettingsModalProps {
  isOpen: boolean;
  onClose: () => void;
}

export type SettingsInputKeys = Record<keyof ApiKeys, string>;

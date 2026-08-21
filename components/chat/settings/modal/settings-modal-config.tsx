import { Key, Paintbrush, ShieldCheck } from 'lucide-react';
import { AI_FIELDS } from '../tabs/AIProvidersTab';
import { SEARCH_FIELDS } from '../tabs/SearchScrapingTab';
import type { SettingsTabDefinition } from './types';

function WebSearchIcon({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" fill="none" className={className} xmlns="http://www.w3.org/2000/svg">
      <path d="M20 12C20 16.4183 16.4183 20 12 20C7.58172 20 4 16.4183 4 12C4 7.58172 7.58172 4 12 4C16.4183 4 20 7.58172 20 12Z" stroke="currentColor" strokeWidth={1.5} />
      <path d="M17.8486 6.19085C19.8605 5.81929 21.3391 5.98001 21.8291 6.76327C22.8403 8.37947 19.2594 12.0342 13.8309 14.9264C8.40242 17.8185 3.18203 18.8529 2.17085 17.2367C1.63758 16.3844 2.38148 14.9651 4 13.3897" stroke="currentColor" strokeWidth={1.5} />
    </svg>
  );
}

export const SETTINGS_TABS: SettingsTabDefinition[] = [
  { id: 'appearance', label: 'Appearance', icon: Paintbrush, description: 'Theme and display preferences' },
  { id: 'cloud-byok', label: 'Cloud BYOK', icon: ShieldCheck, description: 'Encrypted personal provider credentials' },
  { id: 'ai-providers', label: 'AI Providers', icon: Key, description: 'API keys for AI models' },
  { id: 'search-scraping', label: 'Search & Scrape', icon: WebSearchIcon, description: 'Web search and scraping keys' },
];

export const SETTINGS_FIELDS = [...AI_FIELDS, ...SEARCH_FIELDS];

export const desktopSettingsSpring = {
  type: 'spring' as const,
  stiffness: 500,
  damping: 30,
};

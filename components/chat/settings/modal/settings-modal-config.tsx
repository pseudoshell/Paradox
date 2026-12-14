import { CircleUserRound, Monitor, Paintbrush, ShieldCheck } from 'lucide-react';
import type { SettingsTabDefinition } from './types';

export const SETTINGS_TABS: SettingsTabDefinition[] = [
  { id: 'profile', label: 'Profile', icon: CircleUserRound, description: 'Manage your profile and account credentials' },
  { id: 'appearance', label: 'Appearance', icon: Paintbrush, description: 'Theme and display preferences' },
  { id: 'computer', label: 'Computer', icon: Monitor, description: 'The machine your chats run on' },
  { id: 'cloud-byok', label: 'Cloud BYOK', icon: ShieldCheck, description: 'Encrypted personal provider credentials' },
];

export const desktopSettingsSpring = {
  type: 'spring' as const,
  stiffness: 500,
  damping: 30,
};

/**
 * The settings panel's own surface: the same edge-less raised sheet, 26px
 * radius and shadow family as `IntegrationDialogContent`, so the two dialogs
 * read as one material.
 */
export const desktopSettingsPanelClass =
  'fixed inset-0 z-50 m-auto flex max-h-[min(640px,calc(100dvh-3rem))] min-h-[280px] w-[calc(100vw-3rem)] max-w-[780px] overflow-hidden rounded-[26px] bg-white shadow-[0_24px_80px_rgba(0,0,0,0.22)] outline-none dark:bg-[hsl(var(--surface-panel))] dark:shadow-[0_28px_90px_rgba(0,0,0,0.55)]';

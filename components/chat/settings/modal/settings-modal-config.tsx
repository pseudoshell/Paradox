import { Paintbrush, ShieldCheck, User } from 'lucide-react';
import type { SettingsTabDefinition } from './types';

export const SETTINGS_TABS: SettingsTabDefinition[] = [
  { id: 'profile', label: 'Profile', icon: User, description: 'Manage your profile and account credentials' },
  { id: 'appearance', label: 'Appearance', icon: Paintbrush, description: 'Theme and display preferences' },
  { id: 'cloud-byok', label: 'Cloud BYOK', icon: ShieldCheck, description: 'Encrypted personal provider credentials' },
];

export const desktopSettingsSpring = {
  type: 'spring' as const,
  stiffness: 500,
  damping: 30,
};

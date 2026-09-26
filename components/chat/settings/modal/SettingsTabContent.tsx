import { AppearanceTab } from '../tabs/AppearanceTab';
import { CloudByokTab } from '../tabs/CloudByokTab';
import { ProfileTab } from '../tabs/ProfileTab';
import type { SettingsTabId } from './types';

export function SettingsTabContent({ activeTab }: { activeTab: SettingsTabId }) {
  switch (activeTab) {
    case 'profile':
      return <ProfileTab />;
    case 'appearance':
      return <AppearanceTab />;
    case 'cloud-byok':
      return <CloudByokTab />;
  }
}

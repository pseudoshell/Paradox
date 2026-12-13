import { AppearanceTab } from '../tabs/AppearanceTab';
import { CloudByokTab } from '../tabs/CloudByokTab';
import { ComputerTab } from '../tabs/ComputerTab';
import { ProfileTab } from '../tabs/ProfileTab';
import type { SettingsTabId } from './types';

export function SettingsTabContent({ activeTab }: { activeTab: SettingsTabId }) {
  switch (activeTab) {
    case 'profile':
      return <ProfileTab />;
    case 'appearance':
      return <AppearanceTab />;
    case 'computer':
      return <ComputerTab />;
    case 'cloud-byok':
      return <CloudByokTab />;
  }
}

import { AppearanceTab } from '../tabs/AppearanceTab';
import { CloudByokTab } from '../tabs/CloudByokTab';
import type { SettingsTabId } from './types';

export function SettingsTabContent({ activeTab }: { activeTab: SettingsTabId }) {
  switch (activeTab) {
    case 'appearance':
      return <AppearanceTab />;
    case 'cloud-byok':
      return <CloudByokTab />;
  }
}

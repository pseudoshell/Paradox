export type SettingsTabId =
  | 'profile'
  | 'appearance'
  | 'cloud-byok';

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

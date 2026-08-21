export type SettingsTabId =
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

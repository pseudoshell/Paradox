import type { ModelConfig } from '@/lib/models';

export type ModelSelectorAlign = 'top' | 'bottom';

export interface ModelSelectorProps {
  selectedModelId: string;
  onSelectModel: (modelId: string) => void;
  isLoading: boolean;
  minimal?: boolean;
  align?: ModelSelectorAlign;
}

export type GroupedModels = Record<string, ModelConfig[]>;

export interface ModelDropdownPosition {
  left: number;
  top: number;
  width: number;
}

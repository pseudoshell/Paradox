import type { MCPIntegration } from '@/lib/connectors/ui-types';
import type { ChatAttachmentItem } from '@/lib/attachments/types';


export interface ChatInputProps {
  message?: string;
  setMessage?: (message: string) => void;
  handleSubmit: (text: string) => void;
  onStop: () => void;
  isLoading: boolean;
  selectedModelId: string;
  onSelectModel: (modelId: string) => void;
  handleFileUpload: (event: React.ChangeEvent<HTMLInputElement>) => void;
  attachments?: ChatAttachmentItem[];
  removeAttachment?: (id: string) => void;
  selectedImages: string[];
  removeImage: (index: number) => void;
  selectedPDFs: { name: string; data: string }[];
  removePDF: (index: number) => void;
  error: string | null;
  isInitialView?: boolean;
  shouldFocus?: boolean;
  searchEnabled?: boolean;
  onToggleSearch?: (enabled: boolean) => void;
  researchEnabled?: boolean;
  onToggleResearch?: (enabled: boolean) => void;
  onExpandedChange?: (expanded: boolean) => void;
  onOpenSettingsTab?: (tab: 'appearance' | 'integrations') => void;
  selectedMcpIds?: string[];
  onToggleMcpId?: (id: string) => void;
  isIncognito?: boolean;
}

export type ConnectedApp = MCPIntegration;

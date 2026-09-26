import type { AttachmentDescriptor } from '@/lib/attachments/types';

export interface ChatPdfAttachment {
  data: string;
  name: string;
}

export interface ChatMessage {
  attachments?: AttachmentDescriptor[];
  content: string;
  id?: number | string;
  images?: string[];
  pdfs?: ChatPdfAttachment[];
  position?: number;
  role: 'assistant' | 'system' | 'tool' | 'user';
  status?: string;
  model?: string;
}

export type SettingsTab = 'appearance';
export type OpenSettingsTab = SettingsTab | 'integrations';

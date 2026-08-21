export interface ChatPdfAttachment {
  data: string;
  name: string;
}

export interface ChatMessage {
  content: string;
  id?: number | string;
  images?: string[];
  pdfs?: ChatPdfAttachment[];
  position?: number;
  role: 'assistant' | 'system' | 'tool' | 'user';
  status?: string;
}

export type SettingsTab = 'ai-providers' | 'search-scraping' | 'appearance';
export type OpenSettingsTab = SettingsTab | 'integrations';

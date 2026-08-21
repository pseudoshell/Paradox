import type { ArtifactRequestDocument } from '@/lib/artifacts/request-context';
import type { CloudChatExecutionReference } from '@/lib/chats/execution-contract';

export interface ChatRequestMessage {
  role: string;
  content?: any;
  images?: string[];
  pdfs?: Array<{ name: string; data: string }>;
  toolCalls?: any[];
  toolName?: string;
}

export interface ChatRequestBody {
  cloudExecution?: CloudChatExecutionReference;
  messages?: ChatRequestMessage[];
  model: string;
  systemPrompt?: string;
  connectorInstallationIds?: string[];
  artifactContext?: ArtifactRequestDocument[];
}

export interface ProviderKeys {
  geminiKey: string | null;
  mistralKey: string | null;
  perplexityKey: string | null;
  zenmuxKey: string | null;
  inceptionKey: string | null;
  nvidiaKey: string | null;
}

export interface SearchKeys {
  tavilyKey?: string | null;
  exaKey?: string | null;
  firecrawlKey?: string | null;
}

export interface ChatRequestHeaders {
  connectorActionsEnabled: boolean;
  providerKeys: ProviderKeys;
  searchKeys: SearchKeys;
  searchEnabled: boolean;
}

export interface SearchRequestHeaders {
  searchKeys: SearchKeys;
  searchEnabled: boolean;
}

export interface SearchResultItem {
  title: string;
  url: string;
  content: string;
}

export interface SearchResultData {
  query: string;
  results: SearchResultItem[];
}


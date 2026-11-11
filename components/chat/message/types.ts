import type { TurnLimitNotice } from '@/lib/agent-loop/turn-budget';
import type { ResearchStep } from '@/lib/research/parser';
import type { ParsedDeepResearchArtifact } from '@/lib/artifacts/deep-research';

export interface ChatMessageData {
  attachments?: any[];
  content: string;
  id?: number | string;
  images?: string[];
  model?: string;
  pdfs?: { data: string; name: string }[];
  position?: number;
  role: 'assistant' | 'system' | 'tool' | 'user';
}


export interface SearchResult {
  content: string;
  title: string;
  url: string;
}

export interface SearchData {
  query: string;
  results: SearchResult[];
}

export interface MessageProps {
  chatId?: string | null;
  expandedThinking: number[];
  index: number;
  isLatest?: boolean;
  isStreaming: boolean;
  message: ChatMessageData;
  modelMode?: string;
  onBranchOff?: (index: number, position?: number) => void;
  setExpandedThinking: (value: (previous: number[]) => number[]) => void;
}

export interface ParsedMessageContent {
  allSearchResults: SearchResult[];
  artifact: ParsedDeepResearchArtifact | null;
  artifactIds: string[];
  mainContent: string;
  processedContent: string;
  rawMainContent: string;
  researchTime: number;
  searchData: SearchData | null;
  searchLoadingQuery: string | null;
  searchMap: Map<string, { content: string; title: string }> | null;
  stepSources: Record<string, SearchResult[]>;
  steps: ResearchStep[];
  thinking: string;
  toolSteps: string[];
  turnLimit: TurnLimitNotice | null;
}

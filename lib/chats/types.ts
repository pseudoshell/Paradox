import type { ProductId } from '@/lib/cloud/ids';
import type { GenerationRunStatus } from '@/lib/runs/types';

export type ChatMode = 'chat' | 'research' | 'search';
export type MessageRole = 'assistant' | 'system' | 'tool' | 'user';
export type MessageStatus =
  | 'accepted'
  | 'cancelled'
  | 'completed'
  | 'failed'
  | 'streaming';

export type MessageDescriptor = Readonly<Record<string, unknown>>;

export interface ChatRecord {
  archivedAt: string | null;
  branchAtPosition: number | null;
  createdAt: string;
  createdByActorId: ProductId;
  deletedAt: string | null;
  id: ProductId;
  mode: ChatMode;
  modelId: string;
  parentChatId: ProductId | null;
  title: string;
  updatedAt: string;
  workspaceId: ProductId;
}

export interface MessageRecord {
  attachmentDescriptors: MessageDescriptor[];
  authorActorId: ProductId | null;
  chatId: ProductId;
  completedAt: string | null;
  content: string;
  createdAt: string;
  errorCode: string | null;
  errorMessage: string | null;
  id: ProductId;
  modelId?: string | null;
  position: number;
  role: MessageRole;
  sourceDescriptors: MessageDescriptor[];
  status: MessageStatus;
  updatedAt: string;
  workspaceId: ProductId;
}

export interface ChatCursor {
  id: ProductId;
  updatedAt: string;
}

export interface ChatPage {
  items: ChatRecord[];
  nextCursor: ChatCursor | null;
}

export interface MessagePage {
  items: MessageRecord[];
  nextPosition: number | null;
  previousPosition: number | null;
}

export interface CreateChatCommand {
  chatId: ProductId;
  mode: ChatMode;
  modelId: string;
  title: string;
}

export interface RenameChatCommand {
  chatId: ProductId;
  title: string;
}

export interface BranchChatRequest {
  branchAtPosition: number;
  branchChatId: ProductId;
  modelId: string;
  sourceChatId: ProductId;
}

export interface BranchChatCommand extends BranchChatRequest {
  messageIds: ProductId[];
}

export interface AppendMessageCommand {
  attachmentDescriptors: MessageDescriptor[];
  chatId: ProductId;
  content: string;
  messageId: ProductId;
  modelId?: string | null;
  role: MessageRole;
  sourceDescriptors: MessageDescriptor[];
}

export interface ChatSubmissionRequest {
  attachmentDescriptors: MessageDescriptor[];
  chatId: ProductId;
  content: string;
  idempotencyKey: string;
  modelId: string;
  provider: string;
}

export type ReserveChatTurnRequest = Omit<
  ChatSubmissionRequest,
  'chatId' | 'provider'
>;

export interface SubmitChatCommand extends ChatSubmissionRequest {
  initialEventId: ProductId;
  outputMessageId: ProductId;
  requestHash: string;
  requestMessageId: ProductId;
  runId: ProductId;
}

export interface ResearchSubmissionRequest extends ChatSubmissionRequest {
  credentialId: ProductId | null;
  credentialSource: 'byok' | 'platform';
}

export interface SubmitResearchCommand extends ResearchSubmissionRequest {
  initialEventId: ProductId;
  outputMessageId: ProductId;
  requestHash: string;
  requestMessageId: ProductId;
  runId: ProductId;
}

export interface ChatSubmissionReceipt {
  createdAt: string;
  initialEventId: ProductId;
  initialEventSequence: number;
  outputMessageId: ProductId;
  outputMessagePosition: number;
  replayed: boolean;
  requestMessageId: ProductId;
  requestMessagePosition: number;
  runId: ProductId;
  runStatus: GenerationRunStatus;
}

export interface ListChatsQuery {
  cursor: ChatCursor | null;
  includeArchived: boolean;
  limit: number;
  query?: string | null;
}

interface ListMessagesQueryBase {
  chatId: ProductId;
  limit: number;
}

export type ListMessagesQuery = ListMessagesQueryBase & (
  | { afterPosition: number; direction: 'forward' }
  | { beforePosition: number | null; direction: 'backward' }
);

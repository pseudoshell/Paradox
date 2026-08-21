import type { ActorContext } from '@/lib/auth/context';
import type { ProductId } from '@/lib/cloud/ids';
import type {
  AppendMessageCommand,
  BranchChatCommand,
  ChatPage,
  ChatRecord,
  CreateChatCommand,
  ListChatsQuery,
  ListMessagesQuery,
  MessagePage,
  MessageRecord,
  RenameChatCommand,
  ChatSubmissionReceipt,
  SubmitChatCommand,
  SubmitResearchCommand,
} from './types';

export interface ChatMessageRepository {
  branchChat(
    context: ActorContext,
    command: BranchChatCommand,
  ): Promise<ChatRecord>;
  submitChat(
    context: ActorContext,
    command: SubmitChatCommand,
  ): Promise<ChatSubmissionReceipt>;
  submitResearch(
    context: ActorContext,
    command: SubmitResearchCommand,
  ): Promise<ChatSubmissionReceipt>;
  appendMessage(
    context: ActorContext,
    command: AppendMessageCommand,
  ): Promise<MessageRecord>;
  createChat(
    context: ActorContext,
    command: CreateChatCommand,
  ): Promise<ChatRecord>;
  renameChat(
    context: ActorContext,
    command: RenameChatCommand,
  ): Promise<ChatRecord>;
  deleteChat(
    context: ActorContext,
    chatId: ProductId,
  ): Promise<ChatRecord>;
  listChats(
    context: ActorContext,
    query: ListChatsQuery,
  ): Promise<ChatPage>;
  listMessages(
    context: ActorContext,
    query: ListMessagesQuery,
  ): Promise<MessagePage>;
  listExecutionMessages(
    context: ActorContext,
    runId: ProductId,
    limit: number,
  ): Promise<MessageRecord[]>;
  readChat(
    context: ActorContext,
    chatId: ProductId,
  ): Promise<ChatRecord>;
}

export type ChatRepositoryErrorCode =
  | 'CHAT_CONFLICT'
  | 'CHAT_FORBIDDEN'
  | 'CHAT_INVALID_STATE'
  | 'CHAT_NOT_FOUND'
  | 'CHAT_PERSISTENCE_UNAVAILABLE';

export class ChatRepositoryError extends Error {
  readonly retryable: boolean;

  constructor(
    readonly code: ChatRepositoryErrorCode,
    message: string,
    retryable: boolean,
  ) {
    super(message);
    this.name = 'ChatRepositoryError';
    this.retryable = retryable;
  }
}

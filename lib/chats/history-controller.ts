import type {
  CloudChatPage,
  CloudChatSummary,
  CloudMessagePage,
} from './api-contract';
import type {
  ListCloudChatsOptions,
  ListCloudMessagesOptions,
} from './client';
import type {
  CloudChatHistoryState,
  CloudMessageTimelineState,
} from './client-state';

const DEFAULT_CHAT_PAGE_SIZE = 20;
const DEFAULT_MESSAGE_PAGE_SIZE = 20;
const MAX_CHAT_PAGE_SIZE = 100;
const MAX_MESSAGE_PAGE_SIZE = 200;

export interface CloudHistoryApi {
  listChats(options?: ListCloudChatsOptions): Promise<CloudChatPage>;
  listMessages(
    chatId: string,
    options?: ListCloudMessagesOptions,
  ): Promise<CloudMessagePage>;
}

export interface CloudHistoryControllerOptions {
  chatPageSize?: number;
  includeArchived?: boolean;
  messagePageSize?: number;
}

export interface CloudHistoryStateAdapter {
  appendChats(
    state: CloudChatHistoryState,
    page: CloudChatPage,
  ): CloudChatHistoryState;
  mergeMessages(
    state: CloudMessageTimelineState | null,
    chatId: string,
    page: CloudMessagePage,
    placement: 'prepend' | 'replace',
  ): CloudMessageTimelineState;
  removeChat(
    state: CloudChatHistoryState,
    chatId: string,
  ): CloudChatHistoryState;
  replaceChats(page: CloudChatPage): CloudChatHistoryState;
  upsertChat(
    state: CloudChatHistoryState,
    chat: CloudChatSummary,
  ): CloudChatHistoryState;
}

export interface CloudHistorySnapshot {
  activeChatId: string | null;
  activeTimeline: CloudMessageTimelineState | null;
  chatHistory: CloudChatHistoryState | null;
}

interface ActiveRequest {
  controller: AbortController;
  sequence: number;
}

export class CloudHistoryController {
  private activeChatId: string | null = null;
  private activeTimeline: CloudMessageTimelineState | null = null;
  private readonly api: CloudHistoryApi;
  private chatHistory: CloudChatHistoryState | null = null;
  private chatRequest: ActiveRequest | null = null;
  private chatSequence = 0;
  private disposed = false;
  private messageRequest: ActiveRequest | null = null;
  private messageSequence = 0;
  private readonly options: CloudHistoryControllerOptions;
  private readonly stateAdapter: CloudHistoryStateAdapter;

  constructor(
    api: CloudHistoryApi,
    stateAdapter: CloudHistoryStateAdapter,
    options: CloudHistoryControllerOptions = {},
  ) {
    this.api = api;
    this.stateAdapter = stateAdapter;
    this.options = {
      ...options,
      chatPageSize: normalizePageSize(
        options.chatPageSize,
        DEFAULT_CHAT_PAGE_SIZE,
        MAX_CHAT_PAGE_SIZE,
        'chat',
      ),
      messagePageSize: normalizePageSize(
        options.messagePageSize,
        DEFAULT_MESSAGE_PAGE_SIZE,
        MAX_MESSAGE_PAGE_SIZE,
        'message',
      ),
    };
  }

  get snapshot(): CloudHistorySnapshot {
    return {
      activeChatId: this.activeChatId,
      activeTimeline: this.activeTimeline,
      chatHistory: this.chatHistory,
    };
  }

  async loadInitialChats(): Promise<CloudChatHistoryState> {
    this.assertUsable();
    const request = this.beginChatRequest();
    try {
      const page = await this.api.listChats({
        includeArchived: this.options.includeArchived ?? false,
        limit: this.options.chatPageSize ?? DEFAULT_CHAT_PAGE_SIZE,
        signal: request.controller.signal,
      });
      this.assertCurrentChatRequest(request);
      this.chatHistory = this.stateAdapter.replaceChats(page);
      return this.chatHistory;
    } finally {
      this.finishChatRequest(request);
    }
  }

  async loadMoreChats(): Promise<CloudChatHistoryState> {
    this.assertUsable();
    if (!this.chatHistory) {
      throw new Error('Chat history must be initialized before loading more.');
    }
    if (!this.chatHistory.nextCursor) return this.chatHistory;

    const cursor = this.chatHistory.nextCursor;
    const request = this.beginChatRequest();
    try {
      const page = await this.api.listChats({
        cursor,
        includeArchived: this.options.includeArchived ?? false,
        limit: this.options.chatPageSize ?? DEFAULT_CHAT_PAGE_SIZE,
        signal: request.controller.signal,
      });
      this.assertCurrentChatRequest(request);
      this.chatHistory = this.stateAdapter.appendChats(this.chatHistory, page);
      return this.chatHistory;
    } finally {
      this.finishChatRequest(request);
    }
  }

  async openChat(chatId: string): Promise<CloudMessageTimelineState> {
    this.assertUsable();
    this.activeChatId = chatId;
    this.activeTimeline = null;
    const request = this.beginMessageRequest();
    try {
      const page = await this.api.listMessages(chatId, {
        beforePosition: 'latest',
        limit: this.options.messagePageSize ?? DEFAULT_MESSAGE_PAGE_SIZE,
        signal: request.controller.signal,
      });
      this.assertCurrentMessageRequest(request, chatId);
      this.activeTimeline = this.stateAdapter.mergeMessages(
        null,
        chatId,
        page,
        'replace',
      );
      return this.activeTimeline;
    } finally {
      this.finishMessageRequest(request);
    }
  }

  async loadOlderMessages(): Promise<CloudMessageTimelineState> {
    this.assertUsable();
    const chatId = this.activeChatId;
    const timeline = this.activeTimeline;
    if (!chatId || !timeline) {
      throw new Error('A chat timeline must be initialized before loading older messages.');
    }
    if (timeline.previousPosition === null) return timeline;

    const beforePosition = timeline.previousPosition;
    const request = this.beginMessageRequest();
    try {
      const page = await this.api.listMessages(chatId, {
        beforePosition,
        limit: this.options.messagePageSize ?? DEFAULT_MESSAGE_PAGE_SIZE,
        signal: request.controller.signal,
      });
      this.assertCurrentMessageRequest(request, chatId);
      this.activeTimeline = this.stateAdapter.mergeMessages(
        this.activeTimeline,
        chatId,
        page,
        'prepend',
      );
      return this.activeTimeline;
    } finally {
      this.finishMessageRequest(request);
    }
  }

  reconcileChat(chat: CloudChatSummary): void {
    this.assertUsable();
    this.abortChatRequest();
    if (!this.chatHistory) return;
    this.chatHistory = this.stateAdapter.upsertChat(this.chatHistory, chat);
  }

  removeChat(chatId: string): void {
    this.assertUsable();
    this.abortChatRequest();
    if (this.chatHistory) {
      this.chatHistory = this.stateAdapter.removeChat(this.chatHistory, chatId);
    }
    if (this.activeChatId === chatId) this.clearActiveChat();
  }

  clearActiveChat(): void {
    this.assertUsable();
    this.abortMessageRequest();
    this.activeChatId = null;
    this.activeTimeline = null;
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.abortChatRequest();
    this.abortMessageRequest();
  }

  private beginChatRequest(): ActiveRequest {
    this.abortChatRequest();
    const request = {
      controller: new AbortController(),
      sequence: this.chatSequence,
    };
    this.chatRequest = request;
    return request;
  }

  private beginMessageRequest(): ActiveRequest {
    this.abortMessageRequest();
    const request = {
      controller: new AbortController(),
      sequence: this.messageSequence,
    };
    this.messageRequest = request;
    return request;
  }

  private abortChatRequest(): void {
    this.chatSequence += 1;
    this.chatRequest?.controller.abort();
    this.chatRequest = null;
  }

  private abortMessageRequest(): void {
    this.messageSequence += 1;
    this.messageRequest?.controller.abort();
    this.messageRequest = null;
  }

  private assertCurrentChatRequest(request: ActiveRequest): void {
    if (
      this.disposed
      || this.chatRequest !== request
      || request.sequence !== this.chatSequence
    ) {
      throw createAbortError();
    }
  }

  private assertCurrentMessageRequest(
    request: ActiveRequest,
    chatId: string,
  ): void {
    if (
      this.disposed
      || this.messageRequest !== request
      || request.sequence !== this.messageSequence
      || this.activeChatId !== chatId
    ) {
      throw createAbortError();
    }
  }

  private finishChatRequest(request: ActiveRequest): void {
    if (this.chatRequest === request) this.chatRequest = null;
  }

  private finishMessageRequest(request: ActiveRequest): void {
    if (this.messageRequest === request) this.messageRequest = null;
  }

  private assertUsable(): void {
    if (this.disposed) {
      throw new Error('The cloud history controller has been disposed.');
    }
  }
}

function createAbortError(): Error {
  const error = new Error('The cloud history request is no longer current.');
  error.name = 'AbortError';
  return error;
}

function normalizePageSize(
  value: number | undefined,
  fallback: number,
  maximum: number,
  resource: 'chat' | 'message',
): number {
  const pageSize = value ?? fallback;
  if (!Number.isInteger(pageSize) || pageSize < 1 || pageSize > maximum) {
    throw new RangeError(
      `Cloud ${resource} page sizes must be between 1 and ${maximum}.`,
    );
  }
  return pageSize;
}

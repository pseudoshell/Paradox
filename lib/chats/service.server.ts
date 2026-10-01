import 'server-only';

import type { ActorContext } from '@/lib/auth/context';
import { requireServerActorContext } from '@/lib/auth/server';
import { createProductId } from '@/lib/cloud/ids';
import { findModelConfig } from '@/lib/models';
import {
  chatMessageRepository,
} from './repository.server';
import type { ChatMessageRepository } from './repository';
import {
  parseAppendMessageCommand,
  ChatValidationError,
  parseBranchChatRequest,
  parseChatSubmissionRequest,
  parseChatId,
  parseCreateChatCommand,
  parseListChatsQuery,
  parseListMessagesQuery,
  parseRenameChatCommand,
} from './validation';
import { computeChatSubmissionRequestHash } from './submission-hash';
import { cleanChatTitle } from './title-utils';

type ActorContextResolver = () => Promise<ActorContext>;

export class ChatPersistenceService {
  constructor(
    private readonly repository: ChatMessageRepository =
      chatMessageRepository,
    private readonly resolveContext: ActorContextResolver =
      requireServerActorContext,
  ) {}

  async createChat(input: unknown) {
    const command = parseCreateChatCommand(input, createProductId());
    const context = await this.resolveContext();
    return this.repository.createChat(context, command);
  }

  async renameChat(chatId: unknown, input: unknown) {
    const parsedChatId = parseChatId(chatId);
    const command = parseRenameChatCommand(input, parsedChatId);
    const context = await this.resolveContext();
    return this.repository.renameChat(context, command);
  }

  async branchChat(sourceChatId: unknown, input: unknown) {
    const parsedSourceChatId = parseChatId(sourceChatId);
    const request = parseBranchChatRequest(input, parsedSourceChatId);
    if (!findModelConfig(request.modelId)) throw new ChatValidationError();
    const messageCount = Number(request.branchAtPosition) + 1;
    const context = await this.resolveContext();
    const branch = await this.repository.branchChat(context, {
      ...request,
      branchAtPosition: Number(request.branchAtPosition),
      messageIds: Array.from({ length: messageCount }, () => createProductId()),
    });

    const cleanBaseTitle = cleanChatTitle(branch.title, 'Branch');
    const normalizedTitle = `${cleanBaseTitle} (branch)`;
    if (branch.title !== normalizedTitle) {
      try {
        return await this.repository.renameChat(context, {
          chatId: branch.id,
          title: normalizedTitle,
        });
      } catch {
        return { ...branch, title: normalizedTitle };
      }
    }

    return branch;

  }

  async deleteChat(chatId: unknown) {
    const parsedChatId = parseChatId(chatId);
    const context = await this.resolveContext();
    return this.repository.deleteChat(context, parsedChatId);
  }

  async readChat(chatId: unknown) {
    const parsedChatId = parseChatId(chatId);
    const context = await this.resolveContext();
    return this.repository.readChat(context, parsedChatId);
  }

  async listChats(query: unknown) {
    const parsedQuery = parseListChatsQuery(query);
    const context = await this.resolveContext();
    return this.repository.listChats(context, parsedQuery);
  }

  async appendMessage(input: unknown) {
    const command = parseAppendMessageCommand(input, createProductId());
    const context = await this.resolveContext();

    if (command.role === 'assistant' || command.role === 'user') {
      try {
        const recentPage = await this.repository.listMessages(context, {
          beforePosition: null,
          chatId: command.chatId,
          direction: 'backward',
          limit: 1,
        });
        const lastMessage = recentPage.items[0];
        if (
          lastMessage &&
          lastMessage.role === command.role &&
          lastMessage.content.trim() === command.content.trim()
        ) {
          console.log(
            `[CHAT Service] Idempotent appendMessage hit: message ${lastMessage.id} (${lastMessage.role}) already exists for chat ${command.chatId}`,
          );
          return lastMessage;
        }
      } catch (checkErr) {
        console.warn('[CHAT Service] Duplicate check failed, continuing append:', checkErr);
      }
    }

    return this.repository.appendMessage(context, command);
  }

  async submitChat(input: unknown) {
    const request = parseChatSubmissionRequest(input);
    const context = await this.resolveContext();
    const requestHash = await computeChatSubmissionRequestHash(request);
    return this.repository.submitChat(context, {
      ...request,
      initialEventId: createProductId(),
      outputMessageId: createProductId(),
      requestHash,
      requestMessageId: createProductId(),
      runId: createProductId(),
    });
  }

  async listMessages(query: unknown) {
    const parsedQuery = parseListMessagesQuery(query);
    const context = await this.resolveContext();
    return this.repository.listMessages(context, parsedQuery);
  }
}

export const chatPersistenceService = new ChatPersistenceService();

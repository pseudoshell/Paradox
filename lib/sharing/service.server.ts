import 'server-only';

import type { ActorContext } from '@/lib/auth/context';
import { requireServerActorContext } from '@/lib/auth/server';
import { chatMessageRepository } from '@/lib/chats/repository.server';
import { cleanChatTitle } from '@/lib/chats/title-utils';
import { parseChatId } from '@/lib/chats/validation';
import { createProductId, type ProductId } from '@/lib/cloud/ids';
import { DEFAULT_MODEL_ID, findModelConfig } from '@/lib/models';
import {
  ShareConflictError,
  ShareForbiddenError,
  ShareNotFoundError,
  SharingValidationError,
} from './errors';
import {
  collectReferencedArtifactIds,
  groupArtifactsByMessage,
} from './artifacts';
import { copySharedArtifactsIntoFork } from './fork-artifacts.server';
import { copySharedFilesIntoFork } from './fork-files.server';
import {
  chatShareRepository,
  type ChatShareRepository,
} from './repository.server';
import { createSharedChatSnapshot } from './snapshot';
import { createShareToken, isShareToken } from './tokens';
import {
  SHARED_CHAT_MAX_MESSAGES,
  SHARED_CHAT_TITLE_MAX_LENGTH,
  type ChatShareStatus,
  type SharedChatReadModel,
} from './types';

type ActorContextResolver = () => Promise<ActorContext>;

const CONTINUED_SUFFIX = ' (continued)';

export class ChatSharingService {
  constructor(
    private readonly repository: ChatShareRepository = chatShareRepository,
    private readonly resolveContext: ActorContextResolver = requireServerActorContext,
  ) {}

  async readStatus(rawChatId: string): Promise<ChatShareStatus> {
    const context = await this.resolveContext();
    const chatId = this.parseChatId(rawChatId);
    await this.assertOwnedChat(context, chatId);
    return this.repository.readStatus(context, chatId);
  }

  /**
   * Publishing is idempotent: a second click returns the existing link instead
   * of minting a new token, so a double-submit cannot strand a link somebody
   * already copied.
   */
  async publish(rawChatId: string): Promise<ChatShareStatus> {
    const context = await this.resolveContext();
    const chatId = this.parseChatId(rawChatId);
    const chat = await this.assertOwnedChat(context, chatId);

    const existing = await this.repository.readStatus(context, chatId);
    if (existing.published) return existing;

    const { messageIds, snapshot } = await this.captureSnapshot(context, chatId, chat);
    if (snapshot.messages.length === 0) {
      throw new SharingValidationError(
        'A chat needs at least one finished exchange before it can be published.',
      );
    }

    try {
      return await this.repository.publish(context, {
        chatId,
        messageCount: snapshot.messages.length,
        messageIds,
        shareId: createProductId(),
        snapshot,
        token: createShareToken(),
      });
    } catch (error) {
      // Two clicks can race between the status check and the insert; the
      // partial unique index rejects the loser, which should read as "already
      // published" rather than an error the user has to understand.
      if (error instanceof ShareConflictError) {
        return this.repository.readStatus(context, chatId);
      }
      throw error;
    }
  }

  /** Refreshes the frozen snapshot behind the existing token. */
  async refresh(rawChatId: string): Promise<ChatShareStatus> {
    const context = await this.resolveContext();
    const chatId = this.parseChatId(rawChatId);
    const chat = await this.assertOwnedChat(context, chatId);

    const current = await this.repository.readStatus(context, chatId);
    if (!current.published) throw new ShareNotFoundError();

    const { messageIds, snapshot } = await this.captureSnapshot(context, chatId, chat);
    if (snapshot.messages.length === 0) {
      throw new SharingValidationError(
        'A chat needs at least one finished exchange before it can be published.',
      );
    }

    return this.repository.refresh(context, {
      chatId,
      messageCount: snapshot.messages.length,
      messageIds,
      snapshot,
    });
  }

  async unpublish(rawChatId: string): Promise<ChatShareStatus> {
    const context = await this.resolveContext();
    const chatId = this.parseChatId(rawChatId);
    await this.assertOwnedChat(context, chatId);
    return this.repository.unpublish(context, chatId);
  }

  /** The anonymous read behind the public page. */
  async read(rawToken: string): Promise<SharedChatReadModel> {
    const token = this.parseToken(rawToken);
    const share = await this.repository.readByToken(token);
    if (!share) throw new ShareNotFoundError();
    return this.attachArtifacts(share);
  }

  /**
   * Documents live in their own table, so the snapshot cannot carry them the
   * way it carries text. They are resolved when the page is read instead, which
   * means a share published before they were captured still shows them, and the
   * same snapshot bounds keep the page from gaining a document later.
   */
  private async attachArtifacts(share: SharedChatReadModel): Promise<SharedChatReadModel> {
    const artifactIds = collectReferencedArtifactIds(share.snapshot.messages);
    if (artifactIds.length === 0) return share;

    const records = await this.repository.readShareableArtifacts({
      artifactIds,
      capturedAt: share.snapshot.capturedAt,
      chatId: share.chatId as ProductId,
      messageIds: share.messageIds,
    });

    return {
      ...share,
      artifactsByMessageId: groupArtifactsByMessage({
        messages: share.snapshot.messages,
        records,
      }),
    };
  }

  /** A read that must not count as a page view, used when resolving shared files. */
  async readWithoutCountingView(rawToken: string): Promise<SharedChatReadModel | null> {
    const token = this.parseToken(rawToken);
    return this.repository.findByToken(token);
  }

  /**
   * Copies a shared chat into the caller's workspace and returns the new chat.
   * The copy is independent from that moment on: unpublishing the original
   * leaves it untouched, which is why the share is re-read here rather than
   * trusted from the page.
   */
  async fork(rawToken: string, options: { modelId?: string | null } = {}): Promise<ProductId> {
    const context = await this.resolveContext();
    const token = this.parseToken(rawToken);
    const share = await this.repository.findByToken(token);
    if (!share) throw new ShareNotFoundError();

    const existingFork = await this.repository.findExistingFork(context, share.shareId);
    if (existingFork) return existingFork;

    const messageCount = Math.min(share.messageCount, SHARED_CHAT_MAX_MESSAGES);
    const messageIds = Array.from({ length: messageCount }, () => createProductId());
    const modelId = this.resolveForkModel(share, options.modelId);
    const title = this.buildForkTitle(share.snapshot.chat.title);
    const chatId = createProductId();

    const sourceMessages = await this.repository.listSourceMessages(
      share.workspaceId as ProductId,
      share.chatId as ProductId,
      share.messageIds,
    );
    const messageIdMap = new Map<string, string>();
    sourceMessages.forEach((message, index) => {
      const target = messageIds[index];
      if (target) messageIdMap.set(message.id, target);
    });

    const forkedChatId = await this.repository.fork(context, {
      chatId,
      messageIds,
      modelId,
      title,
      token,
    });

    try {
      await copySharedFilesIntoFork({
        context,
        messageIdMap,
        sourceChatId: share.chatId as ProductId,
        sourceMessageIds: sourceMessages.map(message => message.id),
        sourceWorkspaceId: share.workspaceId as ProductId,
        targetChatId: forkedChatId,
      });
    } catch (cause) {
      // The conversation is already the reader's; media that failed to copy
      // must not turn a successful fork into an error.
      console.error('[share] fork media copy failed:', cause);
    }

    try {
      await copySharedArtifactsIntoFork({
        context,
        messageIdMap,
        sourceChatId: share.chatId as ProductId,
        sourceMessageIds: sourceMessages.map(message => message.id),
        sourceWorkspaceId: share.workspaceId as ProductId,
        targetChatId: forkedChatId,
      });
    } catch (cause) {
      console.error('[share] fork artifact copy failed:', cause);
    }

    return forkedChatId;
  }

  private async captureSnapshot(
    context: ActorContext,
    chatId: ProductId,
    chat: Awaited<ReturnType<typeof this.assertOwnedChat>>,
  ) {
    const page = await chatMessageRepository.listMessages(context, {
      beforePosition: null,
      chatId,
      direction: 'backward',
      limit: SHARED_CHAT_MAX_MESSAGES,
    });

    const files = await this.repository.listChatFiles(chatId);

    return createSharedChatSnapshot({
      capturedAt: new Date().toISOString(),
      chat,
      files,
      messages: page.items,
    });
  }

  private resolveForkModel(share: SharedChatReadModel, requested: string | null | undefined): string {
    if (requested && findModelConfig(requested)) return requested;
    const shared = share.snapshot.chat.modelId;
    if (shared && findModelConfig(shared)) return shared;
    return DEFAULT_MODEL_ID;
  }

  private buildForkTitle(title: string): string {
    const base = cleanChatTitle(title, 'Shared chat').slice(
      0,
      SHARED_CHAT_TITLE_MAX_LENGTH - CONTINUED_SUFFIX.length,
    );
    return `${base}${CONTINUED_SUFFIX}`;
  }

  private parseChatId(rawChatId: string): ProductId {
    try {
      return parseChatId(rawChatId);
    } catch {
      throw new SharingValidationError('The chat identifier is invalid.');
    }
  }

  private parseToken(rawToken: string): string {
    if (!isShareToken(rawToken)) throw new ShareNotFoundError();
    return rawToken;
  }

  private async assertOwnedChat(context: ActorContext, chatId: ProductId) {
    let chat;
    try {
      chat = await chatMessageRepository.readChat(context, chatId);
    } catch {
      throw new ShareNotFoundError();
    }
    if (chat.createdByActorId !== context.actorId) throw new ShareForbiddenError();
    return chat;
  }
}

export const chatSharingService = new ChatSharingService();

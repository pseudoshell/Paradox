export const SHARED_CHAT_SNAPSHOT_VERSION = 1 as const;

/**
 * The maximum number of turns a snapshot will capture. The message listing RPC
 * rejects limits above 200, so a snapshot is the most recent 200 turns rather
 * than an arbitrary prefix of a very long chat.
 */
export const SHARED_CHAT_MAX_MESSAGES = 200;

/** The maximum number of characters a single captured turn may carry. */
export const SHARED_CHAT_MAX_CONTENT_CHARS = 100_000;

export const SHARED_CHAT_TITLE_MAX_LENGTH = 200;

export type SharedChatRole = 'user' | 'assistant' | 'system' | 'tool';

export type SharedChatMode = 'chat' | 'search' | 'research';

export type SharedChatAttachmentKind = 'image' | 'video' | 'audio' | 'pdf' | 'file';

export interface SharedChatAttachment {
  fileId: string;
  kind: SharedChatAttachmentKind;
  mimeType: string;
  name: string;
  size: number;
}

export interface SharedChatMessage {
  id: string;
  role: SharedChatRole;
  position: number;
  content: string;
  modelId: string | null;
  createdAt: string;
  completedAt: string | null;
  sources: Record<string, unknown>[];
  attachments: SharedChatAttachment[];
  /**
   * How many task steps the turn ran. The steps themselves never leave the
   * app: the snapshot is scrubbed, only this count is published.
   */
  taskActions: number;
}

/** The artifact kinds a reader can open, stored as the cloud `kind` values. */
export type SharedChatArtifactKind = 'deep-research-report' | 'markdown-document';

/**
 * A document a frozen turn produced. Artifacts live in their own table rather
 * than in the message, so the reader resolves them separately and keeps them
 * out of the snapshot blob.
 */
export interface SharedChatArtifact {
  id: string;
  kind: SharedChatArtifactKind;
  markdown: string;
  sources: Record<string, unknown>[];
  title: string;
}

/** How many documents one snapshot may open, and how long each may be. */
export const SHARED_CHAT_MAX_ARTIFACTS = 24;
export const SHARED_CHAT_MAX_ARTIFACT_CHARS = 200_000;

export interface SharedChatSnapshot {
  version: typeof SHARED_CHAT_SNAPSHOT_VERSION;
  capturedAt: string;
  chat: {
    id: string;
    title: string;
    modelId: string;
    mode: SharedChatMode;
    createdAt: string;
    updatedAt: string;
  };
  messages: SharedChatMessage[];
}

export interface ChatShareStatus {
  published: boolean;
  shareId: string | null;
  token: string | null;
  messageCount: number;
  publishedAt: string | null;
  snapshotUpdatedAt: string | null;
  viewCount: number;
}

export interface ShareStatusPayload {
  messageCount: number;
  published: boolean;
  publishedAt: string | null;
  shareId: string | null;
  snapshotUpdatedAt: string | null;
  token: string | null;
  /** Absolute link built from the configured public origin. */
  url: string | null;
  viewCount: number;
}

export interface SharedChatReadModel {
  shareId: string;
  /**
   * The documents the frozen turns produced, keyed by message id. Resolved when
   * the page is read rather than stored in the snapshot, so a share published
   * before artifacts were captured still shows them.
   */
  artifactsByMessageId: Record<string, SharedChatArtifact[]>;
  /** The message rows the snapshot froze, in capture order. */
  messageIds: string[];
  chatId: string;
  workspaceId: string;
  snapshot: SharedChatSnapshot;
  snapshotVersion: number;
  messageCount: number;
  publishedAt: string;
  snapshotUpdatedAt: string;
}

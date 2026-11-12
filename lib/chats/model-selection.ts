/**
 * Which model a chat is on.
 *
 * Four different sources can claim to know: the pick someone made in this
 * browser, the model the running turn is using, the chat's in-memory state,
 * and the chat's sidebar metadata. They disagree whenever metadata was cached
 * before the pick was made, and the old code let whichever source read last
 * win — so a chat switched away from and back came up on the model it was
 * created with instead of the one it was left on.
 *
 * This module is the single precedence order, pure so it can be tested.
 */

const MODE_STRINGS = new Set(['chat', 'search', 'research']);

export function isRealModelId(value?: string | null): value is string {
  return Boolean(value && value.trim().length > 0 && !MODE_STRINGS.has(value));
}

export interface ChatModelSources {
  /** The model picked in this browser, which outlives the tab that picked it. */
  selection?: string | null;
  /** The model the in-flight turn is already running on. */
  activeTurnModel?: string | null;
  /**
   * The model the newest assistant message actually ran on. This is the only
   * source that is right on a device with no local state, because the chats
   * row is not rewritten by every persistence path.
   */
  lastMessageModel?: string | null;
  /** The chat's last known model in the in-memory cache. */
  memoryModel?: string | null;
  /** model_id from the sidebar's chat list, which lags a pick until submit. */
  sidebarModel?: string | null;
}

/** The model the newest assistant message ran on, if it recorded one. */
export function latestAssistantModel(
  messages: ReadonlyArray<{ role: string; model?: string | null }>,
): string | undefined {
  for (let index = messages.length - 1; index >= 0; index -= 1) {
    const message = messages[index];
    if (message.role !== 'assistant') continue;
    if (isRealModelId(message.model)) return message.model;
  }
  return undefined;
}

export function resolveChatModelId(sources: ChatModelSources): string | undefined {
  const ordered = [
    sources.selection,
    sources.activeTurnModel,
    sources.lastMessageModel,
    sources.memoryModel,
    sources.sidebarModel,
  ];
  return ordered.find((candidate): candidate is string => isRealModelId(candidate));
}

/**
 * Metadata may fill in a chat nobody has chosen a model for, but it must never
 * overwrite a pick made in this browser.
 */
export function shouldAdoptMetadataModel(
  selection: string | null | undefined,
  metadataModel: string | null | undefined,
): metadataModel is string {
  return !isRealModelId(selection) && isRealModelId(metadataModel);
}

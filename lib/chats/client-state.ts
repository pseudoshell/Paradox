import type {
  CloudChatPage,
  CloudChatSummary,
  CloudMessage,
  CloudMessagePage,
} from './api-contract';

export interface CloudChatHistoryState {
  chats: readonly CloudChatSummary[];
  nextCursor: string | null;
}

export interface CloudMessageTimelineState {
  chatId: string;
  messages: readonly CloudMessage[];
  nextPosition: number | null;
  previousPosition: number | null;
}

export type CloudMessagePagePlacement = 'append' | 'prepend' | 'replace';

export function replaceCloudChatHistory(
  page: CloudChatPage,
): CloudChatHistoryState {
  return {
    chats: deduplicateChats(page.chats),
    nextCursor: page.nextCursor,
  };
}

export function appendCloudChatHistory(
  state: CloudChatHistoryState,
  page: CloudChatPage,
): CloudChatHistoryState {
  return {
    chats: deduplicateChats([...state.chats, ...page.chats]),
    nextCursor: page.nextCursor,
  };
}

export function upsertCloudChat(
  state: CloudChatHistoryState,
  chat: CloudChatSummary,
): CloudChatHistoryState {
  return {
    ...state,
    chats: [chat, ...state.chats.filter((candidate) => candidate.id !== chat.id)],
  };
}

export function removeCloudChat(
  state: CloudChatHistoryState,
  chatId: string,
): CloudChatHistoryState {
  return {
    ...state,
    chats: state.chats.filter((chat) => chat.id !== chatId),
  };
}

export function mergeCloudMessagePage(
  state: CloudMessageTimelineState | null,
  chatId: string,
  page: CloudMessagePage,
  placement: CloudMessagePagePlacement,
): CloudMessageTimelineState {
  if (state && state.chatId !== chatId) {
    throw new Error('Cannot merge messages into a different chat timeline.');
  }
  assertMessagePage(chatId, page.messages);

  if (placement !== 'replace' && !state) {
    throw new Error('A message timeline must be replaced before it can be extended.');
  }

  const currentMessages = state?.messages ?? [];
  const incomingIds = new Set(page.messages.map((message) => message.id));
  const incomingPositions = new Set(
    page.messages.map((message) => message.position),
  );
  const retainedMessages = currentMessages.filter(
    (message) =>
      !incomingIds.has(message.id) && !incomingPositions.has(message.position),
  );

  const messages = placement === 'replace'
    ? page.messages
    : placement === 'prepend'
      ? [...page.messages, ...retainedMessages]
      : [...retainedMessages, ...page.messages];

  assertStrictMessageOrder(messages);

  return {
    chatId,
    messages,
    nextPosition:
      placement === 'prepend' ? state?.nextPosition ?? null : page.nextPosition,
    previousPosition:
      placement === 'append'
        ? state?.previousPosition ?? null
        : page.previousPosition,
  };
}

function deduplicateChats(
  chats: readonly CloudChatSummary[],
): readonly CloudChatSummary[] {
  const seen = new Set<string>();
  return chats.filter((chat) => {
    if (seen.has(chat.id)) return false;
    seen.add(chat.id);
    return true;
  });
}

function assertMessagePage(
  chatId: string,
  messages: readonly CloudMessage[],
): void {
  if (messages.some((message) => message.chatId !== chatId)) {
    throw new Error('The message page contains a message from a different chat.');
  }
  assertStrictMessageOrder(messages);
}

function assertStrictMessageOrder(messages: readonly CloudMessage[]): void {
  for (let index = 1; index < messages.length; index += 1) {
    if (messages[index - 1].position >= messages[index].position) {
      throw new Error('Cloud messages must be strictly ordered by position.');
    }
  }
}

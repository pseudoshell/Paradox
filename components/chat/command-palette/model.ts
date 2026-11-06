import { COMMAND_ACTIONS, type CommandActionId } from './registry.ts';

/**
 * The palette's data, separate from how it is drawn.
 *
 * Everything here is pure so the search and grouping rules can be reasoned
 * about — and tested — without a React tree, and so the component only has to
 * map entries onto rows.
 */

export interface CommandPaletteChat {
  createdAt: number;
  id: string;
  modelMode: string;
  parentChatId?: string | null;
  title: string;
  updatedAt?: number;
}

export type CommandPaletteItem =
  | { type: 'action'; id: CommandActionId; title: string }
  | {
      type: 'chat';
      id: string;
      title: string;
      updatedAt: number;
      createdAt: number;
      parentChatId?: string | null;
    };

export type CommandCategory = 'Actions' | 'Today' | 'Yesterday' | 'Last 7 Days';

export interface CommandPaletteEntry {
  category: CommandCategory;
  key: string;
  item: CommandPaletteItem;
}

/** A chat row as the palette stores it, from a cloud or sidebar record. */
export function toCommandPaletteChat(item: {
  id: string;
  title: string;
  modelId?: string;
  mode?: string;
  parentChatId?: string | null;
  createdAt: string | number;
  updatedAt?: string | number;
}): CommandPaletteChat {
  return {
    createdAt:
      typeof item.createdAt === 'number'
        ? item.createdAt
        : new Date(item.createdAt).getTime(),
    id: item.id,
    modelMode: item.modelId || item.mode || 'chat',
    parentChatId: item.parentChatId ?? null,
    title: item.title,
    updatedAt: item.updatedAt
      ? typeof item.updatedAt === 'number'
        ? item.updatedAt
        : new Date(item.updatedAt).getTime()
      : undefined,
  };
}

/** The actions a query matches, in registry order. */
export function matchCommandActions(query: string): CommandPaletteItem[] {
  const needle = query.trim().toLowerCase();
  const matched = needle
    ? COMMAND_ACTIONS.filter(
        (action) =>
          action.title.toLowerCase().includes(needle) ||
          action.keywords.some((keyword) => keyword.includes(needle)),
      )
    : COMMAND_ACTIONS;
  return matched.map((action) => ({
    id: action.id,
    title: action.title,
    type: 'action' as const,
  }));
}

/** Chats whose title contains the query, newest first. */
export function filterChats(
  chats: readonly CommandPaletteChat[],
  query: string,
): CommandPaletteChat[] {
  const needle = query.trim().toLowerCase();
  if (!needle) return chats.slice(0, 5);
  return chats
    .filter((chat) => chat.title.toLowerCase().includes(needle))
    .sort(
      (a, b) => (b.updatedAt ?? b.createdAt) - (a.updatedAt ?? a.createdAt),
    );
}

/** Merges two chat lists by id, keeping the order of the first. */
export function mergeChats(
  primary: readonly CommandPaletteChat[],
  secondary: readonly CommandPaletteChat[],
): CommandPaletteChat[] {
  if (secondary.length === 0) return [...primary];
  const seen = new Set(primary.map((chat) => chat.id));
  const added = secondary.filter((chat) => !seen.has(chat.id));
  return added.length === 0 ? [...primary] : [...primary, ...added];
}

function chatCategory(
  chat: CommandPaletteChat,
  startOfToday: number,
  startOfYesterday: number,
): Exclude<CommandCategory, 'Actions'> {
  const at = chat.updatedAt ?? chat.createdAt;
  if (at >= startOfToday) return 'Today';
  if (at >= startOfYesterday) return 'Yesterday';
  return 'Last 7 Days';
}

/**
 * The flat list the palette renders, already carrying which section each entry
 * belongs to, so the render pass never recomputes dates or categories.
 */
export function buildEntries(
  actions: readonly CommandPaletteItem[],
  chats: readonly CommandPaletteChat[],
  now: number,
): CommandPaletteEntry[] {
  const entries: CommandPaletteEntry[] = [];

  for (const action of actions) {
    entries.push({
      category: 'Actions',
      item: action,
      key: `${action.type}-${action.id}`,
    });
  }

  const startOfToday = new Date(now);
  startOfToday.setHours(0, 0, 0, 0);
  const startOfYesterday = new Date(startOfToday);
  startOfYesterday.setDate(startOfYesterday.getDate() - 1);
  const todayAt = startOfToday.getTime();
  const yesterdayAt = startOfYesterday.getTime();

  const buckets: Record<'Today' | 'Yesterday' | 'Last 7 Days', CommandPaletteChat[]> = {
    Today: [],
    Yesterday: [],
    'Last 7 Days': [],
  };
  for (const chat of chats) {
    buckets[chatCategory(chat, todayAt, yesterdayAt)].push(chat);
  }

  for (const category of ['Today', 'Yesterday', 'Last 7 Days'] as const) {
    for (const chat of buckets[category]) {
      entries.push({
        category,
        item: {
          createdAt: chat.createdAt,
          id: chat.id,
          parentChatId: chat.parentChatId,
          title: chat.title,
          type: 'chat',
          updatedAt: chat.updatedAt ?? chat.createdAt,
        },
        key: `chat-${chat.id}`,
      });
    }
  }

  return entries;
}

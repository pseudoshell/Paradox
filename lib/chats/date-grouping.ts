import type { GroupedChats, SidebarChatSession } from '@/components/chat/sidebar/types';

export function parseTimestampMs(value: string | number | undefined): number {
  if (value === undefined || value === null) return 0;
  if (typeof value === 'number') return value;
  const parsed = Date.parse(value);
  return Number.isNaN(parsed) ? 0 : parsed;
}

export function groupChatsByDate(
  chats: SidebarChatSession[] | undefined,
  now = new Date(),
): GroupedChats {
  const groups: GroupedChats = {
    Earlier: [],
    Today: [],
    Yesterday: [],
  };
  if (!chats || chats.length === 0) return groups;

  const startOfToday = new Date(now);
  startOfToday.setHours(0, 0, 0, 0);

  const startOfYesterday = new Date(startOfToday);
  startOfYesterday.setDate(startOfYesterday.getDate() - 1);

  chats.forEach((chat) => {
    const rawTime = chat.updatedAt ?? chat.createdAt;
    const chatTimeMs = parseTimestampMs(rawTime);

    if (chatTimeMs >= startOfToday.getTime()) {
      groups.Today.push(chat);
    } else if (chatTimeMs >= startOfYesterday.getTime()) {
      groups.Yesterday.push(chat);
    } else {
      groups.Earlier.push(chat);
    }
  });

  return groups;
}

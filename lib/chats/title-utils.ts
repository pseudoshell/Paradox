export const BRANCH_SUFFIX_REGEX = /(?:\s*[\(\[](?:branch|branched)[\)\]]\s*)+$/i;

export function isBranchSession(chat: {
  parentChatId?: string | null;
  title: string;
}): boolean {
  return Boolean(chat.parentChatId) || BRANCH_SUFFIX_REGEX.test(chat.title);
}

export function cleanChatTitle(title: string | undefined | null, fallback = 'Branch'): string {
  if (!title) return fallback;
  const cleaned = title.replace(BRANCH_SUFFIX_REGEX, '').trim();
  return cleaned || fallback;
}

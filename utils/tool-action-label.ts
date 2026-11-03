const ACRONYM_WORDS = new Set(['ai', 'api', 'db', 'id', 'mcp', 'sql', 'url']);

export const formatToolAction = (toolName: string, integrationKey?: string) => {
  const words = toolName
    .replace(/^(\d+_)+/, '')
    .split(/[-_\s]+/)
    .filter(Boolean);
  const keyWords = integrationKey ? integrationKey.toLowerCase().split(/[-_]+/) : [];
  while (words.length > 1 && keyWords.includes(words[0].toLowerCase())) words.shift();
  if (!words.length) return toolName;
  return words
    .map((word, index) => {
      const lower = word.toLowerCase();
      if (ACRONYM_WORDS.has(lower)) return lower.toUpperCase();
      return index === 0 ? word.charAt(0).toUpperCase() + word.slice(1) : lower;
    })
    .join(' ');
};

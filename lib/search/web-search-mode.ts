/**
 * Web search policy, shared by the browser and the chat route.
 *
 * Search tools are available by default and the model decides whether a turn
 * needs them; a chat can opt out for the current turn, which withholds every
 * search tool instead of merely discouraging them. The mode travels on a
 * request header so the server never accepts a body field as the authority.
 */
export type WebSearchMode = 'auto' | 'off';

export const WEB_SEARCH_MODE_HEADER = 'x-web-search-mode';

export const DEFAULT_WEB_SEARCH_MODE: WebSearchMode = 'auto';

/**
 * Anything unrecognised resolves to the default policy: a missing header, a
 * proxy that strips it, or a stale client must never silently lose search.
 */
export function parseWebSearchMode(value: string | null | undefined): WebSearchMode {
  return value === 'off' ? 'off' : DEFAULT_WEB_SEARCH_MODE;
}

export function webSearchModeFromPreference(searchEnabled: boolean): WebSearchMode {
  return searchEnabled ? 'auto' : 'off';
}

export function webSearchModeAllowsTools(mode: WebSearchMode): boolean {
  return mode === 'auto';
}

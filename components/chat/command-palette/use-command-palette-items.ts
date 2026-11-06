"use client";

import { useEffect, useMemo, useState } from 'react';

import { listCloudChats } from '@/lib/chats/client';
import {
  buildEntries,
  filterChats,
  matchCommandActions,
  mergeChats,
  toCommandPaletteChat,
  type CommandPaletteChat,
  type CommandPaletteEntry,
} from './model';

const SERVER_SEARCH_DELAY_MS = 250;
const SERVER_SEARCH_LIMIT = 20;

/**
 * The rows the palette shows for one query.
 *
 * Local matches appear in the same commit as the keystroke; the account-wide
 * search lands later and is merged in without disturbing what is already on
 * screen. Both lists are rebuilt into entries in one pass, so a keystroke costs
 * a filter over the loaded chats and nothing else.
 */
export function useCommandPaletteItems(
  chats: readonly CommandPaletteChat[],
  searchQuery: string,
): { entries: CommandPaletteEntry[]; isSearchingServer: boolean } {
  const query = searchQuery.trim();
  const [serverMatches, setServerMatches] = useState<CommandPaletteChat[]>([]);
  const [isSearchingServer, setIsSearchingServer] = useState(false);

  useEffect(() => {
    setServerMatches([]);
    if (!query) {
      setIsSearchingServer(false);
      return;
    }

    let active = true;
    setIsSearchingServer(true);
    const controller = new AbortController();
    const timer = window.setTimeout(() => {
      listCloudChats({ limit: SERVER_SEARCH_LIMIT, query, signal: controller.signal })
        .then((page) => {
          if (!active) return;
          setServerMatches(page.chats.map(toCommandPaletteChat));
          setIsSearchingServer(false);
        })
        .catch((error: unknown) => {
          if (!active) return;
          if ((error as { name?: string } | null)?.name === 'AbortError') return;
          setIsSearchingServer(false);
        });
    }, SERVER_SEARCH_DELAY_MS);

    return () => {
      active = false;
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [query]);

  const entries = useMemo(() => {
    const actions = matchCommandActions(query);
    const localChats = filterChats(chats, query);
    const mergedChats = query ? mergeChats(localChats, serverMatches) : localChats;
    return buildEntries(actions, mergedChats, Date.now());
  }, [chats, query, serverMatches]);

  return { entries, isSearchingServer };
}

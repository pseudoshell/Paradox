"use client";

import { useEffect, useMemo, useRef, useState } from 'react';
import { MessageSquare, SearchX } from 'lucide-react';
import { listCloudChats } from '@/lib/chats/client';

import { BranchOffIcon } from '@/components/chat/BranchOffIcon';
import { useSidebarChats } from '@/components/chat/sidebar/use-sidebar-history';
import { EmptyState } from '@/components/ui/empty-state';
import { SearchField } from '@/components/ui/search-field';
import { Spinner } from '@/components/ui/Spinner';
import { cleanChatTitle, isBranchSession } from '@/lib/chats/title-utils';

/** A row is fully prepared up front: no date formatting or title parsing per keystroke. */
interface SearchRow {
  dateLabel: string;
  id: string;
  isBranch: boolean;
  sortKey: number;
  title: string;
}

const SERVER_SEARCH_LIMIT = 30;
const SEARCH_DEBOUNCE_MS = 250;
const NO_ROWS: SearchRow[] = [];

function toTimestamp(value: string | number | undefined): number {
  if (value === undefined) return 0;
  return typeof value === 'number' ? value : new Date(value).getTime();
}

function formatDate(timestamp: number): string {
  const date = new Date(timestamp);
  const day = date.getDate();
  const month = date.toLocaleString('en-US', { month: 'short' });
  if (date.getFullYear() === new Date().getFullYear()) {
    return `${day} ${month}`;
  }
  return `${day} ${month} ${date.getFullYear()}`;
}

function toSearchRow(chat: {
  createdAt: string | number;
  id: string;
  parentChatId?: string | null;
  title: string;
  updatedAt?: string | number;
}): SearchRow {
  const updated = toTimestamp(chat.updatedAt ?? chat.createdAt);
  return {
    dateLabel: formatDate(updated),
    id: chat.id,
    isBranch: isBranchSession(chat),
    sortKey: updated,
    title: cleanChatTitle(chat.title),
  };
}

/** Splits a title so the part matching the query carries the full-contrast ink. */
function HighlightedTitle({ title, query }: { title: string; query: string }) {
  const needle = query.trim().toLowerCase();
  const index = needle ? title.toLowerCase().indexOf(needle) : -1;

  if (index < 0) {
    return <span className="text-foreground/80">{title}</span>;
  }

  return (
    <>
      <span className="text-foreground/50">{title.slice(0, index)}</span>
      <span className="text-foreground">{title.slice(index, index + needle.length)}</span>
      <span className="text-foreground/50">{title.slice(index + needle.length)}</span>
    </>
  );
}

interface SearchPageContentProps {
  onSelectChat: (chatId: string) => void;
}

export function SearchPageContent({ onSelectChat }: SearchPageContentProps) {
  const { chats: historyChats } = useSidebarChats();
  const [query, setQuery] = useState('');
  const [serverSearch, setServerSearch] = useState<{ query: string; rows: SearchRow[] } | null>(null);
  const [isSearchingServer, setIsSearchingServer] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);

  const trimmedQuery = query.trim();

  useEffect(() => {
    if (window.matchMedia('(hover: none)').matches) return;
    const timer = setTimeout(() => inputRef.current?.focus(), 300);
    return () => clearTimeout(timer);
  }, []);

  // The sidebar's cached list is the local half of the search; only a query
  // that the browser cannot answer on its own reaches the server.
  const recentRows = useMemo(
    () => (historyChats ?? []).map((chat) => toSearchRow(chat)),
    [historyChats],
  );

  const localRows = useMemo(() => {
    if (!trimmedQuery) return recentRows;
    const needle = trimmedQuery.toLowerCase();
    return recentRows.filter((row) => row.title.toLowerCase().includes(needle));
  }, [recentRows, trimmedQuery]);

  useEffect(() => {
    if (!trimmedQuery) return;

    const controller = new AbortController();
    const timer = setTimeout(() => {
      setIsSearchingServer(true);
      listCloudChats({ query: trimmedQuery, limit: SERVER_SEARCH_LIMIT, signal: controller.signal })
        .then((page) => {
          setServerSearch({ query: trimmedQuery, rows: page.chats.map((chat) => toSearchRow(chat)) });
          setIsSearchingServer(false);
        })
        .catch(() => {
          // A superseded request leaves its spinner off; only the query key
          // decides whether its rows are allowed to render.
          setIsSearchingServer(false);
        });
    }, SEARCH_DEBOUNCE_MS);

    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [trimmedQuery]);

  const rows = useMemo(() => {
    // Server rows only count for the query that produced them.
    const serverRows = serverSearch?.query === trimmedQuery ? serverSearch.rows : NO_ROWS;
    if (!trimmedQuery || serverRows.length === 0) return localRows;
    const seen = new Set(localRows.map((row) => row.id));
    const merged = [...localRows, ...serverRows.filter((row) => !seen.has(row.id))];
    return merged.sort((a, b) => b.sortKey - a.sortKey);
  }, [localRows, serverSearch, trimmedQuery]);

  const isHistoryLoading = historyChats === undefined;

  return (
    <div className="mx-auto flex h-full w-full max-w-xl flex-col gap-4 px-4 pt-3">
      <SearchField
        size="lg"
        className="sm:w-full"
        value={query}
        onChange={setQuery}
        placeholder="Search conversations"
        inputRef={inputRef}
      />

      <div className="flex min-h-4 shrink-0 items-center justify-between px-1">
        <p className="text-[11px] font-semibold uppercase leading-4 tracking-[0.08em] text-foreground/45">
          {trimmedQuery ? 'Results' : 'Recent'}
        </p>
        <span className="flex min-w-[46px] items-center justify-end gap-2 text-[11px] leading-4 text-foreground/40">
          {isSearchingServer ? <Spinner className="h-3.5 w-3.5" /> : null}
          <span className="tabular-nums">{rows.length}</span>
        </span>
      </div>

      <div className="no-scrollbar min-h-0 flex-1 overflow-y-auto pb-4">
        {rows.length > 0 ? (
          <div className="flex flex-col gap-px">
            {rows.map((row) => (
              <button
                key={row.id}
                type="button"
                onClick={() => onSelectChat(row.id)}
                className="group flex h-11 w-full items-center justify-between gap-4 rounded-[10px] px-3 text-left outline-none transition-colors duration-fast hover:bg-foreground/[0.04] focus-visible:bg-foreground/[0.04]"
              >
                <span className="flex min-w-0 flex-1 items-center gap-1.5">
                  <span className="truncate text-[14px] leading-5">
                    <HighlightedTitle title={row.title} query={trimmedQuery} />
                  </span>
                  {row.isBranch ? (
                    <span
                      className="shrink-0 text-foreground/30 transition-colors group-hover:text-foreground/50"
                      title="Branched conversation"
                    >
                      <BranchOffIcon className="h-3.5 w-3.5" />
                    </span>
                  ) : null}
                </span>
                <span className="shrink-0 text-[12px] tabular-nums leading-4 text-foreground/40">
                  {row.dateLabel}
                </span>
              </button>
            ))}
          </div>
        ) : (
          <EmptyState
            icon={trimmedQuery ? SearchX : MessageSquare}
            title={
              isHistoryLoading
                ? 'Loading conversations'
                : trimmedQuery
                  ? 'No conversations match'
                  : 'No conversations yet'
            }
            description={
              isHistoryLoading
                ? undefined
                : trimmedQuery
                  ? 'Try a different word, or clear the search to see recent chats.'
                  : 'Chats you start will show up here.'
            }
            isLoading={isHistoryLoading}
            className="mt-2 min-h-[240px]"
          />
        )}
      </div>
    </div>
  );
}

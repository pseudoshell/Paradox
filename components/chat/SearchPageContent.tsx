"use client";

import { useEffect, useRef, useState } from 'react';
import { MessageSquare, SearchX } from 'lucide-react';
import { listCloudChats } from '@/lib/chats/client';

import { BranchOffIcon } from '@/components/chat/BranchOffIcon';
import { EmptyState } from '@/components/ui/empty-state';
import { SearchField } from '@/components/ui/search-field';
import { Spinner } from '@/components/ui/Spinner';
import { cleanChatTitle, isBranchSession } from '@/lib/chats/title-utils';

interface SearchChatResult {
  createdAt: number;
  id: string;
  parentChatId?: string | null;
  title: string;
  updatedAt?: number;
}

interface SearchPageContentProps {
  onSelectChat: (chatId: string) => void;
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

export function SearchPageContent({ onSelectChat }: SearchPageContentProps) {
  const [query, setQuery] = useState('');
  const [chats, setChats] = useState<SearchChatResult[]>([]);
  const [results, setResults] = useState<SearchChatResult[]>([]);
  const [isSearchingServer, setIsSearchingServer] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const t = window.matchMedia('(hover: none)').matches
      ? 0
      : setTimeout(() => inputRef.current?.focus(), 300);
    return () => clearTimeout(t as number);
  }, []);

  useEffect(() => {
    let active = true;
    listCloudChats({ limit: 50 })
      .then((page) => {
        if (!active) return;
        setChats(
          page.chats.map((c) => ({
            createdAt: new Date(c.createdAt).getTime(),
            id: c.id,
            parentChatId: c.parentChatId ?? null,
            title: c.title,
            updatedAt: new Date(c.updatedAt).getTime(),
          })),
        );
      })
      .catch(() => {});

    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    const trimmed = query.trim();
    if (!trimmed) {
      setResults(chats);
      setIsSearchingServer(false);
      return;
    }

    const lower = trimmed.toLowerCase();
    const local = chats.filter((chat) => chat.title.toLowerCase().includes(lower));
    setResults(local);

    setIsSearchingServer(true);
    const controller = new AbortController();
    const timer = setTimeout(() => {
      listCloudChats({ query: trimmed, limit: 30, signal: controller.signal })
        .then((page) => {
          const serverMatches: SearchChatResult[] = page.chats.map((c) => ({
            createdAt: new Date(c.createdAt).getTime(),
            id: c.id,
            parentChatId: c.parentChatId ?? null,
            title: c.title,
            updatedAt: new Date(c.updatedAt).getTime(),
          }));
          setResults((current) => {
            const existing = new Set(current.map((c) => c.id));
            const newOnes = serverMatches.filter((c) => !existing.has(c.id));
            if (newOnes.length === 0) return current;
            return [...current, ...newOnes].sort(
              (a, b) => (b.updatedAt ?? b.createdAt) - (a.updatedAt ?? a.createdAt),
            );
          });
          setIsSearchingServer(false);
        })
        .catch((err) => {
          if (err?.name === 'AbortError') return;
          setIsSearchingServer(false);
        });
    }, 250);

    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [query, chats]);

  const formatDate = (timestamp: number) => {
    const date = new Date(timestamp);
    const now = new Date();
    const day = date.getDate();
    const month = date.toLocaleString('en-US', { month: 'short' });
    if (date.getFullYear() === now.getFullYear()) {
      return `${day} ${month}`;
    }
    return `${day} ${month} ${date.getFullYear()}`;
  };

  const trimmedQuery = query.trim();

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
        <span className="flex items-center gap-2 text-[11px] leading-4 text-foreground/40">
          {isSearchingServer ? <Spinner className="h-3.5 w-3.5" /> : null}
          <span className="tabular-nums">{results.length}</span>
        </span>
      </div>

      <div className="no-scrollbar min-h-0 flex-1 overflow-y-auto pb-4">
        {results.length > 0 ? (
          <div className="flex flex-col gap-px">
            {results.map((chat) => {
              const isBranch = isBranchSession(chat);
              const displayTitle = cleanChatTitle(chat.title);

              return (
                <button
                  key={chat.id}
                  type="button"
                  onClick={() => onSelectChat(chat.id)}
                  className="group flex h-11 w-full items-center justify-between gap-4 rounded-[10px] px-3 text-left outline-none transition-colors duration-fast hover:bg-foreground/[0.04] focus-visible:bg-foreground/[0.04]"
                >
                  <span className="flex min-w-0 flex-1 items-center gap-1.5">
                    <span className="truncate text-[14px] leading-5">
                      <HighlightedTitle title={displayTitle} query={trimmedQuery} />
                    </span>
                    {isBranch ? (
                      <span
                        className="shrink-0 text-foreground/30 transition-colors group-hover:text-foreground/50"
                        title="Branched conversation"
                      >
                        <BranchOffIcon className="h-3.5 w-3.5" />
                      </span>
                    ) : null}
                  </span>
                  <span className="shrink-0 text-[12px] tabular-nums leading-4 text-foreground/40">
                    {formatDate(chat.updatedAt ?? chat.createdAt)}
                  </span>
                </button>
              );
            })}
          </div>
        ) : (
          <EmptyState
            icon={trimmedQuery ? SearchX : MessageSquare}
            title={trimmedQuery ? 'No conversations match' : 'No conversations yet'}
            description={
              trimmedQuery
                ? 'Try a different word, or clear the search to see recent chats.'
                : 'Chats you start will show up here.'
            }
            className="mt-2 min-h-[240px]"
          />
        )}
      </div>
    </div>
  );
}

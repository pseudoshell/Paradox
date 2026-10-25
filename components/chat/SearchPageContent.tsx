"use client";

import { useEffect, useRef, useState } from 'react';
import { Search, X, Loader2 } from 'lucide-react';
import { listCloudChats } from '@/lib/chats/client';

import { BranchOffIcon } from '@/components/chat/BranchOffIcon';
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

  return (
    <div className="w-full max-w-xl mx-auto px-4 pt-3 flex flex-col h-full">
      <div className="relative flex items-center mb-6">
        <Search className="absolute inset-y-0 left-3.5 my-auto w-4 h-4 text-muted-foreground" />
        <input
          className="w-full pl-10 pr-10 py-2.5 bg-muted/40 hover:bg-muted/60 focus:bg-background border border-border/40 focus:border-border rounded-full text-base sm:text-[17px] outline-none transition-all placeholder:text-muted-foreground/60 shadow-sm"
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Search conversations..."
          ref={inputRef}
          type="text"
          value={query}
        />
        {isSearchingServer && (
          <div className="absolute inset-y-0 right-9 my-auto h-fit">
            <Loader2 className="w-4 h-4 animate-spin text-muted-foreground" />
          </div>
        )}
        {query && (
          <button
            className="absolute inset-y-0 right-3 my-auto h-fit text-muted-foreground hover:text-foreground p-0.5 rounded-full hover:bg-muted"
            onClick={() => setQuery('')}
          >
            <X className="w-3.5 h-3.5" />
          </button>
        )}
      </div>

      <div className="flex-1 overflow-y-auto sidebar-scroll space-y-1 pr-1">
        {results.length > 0 ? (
          results.map((chat) => {
            const isBranch = isBranchSession(chat);
            const displayTitle = cleanChatTitle(chat.title);

            return (
              <button
                className="w-full text-left px-3.5 py-3 rounded-xl hover:bg-muted/60 flex items-center justify-between group transition-colors"
                key={chat.id}
                onClick={() => onSelectChat(chat.id)}
              >
                <div className="flex items-center gap-1.5 min-w-0 flex-1 pr-4">
                  <span className="text-sm font-medium text-foreground/90 group-hover:text-foreground truncate">
                    {displayTitle}
                  </span>
                  {isBranch && (
                    <span className="flex-shrink-0 text-muted-foreground/60 transition-colors group-hover:text-muted-foreground" title="Branched conversation">
                      <BranchOffIcon className="h-3.5 w-3.5" />
                    </span>
                  )}
                </div>
                <span className="text-xs text-muted-foreground/60 shrink-0 font-normal">
                  {formatDate(chat.updatedAt ?? chat.createdAt)}
                </span>
              </button>
            );
          })
        ) : (
          <div className="text-center py-12 text-sm text-muted-foreground/60">
            {query ? 'No conversations match your search' : 'No conversations found'}
          </div>
        )}
      </div>
    </div>
  );
}

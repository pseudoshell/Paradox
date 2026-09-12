"use client";

import { useEffect, useRef, useState } from 'react';
import { Search, X } from 'lucide-react';
import { listCloudChats } from '@/lib/chats/client';

interface SearchChatResult {
  createdAt: number;
  id: string;
  parentChatId?: string | null;
  title: string;
  updatedAt?: number;
}

function BranchOffIcon({ className }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      className={className}
      aria-hidden="true"
    >
      <path
        d="M6.02,5.78m0,15.31V4.55m0,0v-1.91m0,3.14v-1.23m0,1.23c0,1.61,1.21,3.11,3.2,3.94l4.58,1.92c1.98,.83,3.2,2.32,3.2,3.94v3.84"
        stroke="currentColor"
        strokeWidth="1.75"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <path
        d="M20.53,17.59l-3.41,3.66-3.66-3.41"
        stroke="currentColor"
        strokeWidth="1.75"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

interface SearchPageContentProps {
  onSelectChat: (chatId: string) => void;
}

export function SearchPageContent({ onSelectChat }: SearchPageContentProps) {
  const [query, setQuery] = useState('');
  const [chats, setChats] = useState<SearchChatResult[]>([]);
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

  const results = chats.filter((chat) => {
    if (!query.trim()) return true;
    return chat.title.toLowerCase().includes(query.toLowerCase());
  });

  const formatDate = (timestamp: number) => {
    const date = new Date(timestamp);
    const now = new Date();
    if (date.toDateString() === now.toDateString()) {
      return date.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
    }
    return date.toLocaleDateString([], { month: 'short', day: 'numeric' });
  };

  return (
    <div className="flex flex-col h-full px-4 pt-4 pb-2 select-none">
      <div className="relative mb-3 flex-shrink-0">
        <Search className="absolute left-3.5 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground pointer-events-none" />
        <input
          ref={inputRef}
          type="text"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Search conversations..."
          className="w-full bg-muted/50 text-foreground placeholder:text-muted-foreground/60 text-sm rounded-xl pl-9 pr-8 py-2.5 outline-none border border-transparent focus:border-border transition-all duration-200"
        />
        {query && (
          <button
            className="absolute right-3 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground p-0.5 rounded-full hover:bg-muted"
            onClick={() => setQuery('')}
          >
            <X className="w-3.5 h-3.5" />
          </button>
        )}
      </div>

      <div className="flex-1 overflow-y-auto sidebar-scroll space-y-1 pr-1">
        {results.length > 0 ? (
          results.map((chat) => {
            const isBranch = Boolean(chat.parentChatId) || /(?:\s*[\(\[](?:branch|branched)[\)\]]\s*)+$/i.test(chat.title);
            const cleanTitle = chat.title.replace(/(?:\s*[\(\[](?:branch|branched)[\)\]]\s*)+$/i, '').trim();
            const displayTitle = cleanTitle || 'Branch';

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

'use client';

import { memo, useMemo } from 'react';
import { useMessageContent } from '@/components/chat/message/use-message-content';
import { MessageMarkdown } from '@/components/chat/message/markdown-renderer';
import { SourceList, dedupeSources } from '@/components/chat/SourceList';
import { cn } from '@/lib/utils';
import type { SharedChatMessage } from '@/lib/sharing/types';

interface SharedMessageProps {
  index: number;
  message: SharedChatMessage;
}

export const SharedMessage = memo(function SharedMessage({ index, message }: SharedMessageProps) {
  const parsed = useMessageContent(message.content);
  const sources = useMemo(() => {
    const results = parsed.searchData?.results ?? [];
    return dedupeSources(
      results.map(result => ({
        content: result.content,
        title: result.title,
        url: result.url,
      })),
    );
  }, [parsed.searchData]);

  if (message.role === 'user') {
    return (
      <article className="mb-8 flex justify-end" aria-label={`Message ${index + 1}, you`}>
        <div className="max-w-[85%] whitespace-pre-wrap rounded-3xl bg-secondary px-4 py-3 text-[15px] leading-7 text-foreground sm:max-w-[75%]">
          {message.content}
        </div>
      </article>
    );
  }

  return (
    <article className={cn('mb-10', message.role === 'system' && 'opacity-70')} aria-label={`Message ${index + 1}, assistant`}>
      {parsed.thinking && (
        <details className="mb-4 rounded-2xl border border-white/[0.06] bg-white/[0.02] px-4 py-3">
          <summary className="cursor-pointer select-none text-xs font-medium uppercase tracking-wide text-muted-foreground">
            Reasoning
          </summary>
          <div className="mt-3 whitespace-pre-wrap text-sm leading-6 text-muted-foreground">
            {parsed.thinking}
          </div>
        </details>
      )}
      {parsed.mainContent.trim() ? (
        <div className="text-[15px] leading-7 text-foreground">
          <MessageMarkdown
            content={parsed.mainContent}
            searchMap={parsed.searchMap}
            isStreaming={false}
            messageContent={message.content}
          />
        </div>
      ) : (
        <p className="text-sm text-muted-foreground">
          This response has no text to show.
        </p>
      )}
      {sources.length > 0 && (
        <div className="mt-6 overflow-hidden rounded-2xl border border-white/[0.06]">
          <SourceList sources={sources} />
        </div>
      )}
    </article>
  );
});

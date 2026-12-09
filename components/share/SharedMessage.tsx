'use client';

import { memo, useMemo } from 'react';
import { FileText, Film, Music, Paperclip } from 'lucide-react';
import { useMessageContent } from '@/components/chat/message/use-message-content';
import { MessageMarkdown } from '@/components/chat/message/markdown-renderer';
import { dedupeSources } from '@/components/chat/SourceList';
import { SharedSources } from './SharedSources';
import { SharedTaskSummary } from './SharedTaskSummary';
import { cn } from '@/lib/utils';
import type { SharedChatAttachment, SharedChatMessage } from '@/lib/sharing/types';

interface SharedMessageProps {
  index: number;
  message: SharedChatMessage;
  modelId: string;
  signedIn: boolean;
  token: string;
}

export const SharedMessage = memo(function SharedMessage({
  index,
  message,
  modelId,
  signedIn,
  token,
}: SharedMessageProps) {
  const parsed = useMessageContent(message.content);
  const sources = useMemo(() => {
    // The snapshot carries the sources the answer cited. Older snapshots and
    // messages that only embedded citations in their markup fall back to the
    // parsed stream, so a shared answer never loses its references.
    const frozen = (message.sources ?? [])
      .map(source => ({
        content: String(source.content ?? source.snippet ?? ''),
        title: String(source.title ?? ''),
        url: String(source.url ?? ''),
      }))
      .filter(source => /^https?:\/\//i.test(source.url));

    if (frozen.length > 0) return dedupeSources(frozen);

    const results = parsed.searchData?.results ?? [];
    return dedupeSources(
      results.map(result => ({
        content: result.content,
        title: result.title,
        url: result.url,
      })),
    );
  }, [message.sources, parsed.searchData]);

  const attachments = message.attachments ?? [];

  if (message.role === 'user') {
    return (
      <article className="mb-8 flex justify-end" aria-label={`Message ${index + 1}, you`}>
        <div className="flex max-w-[85%] flex-col items-end gap-3 sm:max-w-[75%]">
          {attachments.length > 0 && (
            <SharedAttachments attachments={attachments} align="end" token={token} />
          )}
          <div className="whitespace-pre-wrap rounded-3xl bg-secondary px-4 py-3 text-[15px] leading-7 text-foreground">
            {message.content}
          </div>
        </div>
      </article>
    );
  }

  return (
    <article
      className={cn('mb-10', message.role === 'system' && 'opacity-70')}
      aria-label={`Message ${index + 1}, assistant`}
    >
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
      {(message.taskActions ?? 0) > 0 && (
        <SharedTaskSummary
          actions={message.taskActions}
          modelId={modelId}
          signedIn={signedIn}
          token={token}
        />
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
        <p className="text-sm text-muted-foreground">This response has no text to show.</p>
      )}
      {attachments.length > 0 && (
        <SharedAttachments attachments={attachments} align="start" token={token} />
      )}
      <SharedSources sources={sources} />
    </article>
  );
});

function SharedAttachments({
  align,
  attachments,
  token,
}: {
  align: 'start' | 'end';
  attachments: SharedChatAttachment[];
  token: string;
}) {
  const images = attachments.filter(attachment => attachment.kind === 'image');
  const media = attachments.filter(
    attachment => attachment.kind === 'video' || attachment.kind === 'audio',
  );
  const documents = attachments.filter(
    attachment =>
      attachment.kind !== 'image' &&
      attachment.kind !== 'video' &&
      attachment.kind !== 'audio',
  );

  return (
    <div
      className={cn(
        'mt-4 flex w-full flex-col gap-3',
        align === 'end' ? 'items-end' : 'items-start',
      )}
    >
      {images.length > 0 && (
        <div className="flex flex-wrap gap-2">
          {images.map(image => (
            <a href={fileUrl(token, image.fileId)} key={image.fileId} target="_blank" rel="noopener noreferrer">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                alt={image.name}
                className="max-h-72 w-auto max-w-full rounded-2xl border border-white/[0.08] object-cover"
                loading="lazy"
                src={fileUrl(token, image.fileId)}
              />
            </a>
          ))}
        </div>
      )}

      {media.map(attachment => (
        <div
          className="w-full max-w-md overflow-hidden rounded-2xl border border-white/[0.08]"
          key={attachment.fileId}
        >
          {attachment.kind === 'video' ? (
            <video className="w-full" controls preload="metadata" src={fileUrl(token, attachment.fileId)} />
          ) : (
            <audio className="w-full" controls preload="metadata" src={fileUrl(token, attachment.fileId)} />
          )}
        </div>
      ))}

      {documents.map(attachment => (
        <a
          className="inline-flex max-w-full items-center gap-2 rounded-full border border-white/[0.08] bg-white/[0.03] px-3 py-2 text-xs text-foreground transition-colors hover:bg-white/[0.06]"
          href={fileUrl(token, attachment.fileId)}
          key={attachment.fileId}
          rel="noopener noreferrer"
          target="_blank"
        >
          {attachment.kind === 'pdf' ? (
            <FileText className="size-3.5 shrink-0" />
          ) : attachment.kind === 'video' ? (
            <Film className="size-3.5 shrink-0" />
          ) : attachment.kind === 'audio' ? (
            <Music className="size-3.5 shrink-0" />
          ) : (
            <Paperclip className="size-3.5 shrink-0" />
          )}
          <span className="truncate">{attachment.name}</span>
          <span className="shrink-0 text-muted-foreground">{formatBytes(attachment.size)}</span>
        </a>
      ))}
    </div>
  );
}

function fileUrl(token: string, fileId: string): string {
  return `/share/${encodeURIComponent(token)}/file/${encodeURIComponent(fileId)}`;
}

function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '';
  const units = ['B', 'KB', 'MB', 'GB'];
  const exponent = Math.min(Math.floor(Math.log(bytes) / Math.log(1024)), units.length - 1);
  const value = bytes / 1024 ** exponent;
  return `${value >= 10 || exponent === 0 ? Math.round(value) : value.toFixed(1)} ${units[exponent]}`;
}

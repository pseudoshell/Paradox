'use client';

import { memo, useMemo, useState } from 'react';
import { FileText, Film, ImageIcon, Music } from 'lucide-react';
import { ArtifactCard } from '@/components/artifacts/ArtifactCard';
import { useMessageContent } from '@/components/chat/message/use-message-content';
import { MessageMarkdown } from '@/components/chat/message/markdown-renderer';
import { formatFileSize } from '@/components/chat/message/AttachmentPill';
import {
  MediaViewerModal,
  type MediaViewerTarget,
} from '@/components/chat/message/MediaViewerModal';
import { dedupeSources } from '@/components/chat/SourceList';
import { SharedArtifactReader } from './SharedArtifactReader';
import { SharedSources } from './SharedSources';
import { SharedTaskSummary } from './SharedTaskSummary';
import { cn } from '@/lib/utils';
import type {
  SharedChatArtifact,
  SharedChatAttachment,
  SharedChatMessage,
} from '@/lib/sharing/types';

interface SharedMessageProps {
  artifacts?: SharedChatArtifact[];
  index: number;
  message: SharedChatMessage;
  modelId: string;
  signedIn: boolean;
  token: string;
}

const wordFormatter = new Intl.NumberFormat('en-US');

export const SharedMessage = memo(function SharedMessage({
  artifacts: messageArtifacts,
  index,
  message,
  modelId,
  signedIn,
  token,
}: SharedMessageProps) {
  const parsed = useMessageContent(message.content);
  const [openArtifact, setOpenArtifact] = useState<SharedChatArtifact | null>(null);
  /**
   * Reports travel inside the message as markdown, so a shared turn still has
   * its document even when the artifact row is gone. The stored rows come
   * second and are dropped when the inline copy already shows the same text.
   */
  const artifacts = useMemo(() => {
    const list: SharedChatArtifact[] = [];
    if (parsed.artifact?.markdown.trim()) {
      list.push({
        id: `inline-${message.id}`,
        kind: 'deep-research-report',
        markdown: parsed.artifact.markdown,
        sources: [],
        title: parsed.artifact.title,
      });
    }
    for (const artifact of messageArtifacts ?? []) {
      const shown = list.some(
        existing =>
          existing.title === artifact.title
          && existing.markdown.trim().slice(0, 400) === artifact.markdown.trim().slice(0, 400),
      );
      if (!shown) list.push(artifact);
    }
    return list;
  }, [message.id, messageArtifacts, parsed.artifact]);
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
        <div className="flex min-w-0 max-w-[85%] flex-col items-end gap-3 sm:max-w-[75%]">
          {attachments.length > 0 && (
            <SharedAttachments attachments={attachments} align="end" token={token} />
          )}
          <div className="max-w-full whitespace-pre-wrap break-words [overflow-wrap:anywhere] rounded-3xl bg-secondary px-4 py-3 text-[15px] leading-7 text-foreground">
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
        <details className="mb-4 rounded-2xl border border-black/[0.06] bg-black/[0.02] dark:border-white/[0.06] dark:bg-white/[0.02] px-4 py-3">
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
      {artifacts.length > 0 && (
        <div className="flex flex-col items-start">
          {artifacts.map(artifact => (
            <ArtifactCard
              key={artifact.id}
              title={artifact.title}
              state="ready"
              onOpen={() => setOpenArtifact(artifact)}
              loaderLabel="Opening document"
              ariaLabel={`Open ${artifactLabel(artifact)}: ${artifact.title}`}
              meta={
                <>
                  <span className="shrink-0">{artifactMetaLabel(artifact)}</span>
                  {wordCount(artifact.markdown) > 0 && (
                    <span className="shrink-0 text-foreground/45">
                      · {wordFormatter.format(wordCount(artifact.markdown))} words
                    </span>
                  )}
                </>
              }
            />
          ))}
        </div>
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
      <SharedArtifactReader
        artifact={openArtifact}
        onClose={() => setOpenArtifact(null)}
      />
    </article>
  );
});

function artifactLabel(artifact: SharedChatArtifact): string {
  return artifact.kind === 'deep-research-report' ? 'research report' : 'document';
}

function artifactMetaLabel(artifact: SharedChatArtifact): string {
  return artifact.kind === 'deep-research-report' ? 'Research report' : 'Document';
}

function wordCount(markdown: string): number {
  return markdown.trim() ? markdown.trim().split(/\s+/).length : 0;
}

function SharedAttachments({
  align,
  attachments,
  token,
}: {
  align: 'start' | 'end';
  attachments: SharedChatAttachment[];
  token: string;
}) {
  const [viewerMedia, setViewerMedia] = useState<MediaViewerTarget | null>(null);

  return (
    <div
      className={cn(
        'mt-4 flex w-full flex-wrap gap-2',
        align === 'end' ? 'justify-end' : 'justify-start',
      )}
    >
      {attachments.map(attachment => {
        const Icon = ICONS[attachment.kind];
        const label = LABELS[attachment.kind];
        const size = formatFileSize(attachment.size);

        return (
          <button
            key={attachment.fileId}
            type="button"
            aria-label={`Open ${attachment.name}`}
            onClick={() =>
              setViewerMedia({
                category: CATEGORIES[attachment.kind],
                mimeType: attachment.mimeType,
                name: attachment.name,
                size: attachment.size,
                url: fileUrl(token, attachment.fileId),
              })
            }
            className="group inline-flex max-w-full cursor-pointer items-center gap-3 rounded-[9px] bg-foreground/[0.035] px-3.5 py-2.5 text-left transition-colors duration-150 hover:bg-foreground/[0.06] active:bg-foreground/[0.075] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            <span className="flex size-5 shrink-0 items-center justify-center text-muted-foreground">
              <Icon className="size-4" strokeWidth={1.7} />
            </span>
            <span className="min-w-0">
              <span className="block truncate text-[13px] font-medium leading-5 text-foreground">
                {attachment.name}
              </span>
              <span className="mt-0.5 flex min-w-0 items-center gap-1.5 text-[12px] leading-4 text-foreground/60">
                <span className="shrink-0">{label}</span>
                {size && <span className="shrink-0 text-foreground/45">· {size}</span>}
              </span>
            </span>
          </button>
        );
      })}

      <MediaViewerModal
        isOpen={Boolean(viewerMedia)}
        onClose={() => setViewerMedia(null)}
        media={viewerMedia}
      />
    </div>
  );
}

const CATEGORIES = {
  audio: 'audio',
  file: 'document',
  image: 'image',
  pdf: 'pdf',
  video: 'video',
} as const;

const ICONS = {
  audio: Music,
  file: FileText,
  image: ImageIcon,
  pdf: FileText,
  video: Film,
} as const;

const LABELS = {
  audio: 'Audio',
  file: 'File',
  image: 'Image',
  pdf: 'PDF',
  video: 'Video',
} as const;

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

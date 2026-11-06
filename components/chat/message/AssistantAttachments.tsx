'use client';

import { memo, useCallback, useState } from 'react';
import {
  ArrowUpRight,
  Code2,
  FileText,
  Film,
  ImageIcon,
  Loader2,
  Music,
} from 'lucide-react';
import { MediaViewerModal, type MediaViewerTarget } from './MediaViewerModal';
import { resolveMediaUrl } from '@/lib/attachments/media-loader';
import type { AttachmentDescriptor } from '@/lib/attachments/types';

interface AssistantAttachmentsProps {
  attachments: readonly AttachmentDescriptor[];
}

function formatSize(bytes?: number): string {
  if (!bytes) return '';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function categoryOf(attachment: Partial<AttachmentDescriptor>): AttachmentDescriptor['category'] {
  if (attachment.category) return attachment.category;
  const mimeType = attachment.mimeType ?? '';
  if (mimeType.startsWith('image/')) return 'image';
  if (mimeType.startsWith('video/')) return 'video';
  if (mimeType.startsWith('audio/')) return 'audio';
  if (mimeType === 'application/pdf') return 'pdf';
  return 'document';
}

function iconFor(category: AttachmentDescriptor['category']) {
  switch (category) {
    case 'image': return ImageIcon;
    case 'video': return Film;
    case 'audio': return Music;
    case 'code': return Code2;
    case 'pdf': return FileText;
    default: return FileText;
  }
}

function labelFor(category: AttachmentDescriptor['category']): string {
  switch (category) {
    case 'image': return 'Image';
    case 'video': return 'Video';
    case 'audio': return 'Audio';
    case 'code': return 'Code';
    case 'pdf': return 'PDF';
    default: return 'Document';
  }
}

/**
 * The files an answer brings back, in the same pill an artifact opens from: a
 * muted icon, the name, a quiet meta line, and an arrow that says it opens
 * something. The bytes are fetched only when a file is opened, so a long chat
 * with many screenshots still loads as fast as a text-only one.
 */
export const AssistantAttachments = memo(function AssistantAttachments({
  attachments,
}: AssistantAttachmentsProps) {
  const [viewerMedia, setViewerMedia] = useState<MediaViewerTarget | null>(null);
  const [loadingKey, setLoadingKey] = useState<string | null>(null);

  const openAttachment = useCallback(async (attachment: AttachmentDescriptor, index: number) => {
    const key = attachment.id || String(index);
    setLoadingKey(key);
    try {
      const url = await resolveMediaUrl(attachment);
      setViewerMedia({
        url,
        name: attachment.name || `File ${index + 1}`,
        size: attachment.size,
        mimeType: attachment.mimeType,
        category: categoryOf(attachment),
      });
    } catch (error) {
      console.error('Failed to open shared file:', error);
    } finally {
      setLoadingKey(null);
    }
  }, []);

  if (attachments.length === 0) return null;

  return (
    <>
      <div className="flex flex-wrap items-start gap-2 mb-4">
        {attachments.map((attachment, index) => {
          const key = attachment.id || String(index);
          const category = categoryOf(attachment);
          const Icon = iconFor(category);
          const isLoading = loadingKey === key;
          const size = formatSize(attachment.size);

          return (
            <button
              key={key}
              type="button"
              onClick={() => void openAttachment(attachment, index)}
              disabled={isLoading}
              aria-label={`Open ${attachment.name || labelFor(category)}`}
              className="inline-flex max-w-full cursor-pointer items-center gap-3 rounded-[9px] bg-foreground/[0.035] px-3.5 py-2.5 text-left transition-colors duration-150 hover:bg-foreground/[0.06] active:bg-foreground/[0.075] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-default"
            >
              <span className="flex size-4 shrink-0 items-center justify-center text-muted-foreground">
                {isLoading
                  ? <Loader2 className="size-4 animate-spin" strokeWidth={1.7} />
                  : <Icon className="size-4" strokeWidth={1.7} />}
              </span>
              <span className="min-w-0">
                <span className="block truncate text-[13px] font-medium leading-5 text-foreground">
                  {attachment.name || labelFor(category)}
                </span>
                <span className="mt-0.5 flex min-w-0 items-center gap-1.5 text-[12px] leading-4 text-foreground/60">
                  <span className="shrink-0">{labelFor(category)}</span>
                  {size && <span className="shrink-0 text-foreground/45">· {size}</span>}
                </span>
              </span>
              <ArrowUpRight className="size-4 shrink-0 text-muted-foreground" strokeWidth={1.8} />
            </button>
          );
        })}
      </div>
      <MediaViewerModal
        isOpen={Boolean(viewerMedia)}
        onClose={() => setViewerMedia(null)}
        media={viewerMedia}
      />
    </>
  );
});

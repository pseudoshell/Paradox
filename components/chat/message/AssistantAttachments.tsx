'use client';

import { memo, useCallback, useState } from 'react';
import { Code2, Download, FileText, Film, ImageIcon, Loader2, Music } from 'lucide-react';
import { MediaViewerModal, type MediaViewerTarget } from './MediaViewerModal';
import { resolveMediaUrl } from '@/lib/attachments/media-loader';
import type { AttachmentDescriptor } from '@/lib/attachments/types';
import { cn } from '@/lib/utils';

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
    case 'image': return <ImageIcon className="w-4 h-4 text-blue-500 shrink-0" />;
    case 'video': return <Film className="w-4 h-4 text-purple-500 shrink-0" />;
    case 'audio': return <Music className="w-4 h-4 text-amber-500 shrink-0" />;
    case 'code': return <Code2 className="w-4 h-4 text-emerald-500 shrink-0" />;
    case 'pdf': return <FileText className="w-4 h-4 text-red-500 shrink-0" />;
    default: return <FileText className="w-4 h-4 text-zinc-500 shrink-0" />;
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
 * The files an answer brings back: a chip per file, streaming the bytes only
 * when someone opens one, so a long chat with many screenshots still loads as
 * fast as a text-only one.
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
      <div className="flex flex-wrap gap-2 mb-4">
        {attachments.map((attachment, index) => {
          const key = attachment.id || String(index);
          const category = categoryOf(attachment);
          const isLoading = loadingKey === key;
          return (
            <button
              key={key}
              type="button"
              onClick={() => void openAttachment(attachment, index)}
              disabled={isLoading}
              title={`Open ${attachment.name || labelFor(category)}`}
              className={cn(
                'group/attachment flex items-center gap-2.5 rounded-2xl px-3 py-2 text-left',
                'bg-secondary/30 hover:bg-secondary/50 dark:bg-white/[0.04] dark:hover:bg-white/[0.08]',
                'border border-border/60 hover:border-primary/40 transition-colors duration-150',
                'active:scale-[0.98] cursor-pointer select-none max-w-[280px]',
              )}
            >
              <span className="w-8 h-8 rounded-xl bg-background border border-border/50 flex items-center justify-center shrink-0 relative">
                {iconFor(category)}
                {isLoading && (
                  <span className="absolute inset-0 bg-background/80 flex items-center justify-center rounded-xl">
                    <Loader2 className="w-4 h-4 animate-spin text-primary" />
                  </span>
                )}
              </span>
              <span className="min-w-0 flex flex-col">
                <span className="text-[13px] font-medium leading-[18px] truncate text-foreground/90">
                  {attachment.name || labelFor(category)}
                </span>
                <span className="text-[11px] leading-4 text-muted-foreground">
                  {[labelFor(category), formatSize(attachment.size)].filter(Boolean).join(' · ')}
                </span>
              </span>
              <Download className="w-3.5 h-3.5 text-muted-foreground/60 shrink-0 opacity-0 group-hover/attachment:opacity-100 transition-opacity" />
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

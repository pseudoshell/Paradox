"use client";

import { memo, useState, useCallback } from 'react';
import { ChevronDown } from 'lucide-react';
import { cn } from '@/lib/utils';
import type { ChatMessageData } from './types';
import { CopyMessageButton } from './CopyMessageButton';
import { MediaViewerModal, type MediaViewerTarget } from './MediaViewerModal';
import { AttachmentPill, attachmentCategory } from './AttachmentPill';
import { resolveMediaUrl } from '@/lib/attachments/media-loader';
import { warmPreview } from '@/lib/attachments/preview-cache';

export const UserMessage = memo(({ message }: { message: ChatMessageData }) => {
  const [expanded, setExpanded] = useState(false);
  const [viewerMedia, setViewerMedia] = useState<MediaViewerTarget | null>(null);
  const [loadingAttachmentId, setLoadingAttachmentId] = useState<string | null>(null);

  const lines = message.content.split('\n');
  const shouldTruncate = message.content.length > 280 || lines.length > 4;
  let displayContent = message.content;
  if (shouldTruncate && !expanded) {
    displayContent = lines.length > 4
      ? `${lines.slice(0, 4).join('\n')}...`
      : `${message.content.slice(0, 280)}...`;
  }

  const attachments = message.attachments || [];
  const hasRichAttachments = attachments.length > 0;

  const handleOpenMedia = useCallback(async (att: any, fallbackIndex: number) => {
    const itemKey = att.id || String(fallbackIndex);
    setLoadingAttachmentId(itemKey);

    try {
      const url = await resolveMediaUrl(att);
      setViewerMedia({
        url,
        name: att.name || `Attachment_${fallbackIndex + 1}`,
        size: att.size,
        mimeType: att.mimeType,
        category: att.category,
      });
    } catch (err) {
      console.error('Failed to load attachment on demand:', err);
    } finally {
      setLoadingAttachmentId(null);
    }
  }, []);

  const prefetchMedia = useCallback((att: any) => {
    void resolveMediaUrl(att)
      .then((url) => warmPreview(url, attachmentCategory(att.mimeType, att.category)))
      .catch(() => {
        // The open reports a failure properly; a warm attempt stays silent.
      });
  }, []);

  const handleOpenLegacyImage = useCallback((imageUrl: string, index: number) => {
    setViewerMedia({
      url: imageUrl,
      name: `Image ${index + 1}`,
      category: 'image',
    });
  }, []);

  const handleOpenLegacyPdf = useCallback((pdf: { name: string; data: string }, index: number) => {
    setViewerMedia({
      url: pdf.data,
      name: pdf.name || `Document ${index + 1}`,
      category: 'pdf',
    });
  }, []);

  return (
    <>
      <div className="group mb-12 flex items-center justify-end gap-1.5">
        <div className="shrink-0 opacity-100 transition-opacity duration-150 md:opacity-0 md:group-hover:opacity-100 md:focus-within:opacity-100">
          <CopyMessageButton content={message.content} />
        </div>
        <div className="bg-white dark:bg-[hsl(var(--surface-raised))] text-zinc-800 dark:text-zinc-200/90 rounded-[28px] rounded-br-[6px] px-5 py-3 sm:px-6 sm:py-3.5 max-w-[85%] sm:max-w-[70%] text-[15px] sm:text-base leading-relaxed space-y-3">
          {/* Rich Attachments Support: On-demand cloud streaming capsules */}
          {hasRichAttachments ? (
            <div className="flex flex-wrap gap-2 mb-2.5">
              {attachments.map((att: any, index: number) => {
                const itemKey = att.id || String(index);
                const category = attachmentCategory(att.mimeType, att.category);
                const previewUrl =
                  category === 'image'
                  && typeof att.previewUrl === 'string'
                  && (att.previewUrl.startsWith('data:') || att.previewUrl.startsWith('blob:'))
                    ? att.previewUrl
                    : undefined;

                return (
                  <AttachmentPill
                    key={itemKey}
                    name={att.name || `File ${index + 1}`}
                    size={att.size}
                    category={category}
                    previewUrl={previewUrl}
                    isLoading={loadingAttachmentId === itemKey}
                    onOpen={() => void handleOpenMedia(att, index)}
                    onPrefetch={() => prefetchMedia(att)}
                  />
                );
              })}
            </div>
          ) : (
            <>
              {/* Legacy image & pdf fallbacks */}
              {message.images && message.images.length > 0 && (
                <div className="flex flex-wrap gap-2 mb-2.5">
                  {message.images.map((image, index) => (
                    <button
                      key={index}
                      type="button"
                      onClick={() => handleOpenLegacyImage(image, index)}
                      className="relative w-20 h-20 rounded-[9px] overflow-hidden cursor-pointer hover:opacity-90 active:scale-95 transition-all select-none"
                    >
                      <img src={image} alt={`Uploaded ${index + 1}`} className="w-full h-full object-cover" />
                    </button>
                  ))}
                </div>
              )}
              {message.pdfs && message.pdfs.length > 0 && (
                <div className="flex flex-wrap gap-2 mb-2.5">
                  {message.pdfs.map((pdf, index) => (
                    <AttachmentPill
                      key={index}
                      name={pdf.name || `Document ${index + 1}`}
                      category="pdf"
                      onOpen={() => handleOpenLegacyPdf(pdf, index)}
                    />
                  ))}
                </div>
              )}
            </>
          )}

          {/* User Query Content (always visible across page refreshes) */}
          {displayContent && (
            <div className="whitespace-pre-wrap break-words leading-relaxed">{displayContent}</div>
          )}

          {shouldTruncate && (
            <button
              onClick={() => setExpanded((previous) => !previous)}
              className="text-[12px] font-semibold text-zinc-500 dark:text-zinc-400 hover:text-zinc-800 dark:hover:text-zinc-100 flex items-center gap-0.5 mt-1 select-none transition-[color,transform] duration-150 active:scale-95 origin-left motion-reduce:transform-none cursor-pointer"
            >
              <span>{expanded ? 'See less' : 'See more'}</span>
              <ChevronDown className={cn('w-3.5 h-3.5 transition-transform duration-200', expanded && 'rotate-180')} />
            </button>
          )}
        </div>
      </div>

      {/* On-Demand Lightbox Media Viewer Modal */}
      <MediaViewerModal
        isOpen={Boolean(viewerMedia)}
        onClose={() => setViewerMedia(null)}
        media={viewerMedia}
      />
    </>
  );
});
UserMessage.displayName = 'UserMessage';

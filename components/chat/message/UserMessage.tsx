"use client";

import { memo, useState, useCallback } from 'react';
import {
  ChevronDown,
  Code2,
  Eye,
  FileText,
  Film,
  ImageIcon,
  Loader2,
  Music,
} from 'lucide-react';
import { cn } from '@/lib/utils';
import type { ChatMessageData } from './types';
import { CopyMessageButton } from './CopyMessageButton';
import { MediaViewerModal, type MediaViewerTarget } from './MediaViewerModal';
import { resolveMediaUrl } from '@/lib/attachments/media-loader';

function formatSize(bytes?: number): string {
  if (!bytes) return '';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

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
        <div className="bg-white dark:bg-[hsl(var(--surface-raised))] text-zinc-800 dark:text-zinc-200/90 border border-zinc-200/80 dark:border-white/[0.06] rounded-[28px] rounded-br-[6px] px-5 py-3 sm:px-6 sm:py-3.5 max-w-[85%] sm:max-w-[70%] text-[15px] sm:text-base leading-relaxed space-y-3">
          {/* Rich Attachments Support: On-demand cloud streaming capsules */}
          {hasRichAttachments ? (
            <div className="flex flex-wrap gap-2.5 mb-2.5">
              {attachments.map((att: any, index: number) => {
                const itemKey = att.id || String(index);
                const isLoading = loadingAttachmentId === itemKey;
                const isImg = att.category === 'image' || att.mimeType?.startsWith('image/');
                const isVideo = att.category === 'video' || att.mimeType?.startsWith('video/');
                const isAudio = att.category === 'audio' || att.mimeType?.startsWith('audio/');
                const isPdf = att.category === 'pdf' || att.mimeType === 'application/pdf';
                const isCode = att.category === 'code';

                const icon = isImg ? (
                  <ImageIcon className="w-4 h-4 text-blue-500 shrink-0" />
                ) : isVideo ? (
                  <Film className="w-4 h-4 text-purple-500 shrink-0" />
                ) : isAudio ? (
                  <Music className="w-4 h-4 text-amber-500 shrink-0" />
                ) : isCode ? (
                  <Code2 className="w-4 h-4 text-emerald-500 shrink-0" />
                ) : (
                  <FileText className="w-4 h-4 text-red-500 shrink-0" />
                );

                const categoryLabel = isImg
                  ? 'Image'
                  : isVideo
                  ? 'Video'
                  : isAudio
                  ? 'Audio'
                  : isCode
                  ? 'Code'
                  : isPdf
                  ? 'PDF'
                  : 'Document';

                return (
                  <button
                    key={itemKey}
                    type="button"
                    onClick={() => handleOpenMedia(att, index)}
                    disabled={isLoading}
                    className="group/att flex items-center gap-2.5 bg-secondary/30 hover:bg-secondary/50 dark:bg-white/[0.04] dark:hover:bg-white/[0.08] active:scale-[0.98] transition-all duration-150 rounded-2xl px-3.5 py-2.5 border border-border/60 hover:border-primary/40 max-w-[260px] text-left cursor-pointer select-none"
                    title={`Click to view ${att.name || categoryLabel}`}
                  >
                    <div className="w-8 h-8 rounded-xl bg-background border border-border/50 flex items-center justify-center shrink-0 relative overflow-hidden shadow-xs">
                      {/* If local preview is available in memory (immediate send turn), show tiny preview; otherwise show category icon */}
                      {att.previewUrl && (att.previewUrl.startsWith('data:') || att.previewUrl.startsWith('blob:')) && isImg ? (
                        <img src={att.previewUrl} alt="" className="w-full h-full object-cover" />
                      ) : (
                        icon
                      )}
                      {isLoading && (
                        <div className="absolute inset-0 bg-background/80 flex items-center justify-center">
                          <Loader2 className="w-4 h-4 animate-spin text-primary" />
                        </div>
                      )}
                    </div>

                    <div className="flex flex-col min-w-0 flex-1">
                      <span className="text-xs sm:text-sm font-medium truncate group-hover/att:text-primary transition-colors">
                        {att.name || `${categoryLabel} ${index + 1}`}
                      </span>
                      <span className="text-[11px] text-muted-foreground leading-tight flex items-center gap-1">
                        <span>{categoryLabel}</span>
                        {att.size ? <span>• {formatSize(att.size)}</span> : null}
                      </span>
                    </div>

                    <div className="shrink-0 opacity-0 group-hover/att:opacity-100 transition-opacity p-1 text-muted-foreground group-hover/att:text-primary">
                      <Eye className="w-3.5 h-3.5" />
                    </div>
                  </button>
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
                      className="relative w-20 h-20 rounded-lg overflow-hidden border border-border/50 cursor-pointer hover:opacity-90 active:scale-95 transition-all select-none"
                    >
                      <img src={image} alt={`Uploaded ${index + 1}`} className="w-full h-full object-cover" />
                    </button>
                  ))}
                </div>
              )}
              {message.pdfs && message.pdfs.length > 0 && (
                <div className="flex flex-wrap gap-2 mb-2.5">
                  {message.pdfs.map((pdf, index) => (
                    <button
                      key={index}
                      type="button"
                      onClick={() => handleOpenLegacyPdf(pdf, index)}
                      className="flex items-center gap-2 bg-secondary/20 hover:bg-secondary/40 rounded-lg p-3 border border-border/50 text-left cursor-pointer transition-colors"
                    >
                      <div className="w-8 h-8 flex items-center justify-center">
                        <FileText className="w-5 h-5 text-primary" />
                      </div>
                      <div className="flex flex-col min-w-0">
                        <span className="text-sm font-medium truncate max-w-[150px]">{pdf.name}</span>
                        <span className="text-xs text-muted-foreground">PDF Document</span>
                      </div>
                    </button>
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

"use client";

import { memo, useState, useEffect } from 'react';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
} from '@/components/ui/dialog';
import {
  Download,
  ExternalLink,
  FileText,
  Film,
  Music,
  Code2,
  ImageIcon,
  ZoomIn,
  ZoomOut,
  RotateCw,
  Loader2,
  X,
} from 'lucide-react';
import { cn } from '@/lib/utils';
import type { AttachmentCategory } from '@/lib/attachments/types';

export interface MediaViewerTarget {
  url: string;
  name: string;
  size?: number;
  mimeType?: string;
  category?: AttachmentCategory;
}

interface MediaViewerModalProps {
  isOpen: boolean;
  onClose: () => void;
  media: MediaViewerTarget | null;
}

function formatSize(bytes?: number): string {
  if (!bytes) return '';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export const MediaViewerModal = memo(function MediaViewerModal({
  isOpen,
  onClose,
  media,
}: MediaViewerModalProps) {
  const [isLoaded, setIsLoaded] = useState(false);
  const [zoom, setZoom] = useState(1);
  const [rotation, setRotation] = useState(0);

  // Reset transforms when media target changes
  useEffect(() => {
    setIsLoaded(false);
    setZoom(1);
    setRotation(0);
  }, [media?.url]);

  if (!media) return null;

  const category =
    media.category ||
    (media.mimeType?.startsWith('image/')
      ? 'image'
      : media.mimeType?.startsWith('video/')
      ? 'video'
      : media.mimeType?.startsWith('audio/')
      ? 'audio'
      : media.mimeType === 'application/pdf'
      ? 'pdf'
      : 'document');

  const isImage = category === 'image';
  const isVideo = category === 'video';
  const isAudio = category === 'audio';
  const isPdf = category === 'pdf';

  const categoryIcon = isImage ? (
    <ImageIcon className="w-5 h-5 text-blue-500 shrink-0" />
  ) : isVideo ? (
    <Film className="w-5 h-5 text-purple-500 shrink-0" />
  ) : isAudio ? (
    <Music className="w-5 h-5 text-amber-500 shrink-0" />
  ) : category === 'code' ? (
    <Code2 className="w-5 h-5 text-emerald-500 shrink-0" />
  ) : (
    <FileText className="w-5 h-5 text-red-500 shrink-0" />
  );

  return (
    <Dialog open={isOpen} onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-w-4xl w-[95vw] sm:w-[90vw] max-h-[92vh] flex flex-col p-0 overflow-hidden bg-background/95 backdrop-blur-md border border-border/60 shadow-2xl rounded-2xl [&>button]:hidden">
        {/* Header Bar */}
        <div className="flex items-center justify-between px-5 py-3.5 border-b border-border/50 bg-secondary/15 shrink-0 select-none">
          <div className="flex items-center gap-3 min-w-0 pr-4">
            <div className="w-9 h-9 rounded-xl bg-background border border-border/50 flex items-center justify-center shrink-0 shadow-sm">
              {categoryIcon}
            </div>
            <div className="flex flex-col min-w-0">
              <DialogTitle className="text-sm sm:text-base font-semibold truncate leading-tight">
                {media.name}
              </DialogTitle>
              <DialogDescription className="text-xs text-muted-foreground leading-tight mt-0.5">
                {category.toUpperCase()} {media.size ? `• ${formatSize(media.size)}` : ''}
              </DialogDescription>
            </div>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            {/* Image zoom controls */}
            {isImage && (
              <div className="hidden sm:flex items-center gap-1 mr-2 px-1.5 py-0.5 rounded-lg bg-background border border-border/50">
                <button
                  type="button"
                  onClick={() => setZoom((z) => Math.max(0.5, z - 0.25))}
                  className="p-1 rounded hover:bg-secondary text-muted-foreground hover:text-foreground transition-colors"
                  title="Zoom Out"
                >
                  <ZoomOut className="w-3.5 h-3.5" />
                </button>
                <span className="text-[11px] font-mono text-muted-foreground px-1 select-none">
                  {Math.round(zoom * 100)}%
                </span>
                <button
                  type="button"
                  onClick={() => setZoom((z) => Math.min(3, z + 0.25))}
                  className="p-1 rounded hover:bg-secondary text-muted-foreground hover:text-foreground transition-colors"
                  title="Zoom In"
                >
                  <ZoomIn className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => setRotation((r) => (r + 90) % 360)}
                  className="p-1 rounded hover:bg-secondary text-muted-foreground hover:text-foreground transition-colors ml-1 border-l border-border/50"
                  title="Rotate 90°"
                >
                  <RotateCw className="w-3.5 h-3.5" />
                </button>
              </div>
            )}

            {/* External link */}
            <a
              href={media.url}
              target="_blank"
              rel="noopener noreferrer"
              className="p-2 rounded-xl hover:bg-secondary text-muted-foreground hover:text-foreground transition-colors"
              title="Open in new tab"
            >
              <ExternalLink className="w-4 h-4" />
            </a>

            {/* Direct download */}
            <a
              href={
                media.url.startsWith('/api/files/')
                  ? media.url.includes('?')
                    ? `${media.url}&download=1`
                    : `${media.url}?download=1`
                  : media.url
              }
              download={media.name}
              className="p-2 rounded-xl hover:bg-secondary text-muted-foreground hover:text-foreground transition-colors"
              title="Download file"
            >
              <Download className="w-4 h-4" />
            </a>

            {/* Close button */}
            <button
              type="button"
              onClick={onClose}
              className="p-2 rounded-xl hover:bg-secondary text-muted-foreground hover:text-foreground transition-colors ml-1 cursor-pointer"
              title="Close"
              aria-label="Close"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Media Viewing Area */}
        <div className="flex-1 flex items-center justify-center p-4 sm:p-6 overflow-auto bg-black/[0.03] dark:bg-black/40 min-h-[300px] max-h-[75vh]">
          {isImage && (
            <div className="relative flex items-center justify-center w-full h-full min-h-[250px] overflow-hidden">
              {!isLoaded && (
                <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 text-muted-foreground">
                  <Loader2 className="w-7 h-7 animate-spin text-primary" />
                  <span className="text-xs">Loading high-resolution preview...</span>
                </div>
              )}
              <img
                src={media.url}
                alt={media.name}
                onLoad={() => setIsLoaded(true)}
                style={{
                  transform: `scale(${zoom}) rotate(${rotation}deg)`,
                  transition: 'transform 0.2s cubic-bezier(0.16, 1, 0.3, 1)',
                }}
                className={cn(
                  'max-w-full max-h-[70vh] object-contain rounded-lg select-none shadow-sm transition-opacity duration-300',
                  isLoaded ? 'opacity-100' : 'opacity-0'
                )}
              />
            </div>
          )}

          {isVideo && (
            <div className="flex items-center justify-center w-full h-full">
              <video
                controls
                autoPlay
                playsInline
                src={media.url}
                className="max-w-full max-h-[70vh] rounded-xl shadow-md outline-none bg-black"
              />
            </div>
          )}

          {isAudio && (
            <div className="flex flex-col items-center justify-center py-12 px-6 w-full max-w-md bg-secondary/20 rounded-2xl border border-border/50 shadow-sm">
              <div className="w-16 h-16 rounded-2xl bg-amber-500/10 border border-amber-500/20 flex items-center justify-center text-amber-500 mb-4">
                <Music className="w-8 h-8" />
              </div>
              <h4 className="text-sm font-semibold truncate max-w-[280px] text-center mb-1">
                {media.name}
              </h4>
              <p className="text-xs text-muted-foreground mb-6">
                {media.size ? formatSize(media.size) : 'Audio Stream'}
              </p>
              <audio controls autoPlay src={media.url} className="w-full" />
            </div>
          )}

          {isPdf && (
            <div className="w-full h-[70vh] flex flex-col rounded-xl overflow-hidden border border-border/50 bg-background">
              <iframe
                src={media.url}
                title={media.name}
                className="w-full h-full border-0"
              />
            </div>
          )}

          {!isImage && !isVideo && !isAudio && !isPdf && (
            <div className="flex flex-col items-center justify-center py-12 px-6 text-center max-w-sm">
              <div className="w-16 h-16 rounded-2xl bg-secondary flex items-center justify-center text-primary mb-4">
                <FileText className="w-8 h-8" />
              </div>
              <h4 className="text-base font-semibold mb-1">{media.name}</h4>
              <p className="text-xs text-muted-foreground mb-6">
                {category.toUpperCase()} • {media.size ? formatSize(media.size) : 'Ready'}
              </p>
              <a
                href={media.url}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-primary text-primary-foreground text-sm font-medium hover:opacity-90 transition-opacity shadow-sm"
              >
                <ExternalLink className="w-4 h-4" />
                Open Document
              </a>
            </div>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
});

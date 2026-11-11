"use client";

import { memo, useEffect, useState, type ReactNode } from 'react';
import {
  Dialog,
  DialogContent,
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
  X,
} from 'lucide-react';
import { ModalCloseButton } from '@/components/ui/modal-close-button';
import { Spinner } from '@/components/ui/Spinner';
import { MAX_ZOOM, MIN_ZOOM, ZoomableImage } from './ZoomableImage';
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

const TOOLBAR_BUTTON =
  'inline-flex h-8 w-8 cursor-pointer items-center justify-center rounded-full text-muted-foreground outline-none transition-colors duration-fast hover:bg-foreground/[0.06] hover:text-foreground focus-visible:bg-foreground/[0.06] focus-visible:text-foreground';

const TOOLBAR_ICON = 'h-4 w-4';

/**
 * Shown when the bytes never arrive — a deleted object, a broken grant, a
 * connection that gives up. The spinner would otherwise run forever, because
 * an image that fails to load never fires `onLoad`.
 */
function PreviewUnavailable({ downloadHref }: { downloadHref: string }) {
  return (
    <div className="flex min-h-[260px] w-full flex-col items-center justify-center gap-3 px-6 text-center">
      <span className="flex h-10 w-10 items-center justify-center rounded-full bg-foreground/[0.05] text-muted-foreground">
        <ImageIcon className="h-5 w-5" />
      </span>
      <p className="max-w-xs text-[13px] leading-5 text-muted-foreground">
        This file could not be loaded. It may have been deleted.
      </p>
      <a
        href={downloadHref}
        className="rounded-full bg-foreground/[0.06] px-3 py-1.5 text-[12px] font-medium text-foreground transition-colors duration-fast hover:bg-foreground/[0.1]"
      >
        Try downloading it
      </a>
    </div>
  );
}

/**
 * The full-size look at one shared file.
 *
 * One surface, no inner frames: the header carries the file and its controls,
 * the body is a flat canvas the media sits on. Nothing inside the modal is
 * outlined, so the only edges a reader sees are the modal's own.
 */
export const MediaViewerModal = memo(function MediaViewerModal({
  isOpen,
  onClose,
  media,
}: MediaViewerModalProps) {
  const [isLoaded, setIsLoaded] = useState(false);
  const [hasFailed, setHasFailed] = useState(false);
  const [zoom, setZoom] = useState(1);
  const [rotation, setRotation] = useState(0);

  // Reset transforms and load state when media target changes
  useEffect(() => {
    setIsLoaded(false);
    setHasFailed(false);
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
    <ImageIcon className="h-4 w-4 shrink-0" />
  ) : isVideo ? (
    <Film className="h-4 w-4 shrink-0" />
  ) : isAudio ? (
    <Music className="h-4 w-4 shrink-0" />
  ) : category === 'code' ? (
    <Code2 className="h-4 w-4 shrink-0" />
  ) : (
    <FileText className="h-4 w-4 shrink-0" />
  );

  // "PNG · 104 KB" reads better than the category when the file says what it is.
  const formatLabel = (media.mimeType?.split('/')[1] ?? category).toUpperCase();
  const metaLabel = media.size ? `${formatLabel} · ${formatSize(media.size)}` : formatLabel;

  const downloadHref = media.url.startsWith('/api/files/')
    ? media.url.includes('?')
      ? `${media.url}&download=1`
      : `${media.url}?download=1`
    : media.url;

  return (
    <Dialog open={isOpen} onOpenChange={(open) => !open && onClose()}>
      <DialogContent
        onOpenAutoFocus={(event) => event.preventDefault()}
        className="flex max-h-[92vh] w-[95vw] max-w-4xl flex-col gap-0 overflow-hidden rounded-[16px] border-0 bg-background p-0 shadow-[0_28px_80px_-24px_rgba(0,0,0,0.55)] [&>button]:hidden"
      >
        <div className="flex h-16 shrink-0 select-none items-center gap-3 px-5">
          <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-foreground/[0.05] text-muted-foreground">
            {categoryIcon}
          </span>

          <div className="min-w-0 flex-1">
            <DialogTitle className="truncate text-[13px] font-medium leading-[18px] tracking-normal">
              {media.name}
            </DialogTitle>
            <DialogDescription className="truncate text-[11px] leading-4 tracking-normal text-muted-foreground">
              {metaLabel}
            </DialogDescription>
          </div>

          <div className="flex shrink-0 items-center gap-1">
            {isImage && (
              <div className="mr-1 hidden h-8 items-center rounded-full bg-foreground/[0.05] sm:flex">
                <button
                  type="button"
                  onClick={() => setZoom((z) => Math.max(MIN_ZOOM, z - 0.25))}
                  className={cn(TOOLBAR_BUTTON, 'h-full w-8')}
                  title="Zoom out"
                  aria-label="Zoom out"
                >
                  <ZoomOut className="h-3.5 w-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => setZoom(1)}
                  className="min-w-11 cursor-pointer rounded-full px-1 text-center text-[11px] tabular-nums text-muted-foreground transition-colors duration-fast hover:text-foreground"
                  title="Reset zoom"
                  aria-label="Reset zoom to 100 percent"
                >
                  {Math.round(zoom * 100)}%
                </button>
                <button
                  type="button"
                  onClick={() => setZoom((z) => Math.min(MAX_ZOOM, z + 0.25))}
                  className={cn(TOOLBAR_BUTTON, 'h-full w-8')}
                  title="Zoom in"
                  aria-label="Zoom in"
                >
                  <ZoomIn className="h-3.5 w-3.5" />
                </button>
              </div>
            )}

            {isImage && (
              <button
                type="button"
                onClick={() => setRotation((r) => (r + 90) % 360)}
                className={TOOLBAR_BUTTON}
                title="Rotate 90°"
                aria-label="Rotate 90 degrees"
              >
                <RotateCw className={TOOLBAR_ICON} />
              </button>
            )}

            <a
              href={media.url}
              target="_blank"
              rel="noopener noreferrer"
              className={TOOLBAR_BUTTON}
              title="Open in new tab"
              aria-label="Open in new tab"
            >
              <ExternalLink className={TOOLBAR_ICON} />
            </a>
            <a
              href={downloadHref}
              download={media.name}
              className={TOOLBAR_BUTTON}
              title="Download file"
              aria-label="Download file"
            >
              <Download className={TOOLBAR_ICON} />
            </a>
            <ModalCloseButton onClick={onClose} aria-label="Close preview" iconSize={15} className="ml-1" />
          </div>
        </div>

        {/* The canvas sizes to its content up to what the modal can show, so a
            tall image scrolls inside it instead of being clipped by the modal. */}
        <div className="max-h-[calc(92vh-4rem)] overflow-auto bg-foreground/[0.04] dark:bg-black/40">
          <div className="flex min-h-[260px] items-center justify-center p-5">
          {isImage && (
            <DeferredMount
              key={media.url}
              label="Loading preview"
              placeholder={
                <div className="h-[68vh] w-full" />
              }
            >
              <div className="relative w-full">
                {hasFailed ? (
                  <PreviewUnavailable downloadHref={downloadHref} />
                ) : (
                  <>
                {!isLoaded && (
                  <div
                    role="status"
                    aria-label="Loading preview"
                    className="absolute inset-0 flex items-center justify-center"
                  >
                    <Spinner className="!h-5 !w-5" />
                    <span className="sr-only">Loading preview</span>
                  </div>
                )}
                <ZoomableImage
                  src={media.url}
                  alt={media.name}
                  zoom={zoom}
                  rotation={rotation}
                  onZoomChange={setZoom}
                  isLoaded={isLoaded}
                  onLoad={() => setIsLoaded(true)}
                  onError={() => setHasFailed(true)}
                  className="h-[68vh] w-full"
                />
                  </>
                )}
              </div>
            </DeferredMount>
          )}

          {isVideo && (
            <div className="flex h-full w-full items-center justify-center">
              {hasFailed ? (
                <PreviewUnavailable downloadHref={downloadHref} />
              ) : (
                <video
                  controls
                  autoPlay
                  playsInline
                  src={media.url}
                  onError={() => setHasFailed(true)}
                  className="max-h-[68vh] max-w-full overflow-hidden rounded-[10px] bg-black outline-none"
                />
              )}
            </div>
          )}

          {isAudio && (
            <div className="flex w-full max-w-md flex-col items-center justify-center gap-1 px-6 py-12">
              <div className="mb-3 flex h-14 w-14 items-center justify-center rounded-full bg-foreground/[0.05] text-muted-foreground">
                <Music className="h-7 w-7" />
              </div>
              <h4 className="mb-1 max-w-[280px] truncate text-center text-[13px] font-medium">
                {media.name}
              </h4>
              <p className="mb-6 text-[12px] text-muted-foreground">
                {media.size ? formatSize(media.size) : 'Audio'}
              </p>
              <audio controls autoPlay src={media.url} className="w-full" />
            </div>
          )}

          {isPdf && (
            <div className="flex h-[68vh] w-full flex-col overflow-hidden rounded-[10px] bg-background">
              <DeferredPdfView key={media.url} url={media.url} title={media.name} />
            </div>
          )}

          {!isImage && !isVideo && !isAudio && !isPdf && (
            <div className="flex max-w-sm flex-col items-center justify-center px-6 py-12 text-center">
              <div className="mb-4 flex h-14 w-14 items-center justify-center rounded-full bg-foreground/[0.05] text-muted-foreground">
                <FileText className="h-7 w-7" />
              </div>
              <h4 className="mb-1 text-[13px] font-medium">{media.name}</h4>
              <p className="mb-6 text-[12px] text-muted-foreground">
                {category.toUpperCase()}
                {media.size ? ` · ${formatSize(media.size)}` : ''}
              </p>
              <a
                href={media.url}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex cursor-pointer items-center gap-2 rounded-full bg-foreground/[0.06] px-4 py-2 text-[13px] font-medium text-foreground transition-colors duration-fast hover:bg-foreground/[0.1]"
              >
                <ExternalLink className="h-4 w-4" />
                Open document
              </a>
            </div>
          )}
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
});

/**
 * Media boots its own machinery — the browser's PDF viewer, an image decode —
 * and doing that on the frame the dialog is animating in is what makes a first
 * open stutter where a later one does not. One animation's worth of delay keeps
 * the open smooth and costs a reader nothing they can perceive.
 */
function DeferredMount({
  children,
  label,
  placeholder,
}: {
  children: ReactNode;
  label: string;
  placeholder: ReactNode;
}) {
  const [isReady, setIsReady] = useState(false);

  useEffect(() => {
    const timer = setTimeout(() => setIsReady(true), 160);
    return () => clearTimeout(timer);
  }, []);

  if (!isReady) {
    return (
      <div role="status" aria-label={label} className="relative flex w-full items-center justify-center">
        <div className="w-full">{placeholder}</div>
        <span className="absolute inset-0 flex items-center justify-center">
          <Spinner className="!h-5 !w-5" />
        </span>
        <span className="sr-only">{label}</span>
      </div>
    );
  }

  return <>{children}</>;
}

function DeferredPdfView({ url, title }: { url: string; title: string }) {
  return (
    <DeferredMount label="Opening document" placeholder={<div className="h-full w-full" />}>
      <iframe
        src={url}
        title={title}
        loading="lazy"
        className="h-full w-full border-0"
      />
    </DeferredMount>
  );
}

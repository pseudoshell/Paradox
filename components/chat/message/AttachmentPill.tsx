'use client';

import { memo } from 'react';
import {
  Code2,
  FileText,
  Film,
  ImageIcon,
  Music,
  type LucideIcon,
} from 'lucide-react';
import { Spinner } from '@/components/ui/Spinner';
import type { AttachmentCategory } from '@/lib/attachments/types';

const ICONS: Record<AttachmentCategory, LucideIcon> = {
  image: ImageIcon,
  video: Film,
  audio: Music,
  code: Code2,
  pdf: FileText,
  document: FileText,
  other: FileText,
};

const LABELS: Record<AttachmentCategory, string> = {
  image: 'Image',
  video: 'Video',
  audio: 'Audio',
  code: 'Code',
  pdf: 'PDF',
  document: 'Document',
  other: 'File',
};

export function formatFileSize(bytes?: number): string {
  if (!bytes) return '';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

/** The category a file belongs to, from the one it carries or else its type. */
export function attachmentCategory(
  mimeType: string | undefined,
  category?: AttachmentCategory,
): AttachmentCategory {
  if (category) return category;
  const type = mimeType ?? '';
  if (type.startsWith('image/')) return 'image';
  if (type.startsWith('video/')) return 'video';
  if (type.startsWith('audio/')) return 'audio';
  if (type === 'application/pdf') return 'pdf';
  return 'document';
}

export function attachmentLabel(category: AttachmentCategory): string {
  return LABELS[category];
}

export interface AttachmentPillProps {
  name: string;
  size?: number;
  category: AttachmentCategory;
  /** An in-memory preview, shown in place of the icon while it exists. */
  previewUrl?: string;
  isLoading?: boolean;
  onOpen: () => void;
  /** Called when a reader shows intent, to warm the preview before they open it. */
  onPrefetch?: () => void;
}

/**
 * One file, the same under a question and under an answer: a muted icon, the
 * name and a quiet meta line, on a tinted surface with no border or stroke so a
 * row of them reads as part of the message rather than as chrome inside it.
 */
export const AttachmentPill = memo(function AttachmentPill({
  name,
  size,
  category,
  previewUrl,
  isLoading,
  onOpen,
  onPrefetch,
}: AttachmentPillProps) {
  const Icon = ICONS[category];
  const label = LABELS[category];
  const formattedSize = formatFileSize(size);

  return (
    <button
      type="button"
      onClick={onOpen}
      onPointerEnter={onPrefetch}
      onFocus={onPrefetch}
      disabled={isLoading}
      aria-label={`Open ${name}`}
      className="group inline-flex max-w-full cursor-pointer items-center gap-3 rounded-[9px] bg-foreground/[0.035] px-3.5 py-2.5 text-left transition-colors duration-150 hover:bg-foreground/[0.06] active:bg-foreground/[0.075] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-default"
    >
      <span className="flex size-5 shrink-0 items-center justify-center text-muted-foreground">
        {isLoading ? (
          <Spinner className="!h-4 !w-4" />
        ) : previewUrl ? (
          <img src={previewUrl} alt="" className="size-5 rounded-[4px] object-cover" />
        ) : (
          <Icon className="size-4" strokeWidth={1.7} />
        )}
      </span>
      <span className="min-w-0">
        <span className="block truncate text-[13px] font-medium leading-5 text-foreground">{name}</span>
        <span className="mt-0.5 flex min-w-0 items-center gap-1.5 text-[12px] leading-4 text-foreground/60">
          <span className="shrink-0">{label}</span>
          {formattedSize && <span className="shrink-0 text-foreground/45">· {formattedSize}</span>}
        </span>
      </span>
    </button>
  );
});

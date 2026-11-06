'use client';

import { memo, useCallback, useState } from 'react';
import { MediaViewerModal, type MediaViewerTarget } from './MediaViewerModal';
import { AttachmentPill, attachmentCategory } from './AttachmentPill';
import { resolveMediaUrl } from '@/lib/attachments/media-loader';
import type { AttachmentDescriptor } from '@/lib/attachments/types';

interface AssistantAttachmentsProps {
  attachments: readonly AttachmentDescriptor[];
}

/**
 * The files an answer brings back, in the same pill a question's own files use
 * and in the same one an artifact opens from, so a row of them stays quiet
 * under the answer. The bytes are fetched only when a file is opened, so a long
 * chat with many screenshots loads as fast as a text-only one.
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
        category: attachmentCategory(attachment.mimeType, attachment.category),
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
          return (
            <AttachmentPill
              key={key}
              name={attachment.name || `File ${index + 1}`}
              size={attachment.size}
              category={attachmentCategory(attachment.mimeType, attachment.category)}
              isLoading={loadingKey === key}
              onOpen={() => void openAttachment(attachment, index)}
            />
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

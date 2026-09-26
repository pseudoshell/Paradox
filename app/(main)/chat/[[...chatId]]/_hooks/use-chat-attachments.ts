"use client";

import { useCallback, useRef, useState } from 'react';
import { MODELS_REGISTRY, modelSupportsModality } from '@/lib/models';
import type {
  ChatAttachmentItem,
  AttachmentCategory,
  AttachmentDescriptor,
} from '@/lib/attachments/types';
import { compressImageClientSide } from '@/lib/attachments/image-compressor';
import {
  isTextOrCodeFile,
  readTextFileContent,
} from '@/lib/attachments/text-file-reader';
import { executeCloudAttachmentUpload } from '@/lib/attachments/upload-manager';
import type { ChatPdfAttachment } from '../_lib/types';

const IMAGE_LIMIT_BYTES = 20 * 1024 * 1024; // 20 MB
const TEXT_CODE_LIMIT_BYTES = 2 * 1024 * 1024; // 2 MB
const MEDIA_LIMIT_BYTES = 50 * 1024 * 1024; // 50 MB

interface UseChatAttachmentsOptions {
  selectedModelId: string;
  setError: (error: string | null) => void;
  chatId?: string | null;
  isIncognito?: boolean;
}

function detectCategory(file: File): AttachmentCategory {
  if (file.type.startsWith('image/')) return 'image';
  if (file.type.startsWith('video/')) return 'video';
  if (file.type.startsWith('audio/')) return 'audio';
  if (file.type === 'application/pdf' || file.name.toLowerCase().endsWith('.pdf')) return 'pdf';
  if (isTextOrCodeFile(file.name, file.type)) return 'code';
  return 'document';
}

function readFileAsDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = (e) => resolve((e.target?.result as string) || '');
    reader.onerror = () => reject(reader.error || new Error('Failed to read file as data URL'));
    reader.readAsDataURL(blob);
  });
}

export function useChatAttachments({
  selectedModelId,
  setError,
  chatId,
  isIncognito = false,
}: UseChatAttachmentsOptions) {
  const [attachments, setAttachments] = useState<ChatAttachmentItem[]>([]);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const processFiles = useCallback(async (files: File[]) => {
    const activeModel = MODELS_REGISTRY.find((m) => m.id === selectedModelId);

    for (const file of files) {
      const category = detectCategory(file);

      // Model capability validations
      if (category === 'video' && !modelSupportsModality(selectedModelId, 'video')) {
        setError(
          `Note: "${activeModel?.name || selectedModelId}" does not support video analysis. Switch to Gemini for native video support.`
        );
      } else if (category === 'audio' && !modelSupportsModality(selectedModelId, 'audio')) {
        setError(
          `Note: "${activeModel?.name || selectedModelId}" does not support audio analysis. Switch to Gemini for native audio support.`
        );
      } else if (category === 'pdf' && !modelSupportsModality(selectedModelId, 'pdf')) {
        setError(
          `Note: "${activeModel?.name || selectedModelId}" does not support PDF analysis.`
        );
      }

      // Fast preview URL for instant UI rendering (DOM only, NEVER sent to server)
      let previewUrl = '';
      if (category === 'image' || category === 'video' || category === 'audio') {
        try {
          previewUrl = URL.createObjectURL(file);
        } catch {
          previewUrl = '';
        }
      }

      const id = `att_${Date.now()}_${Math.random().toString(36).substring(2, 9)}`;

      // 1. Code & Text file handler (instant inlining for 100% of models)
      if (category === 'code' || isTextOrCodeFile(file.name, file.type)) {
        if (file.size > TEXT_CODE_LIMIT_BYTES) {
          setError(`File "${file.name}" exceeds the 2MB limit for text/code attachments.`);
          continue;
        }

        try {
          const inlinedText = await readTextFileContent(file);
          const item: ChatAttachmentItem = {
            id,
            file,
            name: file.name,
            size: file.size,
            mimeType: file.type || 'text/plain',
            category: 'code',
            previewUrl: '',
            status: 'ready',
            progress: 100,
            inlinedText,
            descriptor: {
              id,
              name: file.name,
              size: file.size,
              mimeType: file.type || 'text/plain',
              category: 'code',
            },
          };
          setAttachments((prev) => [...prev, item]);
        } catch (err: any) {
          setError(`Failed to read "${file.name}": ${err?.message || 'unknown error'}`);
        }
        continue;
      }

      // 2. Image handler (client-side smart compression + instant data URL + cloud storage)
      if (category === 'image') {
        if (file.size > IMAGE_LIMIT_BYTES) {
          setError(`Image "${file.name}" exceeds 20MB limit.`);
          continue;
        }

        const initialItem: ChatAttachmentItem = {
          id,
          file,
          name: file.name,
          size: file.size,
          mimeType: file.type,
          category: 'image',
          previewUrl,
          status: 'compressing',
          progress: 15,
        };
        setAttachments((prev) => [...prev, initialItem]);

        // Smart client-side compression (downscales to <= 1920px WebP in <40ms)
        let uploadBlob: Blob = file;
        try {
          const compression = await compressImageClientSide(file);
          uploadBlob = compression.blob;
          if (compression.wasCompressed) {
            try {
              const compressedUrl = URL.createObjectURL(uploadBlob);
              setAttachments((prev) =>
                prev.map((a) => (a.id === id ? { ...a, previewUrl: compressedUrl } : a))
              );
            } catch {}
          }
        } catch (compErr) {
          console.warn('Image compression fallback:', compErr);
        }

        // Generate base64 data URL from compressed blob (<1ms)
        let dataUrl = '';
        try {
          dataUrl = await readFileAsDataUrl(uploadBlob);
        } catch (readErr) {
          console.warn('Failed to convert compressed image to data URL:', readErr);
        }

        const initialImageDescriptor: AttachmentDescriptor = {
          id,
          name: file.name,
          size: uploadBlob.size,
          mimeType: uploadBlob.type || file.type || 'image/webp',
          category: 'image',
          url: dataUrl || undefined,
        };

        // In incognito or temporary mode, keep strictly local (zero cloud storage persistence)
        if (isIncognito || chatId === 'temporary') {
          setAttachments((prev) =>
            prev.map((a) =>
              a.id === id
                ? {
                    ...a,
                    status: 'ready',
                    progress: 100,
                    previewUrl: a.previewUrl || dataUrl,
                    dataUrl,
                    descriptor: initialImageDescriptor,
                  }
                : a
            )
          );
          continue;
        }

        // Standard cloud upload with live progress tracking
        try {
          setAttachments((prev) =>
            prev.map((a) =>
              a.id === id
                ? {
                    ...a,
                    status: 'uploading',
                    progress: 30,
                    descriptor: initialImageDescriptor,
                  }
                : a
            )
          );
          const cloudDescriptor = await executeCloudAttachmentUpload({
            blob: uploadBlob,
            filename: file.name,
            mimeType: uploadBlob.type || file.type,
            chatId,
            onProgress: (pct) => {
              setAttachments((prev) =>
                prev.map((a) => (a.id === id ? { ...a, progress: pct } : a))
              );
            },
          });
          setAttachments((prev) =>
            prev.map((a) =>
              a.id === id
                ? {
                    ...a,
                    status: 'ready',
                    progress: 100,
                    dataUrl,
                    descriptor: {
                      id: cloudDescriptor.id,
                      fileId: cloudDescriptor.id,
                      name: cloudDescriptor.name,
                      size: cloudDescriptor.size,
                      mimeType: cloudDescriptor.mimeType,
                      category: cloudDescriptor.category,
                      storageObjectKey: cloudDescriptor.storageObjectKey,
                    },
                  }
                : a
            )
          );
        } catch (uploadError) {
          console.warn('Cloud upload failed, falling back to local data URL:', uploadError);
          setAttachments((prev) =>
            prev.map((a) =>
              a.id === id
                ? {
                    ...a,
                    status: 'ready',
                    progress: 100,
                    dataUrl,
                    descriptor: initialImageDescriptor,
                  }
                : a
            )
          );
        }
        continue;
      }

      // 3. Media (Video, Audio) and Document (PDF) handler
      if (file.size > MEDIA_LIMIT_BYTES) {
        setError(`File "${file.name}" exceeds 50MB limit.`);
        continue;
      }

      const initialMediaItem: ChatAttachmentItem = {
        id,
        file,
        name: file.name,
        size: file.size,
        mimeType: file.type || 'application/octet-stream',
        category,
        previewUrl,
        status: 'uploading',
        progress: 10,
      };
      setAttachments((prev) => [...prev, initialMediaItem]);

      // For PDFs or small media (< 15MB), read data URL as immediate fallback
      let mediaDataUrl = '';
      if (file.size <= 15 * 1024 * 1024) {
        try {
          mediaDataUrl = await readFileAsDataUrl(file);
        } catch {}
      }

      if (isIncognito || chatId === 'temporary') {
        setAttachments((prev) =>
          prev.map((a) =>
            a.id === id
              ? {
                  ...a,
                  status: 'ready',
                  progress: 100,
                  dataUrl: mediaDataUrl || undefined,
                  descriptor: {
                    id,
                    name: file.name,
                    size: file.size,
                    mimeType: file.type,
                    category,
                    url: mediaDataUrl || undefined,
                  },
                }
              : a
          )
        );
        continue;
      }

      try {
        const cloudDescriptor = await executeCloudAttachmentUpload({
          blob: file,
          filename: file.name,
          mimeType: file.type || 'application/octet-stream',
          chatId,
          onProgress: (pct) => {
            setAttachments((prev) =>
              prev.map((a) => (a.id === id ? { ...a, progress: pct } : a))
            );
          },
        });
        setAttachments((prev) =>
          prev.map((a) =>
            a.id === id
              ? {
                  ...a,
                  status: 'ready',
                  progress: 100,
                  dataUrl: mediaDataUrl || undefined,
                  descriptor: {
                    id: cloudDescriptor.id,
                    fileId: cloudDescriptor.id,
                    name: cloudDescriptor.name,
                    size: cloudDescriptor.size,
                    mimeType: cloudDescriptor.mimeType,
                    category: cloudDescriptor.category,
                    storageObjectKey: cloudDescriptor.storageObjectKey,
                  },
                }
              : a
          )
        );
      } catch (uploadError) {
        console.warn('Cloud upload failed, falling back to local data URL:', uploadError);
        setAttachments((prev) =>
          prev.map((a) =>
            a.id === id
              ? {
                  ...a,
                  status: 'ready',
                  progress: 100,
                  dataUrl: mediaDataUrl || undefined,
                  descriptor: {
                    id,
                    name: file.name,
                    size: file.size,
                    mimeType: file.type,
                    category,
                    url: mediaDataUrl || undefined,
                  },
                }
              : a
          )
        );
      }
    }
  }, [chatId, isIncognito, selectedModelId, setError]);

  const handleFileUpload = useCallback(
    async (event: React.ChangeEvent<HTMLInputElement>) => {
      const files = event.target.files;
      if (!files || files.length === 0) return;
      await processFiles(Array.from(files));
      if (fileInputRef.current) {
        fileInputRef.current.value = '';
      }
    },
    [processFiles]
  );

  const removeAttachment = useCallback((id: string) => {
    setAttachments((prev) => {
      const target = prev.find((a) => a.id === id);
      if (target?.previewUrl?.startsWith('blob:')) {
        try {
          URL.revokeObjectURL(target.previewUrl);
        } catch {}
      }
      return prev.filter((a) => a.id !== id);
    });
  }, []);

  const clearAttachments = useCallback(() => {
    setAttachments((prev) => {
      prev.forEach((a) => {
        if (a.previewUrl?.startsWith('blob:')) {
          try {
            URL.revokeObjectURL(a.previewUrl);
          } catch {}
        }
      });
      return [];
    });
  }, []);

  const removeImage = useCallback((index: number) => {
    setAttachments((prev) => {
      const imageItems = prev.filter((a) => a.category === 'image');
      const target = imageItems[index];
      if (!target) return prev;
      if (target.previewUrl?.startsWith('blob:')) {
        try {
          URL.revokeObjectURL(target.previewUrl);
        } catch {}
      }
      return prev.filter((a) => a.id !== target.id);
    });
  }, []);

  const removePDF = useCallback((index: number) => {
    setAttachments((prev) => {
      const pdfItems = prev.filter((a) => a.category === 'pdf');
      const target = pdfItems[index];
      if (!target) return prev;
      if (target.previewUrl?.startsWith('blob:')) {
        try {
          URL.revokeObjectURL(target.previewUrl);
        } catch {}
      }
      return prev.filter((a) => a.id !== target.id);
    });
  }, []);

  // Backward compatibility bridges - strictly filter out any blob: URLs so models never receive unroutable local browser objects
  const selectedImages = attachments
    .filter((a) => a.category === 'image')
    .map((a) => a.dataUrl || (a.previewUrl?.startsWith('data:') ? a.previewUrl : (a.descriptor?.url && !a.descriptor.url.startsWith('blob:') ? a.descriptor.url : '')))
    .filter(Boolean);

  const selectedPDFs: ChatPdfAttachment[] = attachments
    .filter((a) => a.category === 'pdf')
    .map((a) => {
      const data = a.dataUrl || (a.previewUrl?.startsWith('data:') ? a.previewUrl : (a.descriptor?.url && !a.descriptor.url.startsWith('blob:') ? a.descriptor.url : ''));
      return data ? { name: a.name, data } : null;
    })
    .filter((p): p is ChatPdfAttachment => Boolean(p));

  const setSelectedImages = useCallback(
    (action: string[] | ((previous: string[]) => string[])) => {
      if (Array.isArray(action) && action.length === 0) {
        setAttachments((prev) => prev.filter((a) => a.category !== 'image'));
      }
    },
    []
  );

  const setSelectedPDFs = useCallback(
    (action: ChatPdfAttachment[] | ((previous: ChatPdfAttachment[]) => ChatPdfAttachment[])) => {
      if (Array.isArray(action) && action.length === 0) {
        setAttachments((prev) => prev.filter((a) => a.category !== 'pdf'));
      }
    },
    []
  );

  return {
    attachments,
    setAttachments,
    selectedImages,
    selectedPDFs,
    setSelectedImages,
    setSelectedPDFs,
    fileInputRef,
    handleFileUpload,
    processFiles,
    removeAttachment,
    removeImage,
    removePDF,
    clearAttachments,
  };
}

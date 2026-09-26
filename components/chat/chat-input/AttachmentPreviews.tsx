"use client";

import { Check, Code2, FileText, Film, Music, X, AlertCircle } from 'lucide-react';
import { AnimatePresence, motion } from 'framer-motion';
import { motionTransitions } from '@/lib/motion';
import type { ChatAttachmentItem } from '@/lib/attachments/types';

export interface AttachmentPreviewsProps {
  attachments?: ChatAttachmentItem[];
  removeAttachment?: (id: string) => void;
  // Backward compatibility
  images?: string[];
  pdfs?: { name: string; data: string }[];
  removeImage?: (index: number) => void;
  removePDF?: (index: number) => void;
}

function ProgressRing({ progress, size = 32 }: { progress: number; size?: number }) {
  const strokeWidth = 3;
  const radius = (size - strokeWidth * 2) / 2;
  const circumference = 2 * Math.PI * radius;
  const strokeDashoffset = circumference - (Math.min(Math.max(progress, 0), 100) / 100) * circumference;

  return (
    <div className="relative flex items-center justify-center" style={{ width: size, height: size }}>
      <svg width={size} height={size} className="transform -rotate-90">
        <circle
          cx={size / 2}
          cy={size / 2}
          r={radius}
          stroke="currentColor"
          strokeWidth={strokeWidth}
          fill="transparent"
          className="text-white/30"
        />
        <circle
          cx={size / 2}
          cy={size / 2}
          r={radius}
          stroke="currentColor"
          strokeWidth={strokeWidth}
          fill="transparent"
          strokeDasharray={circumference}
          strokeDashoffset={strokeDashoffset}
          strokeLinecap="round"
          className="text-primary transition-[stroke-dashoffset] duration-150 ease-out"
        />
      </svg>
      <span className="absolute text-[9px] font-semibold text-white select-none">
        {Math.round(progress)}
      </span>
    </div>
  );
}

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export function AttachmentPreviews({
  attachments,
  removeAttachment,
  images = [],
  pdfs = [],
  removeImage,
  removePDF,
}: AttachmentPreviewsProps) {
  // If modern rich attachments are provided, use them
  if (attachments && attachments.length > 0) {
    return (
      <AnimatePresence initial={false}>
        <motion.div
          initial={{ height: 0, opacity: 0 }}
          animate={{ height: 'auto', opacity: 1 }}
          exit={{ height: 0, opacity: 0 }}
          transition={motionTransitions.content}
          style={{ overflow: 'hidden' }}
          className="flex gap-2.5 px-5 pt-4 pb-1.5 overflow-x-auto scrollbar-none border-b border-border/30 rounded-t-[28px] bg-secondary/5"
        >
          {attachments.map((item) => {
            const isUploading = item.status === 'uploading' || item.status === 'compressing';
            const isError = item.status === 'error';
            const isReady = item.status === 'ready';

            if (item.category === 'image') {
              return (
                <motion.div
                  key={item.id}
                  initial={{ opacity: 0, scale: 0.96 }}
                  animate={{ opacity: 1, scale: 1 }}
                  exit={{ opacity: 0, scale: 0.96 }}
                  transition={motionTransitions.item}
                  className="relative shrink-0 group/image"
                >
                  <div className="relative w-14 h-14 sm:w-16 sm:h-16 rounded-lg overflow-hidden border shadow-sm">
                    <img
                      src={item.previewUrl}
                      alt={item.name}
                      className="object-cover w-full h-full transition-transform duration-200 group-hover/image:scale-[0.98]"
                    />
                    {isUploading && (
                      <div className="absolute inset-0 bg-black/50 backdrop-blur-[1px] flex items-center justify-center">
                        <ProgressRing progress={item.progress} size={30} />
                      </div>
                    )}
                    {isReady && item.progress === 100 && (
                      <div className="absolute bottom-1 right-1 w-4 h-4 rounded-full bg-emerald-500 flex items-center justify-center shadow">
                        <Check className="w-2.5 h-2.5 text-white stroke-[3]" />
                      </div>
                    )}
                    {isError && (
                      <div className="absolute inset-0 bg-destructive/60 flex items-center justify-center" title={item.error}>
                        <AlertCircle className="w-5 h-5 text-white" />
                      </div>
                    )}
                  </div>
                  {removeAttachment && (
                    <button
                      type="button"
                      onClick={() => removeAttachment(item.id)}
                      className="absolute -top-1.5 -right-1.5 bg-background/95 rounded-full p-1 shadow-md border opacity-0 scale-75 group-hover/image:opacity-100 group-hover/image:scale-100 transition-[background-color,transform,opacity] duration-[var(--motion-duration-content)] ease-[var(--motion-ease-out)] motion-reduce:transform-none cursor-pointer z-10"
                    >
                      <X className="w-3 h-3" />
                    </button>
                  )}
                </motion.div>
              );
            }

            // Non-image file card (PDF, Video, Audio, Code, Document)
            const icon =
              item.category === 'video' ? (
                <Film className="w-4.5 h-4.5 text-primary" />
              ) : item.category === 'audio' ? (
                <Music className="w-4.5 h-4.5 text-primary" />
              ) : item.category === 'code' ? (
                <Code2 className="w-4.5 h-4.5 text-primary" />
              ) : (
                <FileText className="w-4.5 h-4.5 text-primary" />
              );

            const categoryLabel =
              item.category === 'video'
                ? 'Video'
                : item.category === 'audio'
                ? 'Audio'
                : item.category === 'code'
                ? 'Code'
                : item.category === 'pdf'
                ? 'PDF'
                : 'Document';

            return (
              <motion.div
                key={item.id}
                initial={{ opacity: 0, scale: 0.96 }}
                animate={{ opacity: 1, scale: 1 }}
                exit={{ opacity: 0, scale: 0.96 }}
                transition={motionTransitions.item}
                className="relative shrink-0 group/file"
              >
                <div className="relative flex items-center gap-3 bg-secondary/20 rounded-lg px-4 py-2.5 border border-border/50 transition-colors duration-200 group-hover/file:bg-secondary/30">
                  <div className="relative w-8 h-8 flex items-center justify-center bg-primary/5 rounded-md overflow-hidden">
                    {isUploading ? <ProgressRing progress={item.progress} size={26} /> : icon}
                  </div>
                  <div className="flex flex-col min-w-0">
                    <span className="text-xs sm:text-sm font-medium truncate max-w-[140px]">{item.name}</span>
                    <span className="text-[10px] text-muted-foreground flex items-center gap-1.5">
                      <span>{categoryLabel}</span>
                      <span>•</span>
                      <span>{formatBytes(item.size)}</span>
                    </span>
                  </div>
                  {removeAttachment && (
                    <button
                      type="button"
                      onClick={() => removeAttachment(item.id)}
                      className="ml-2 p-1 hover:bg-secondary/50 rounded-full transition-[background-color,transform,opacity] duration-[var(--motion-duration-content)] ease-[var(--motion-ease-out)] opacity-0 scale-75 group-hover/file:opacity-100 group-hover/file:scale-100 motion-reduce:transform-none cursor-pointer"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
              </motion.div>
            );
          })}
        </motion.div>
      </AnimatePresence>
    );
  }

  // Fallback to legacy images/pdfs arrays
  return (
    <>
      <AnimatePresence initial={false}>
        {images.length > 0 && (
          <motion.div
            initial={{ height: 0, opacity: 0 }}
            animate={{ height: 'auto', opacity: 1 }}
            exit={{ height: 0, opacity: 0 }}
            transition={motionTransitions.content}
            style={{ overflow: 'hidden' }}
            className="flex gap-2.5 px-5 pt-4 pb-1.5 overflow-x-auto scrollbar-none border-b border-border/30 rounded-t-[28px] bg-secondary/5"
          >
            {images.map((image, index) => (
              <motion.div
                key={`${image.substring(0, 80)}_${index}`}
                initial={{ opacity: 0, scale: 0.96 }}
                animate={{ opacity: 1, scale: 1 }}
                exit={{ opacity: 0, scale: 0.96 }}
                transition={motionTransitions.item}
                className="relative shrink-0 group/image"
              >
                <img
                  src={image}
                  alt={`Selected ${index + 1}`}
                  className="object-cover rounded-lg border shadow-sm transition-transform duration-200 group-hover/image:scale-[0.98] group-hover/image:opacity-[0.98] w-14 h-14 sm:w-16 sm:h-16"
                />
                {removeImage && (
                  <button
                    type="button"
                    onClick={() => removeImage(index)}
                    className="absolute -top-1.5 -right-1.5 bg-background/95 rounded-full p-1 shadow-md border opacity-0 scale-75 group-hover/image:opacity-100 group-hover/image:scale-100 transition-[background-color,transform,opacity] duration-[var(--motion-duration-content)] ease-[var(--motion-ease-out)] motion-reduce:transform-none cursor-pointer"
                  >
                    <X className="w-3 h-3" />
                  </button>
                )}
              </motion.div>
            ))}
          </motion.div>
        )}
      </AnimatePresence>
      <AnimatePresence initial={false}>
        {pdfs.length > 0 && (
          <motion.div
            initial={{ height: 0, opacity: 0 }}
            animate={{ height: 'auto', opacity: 1 }}
            exit={{ height: 0, opacity: 0 }}
            transition={motionTransitions.content}
            style={{ overflow: 'hidden' }}
            className="flex gap-2.5 px-5 pt-4 pb-1.5 overflow-x-auto scrollbar-none border-b border-border/30 rounded-t-[28px] bg-secondary/5"
          >
            {pdfs.map((pdf, index) => (
              <motion.div
                key={`${pdf.name}_${index}`}
                initial={{ opacity: 0, scale: 0.96 }}
                animate={{ opacity: 1, scale: 1 }}
                exit={{ opacity: 0, scale: 0.96 }}
                transition={motionTransitions.item}
                className="relative shrink-0 group/pdf"
              >
                <div className="flex items-center gap-3 bg-secondary/20 rounded-lg px-4 py-2.5 border border-border/50 transition-colors duration-200 group-hover/pdf:bg-secondary/30">
                  <div className="w-8 h-8 flex items-center justify-center bg-primary/5 rounded-md">
                    <FileText className="w-4.5 h-4.5 text-primary" />
                  </div>
                  <div className="flex flex-col min-w-0">
                    <span className="text-xs sm:text-sm font-medium truncate max-w-[140px]">{pdf.name}</span>
                    <span className="text-[10px] text-muted-foreground">PDF Document</span>
                  </div>
                  {removePDF && (
                    <button
                      type="button"
                      onClick={() => removePDF(index)}
                      className="ml-2 p-1 hover:bg-secondary/50 rounded-full transition-[background-color,transform,opacity] duration-[var(--motion-duration-content)] ease-[var(--motion-ease-out)] opacity-0 scale-75 group-hover/pdf:opacity-100 group-hover/pdf:scale-100 motion-reduce:transform-none cursor-pointer"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
              </motion.div>
            ))}
          </motion.div>
        )}
      </AnimatePresence>
    </>
  );
}

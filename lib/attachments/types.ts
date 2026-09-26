export type AttachmentCategory = 'image' | 'video' | 'audio' | 'pdf' | 'code' | 'document' | 'other';

export type AttachmentStatus = 'compressing' | 'uploading' | 'ready' | 'error';

export interface AttachmentDescriptor {
  id: string;
  name: string;
  size: number;
  mimeType: string;
  category: AttachmentCategory;
  fileId?: string;
  url?: string;
  storageObjectKey?: string;
}

export interface ChatAttachmentItem {
  id: string;
  file: File;
  name: string;
  size: number;
  mimeType: string;
  category: AttachmentCategory;
  previewUrl: string; // Object URL or data URL for instant rendering
  status: AttachmentStatus;
  progress: number; // 0 to 100
  error?: string;
  inlinedText?: string; // For text/code files (.py, .ts, .json, .csv, .md, .xyz)
  dataUrl?: string; // In-memory data URL for immediate AI inference turn
  descriptor?: AttachmentDescriptor;
}

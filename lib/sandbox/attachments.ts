/**
 * How a file the computer hands back becomes something the chat can show.
 *
 * Kept free of server imports: the mapping rules (name, MIME type, category,
 * size limits) are the part worth testing on their own, and the tool layer
 * around them only moves bytes.
 */
import type { AttachmentCategory } from '@/lib/attachments/types';

/**
 * The provider caps one file read at 10 MiB. Anything larger has to be split
 * or trimmed on the machine before it can be shared.
 */
export const MAX_SHARE_BYTES = 10 * 1024 * 1024;

/**
 * How long a screenshot of the desktop may take before the tool gives up.
 * The first one after a cold pause can wait on the desktop's own start-up.
 */
export const DESKTOP_SCREENSHOT_TIMEOUT_MS = 90_000;

/** The file names a screenshot is saved under, and its MIME type. */
export const SCREENSHOT_FILE_NAME = 'screenshot.png';
export const SCREENSHOT_MIME_TYPE = 'image/png';

export const DEFAULT_SHARE_MIME_TYPE = 'application/octet-stream';

const MIME_BY_EXTENSION: Record<string, string> = {
  avif: 'image/avif',
  bmp: 'image/bmp',
  csv: 'text/csv',
  gif: 'image/gif',
  gz: 'application/gzip',
  htm: 'text/html',
  html: 'text/html',
  ico: 'image/x-icon',
  jpeg: 'image/jpeg',
  jpg: 'image/jpeg',
  json: 'application/json',
  log: 'text/plain',
  md: 'text/markdown',
  mp3: 'audio/mpeg',
  mp4: 'video/mp4',
  pdf: 'application/pdf',
  png: 'image/png',
  py: 'text/x-python',
  sql: 'application/sql',
  svg: 'image/svg+xml',
  tar: 'application/x-tar',
  tif: 'image/tiff',
  tiff: 'image/tiff',
  ts: 'text/x-typescript',
  tsv: 'text/tab-separated-values',
  txt: 'text/plain',
  webm: 'video/webm',
  webp: 'image/webp',
  xls: 'application/vnd.ms-excel',
  xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  xml: 'application/xml',
  yml: 'application/yaml',
  yaml: 'application/yaml',
  zip: 'application/zip',
};

const CODE_MIME_TYPES = new Set([
  'application/javascript',
  'application/json',
  'application/sql',
  'application/xml',
  'application/yaml',
  'text/css',
  'text/html',
  'text/javascript',
  'text/markdown',
  'text/x-python',
  'text/x-typescript',
  'text/x-sh',
  'text/x-shellscript',
]);

const TEXT_MIME_TYPES = new Set([
  'text/csv',
  'text/tab-separated-values',
  'text/plain',
]);

/** The descriptor a chat message carries for one shared file. */
export interface SharedFileDescriptor {
  category: AttachmentCategory;
  fileId: string;
  id: string;
  mimeType: string;
  name: string;
  size: number;
  source: 'computer';
}

/** The part of a path after the last slash, trimmed to what a filename allows. */
export function fileNameFromPath(path: string): string {
  const segments = path.split('/').filter(Boolean);
  const base = segments.length > 0 ? segments[segments.length - 1] : 'file';
  const cleaned = base.replace(/[\u0000-\u001f\u007f]/g, '').trim();
  const safe = cleaned.length > 0 ? cleaned : 'file';
  return safe.length > 255 ? safe.slice(-255) : safe;
}

/** The extension of a filename, lowercased, without the dot. */
export function extensionOf(filename: string): string {
  const dot = filename.lastIndexOf('.');
  if (dot === -1 || dot === filename.length - 1) return '';
  return filename.slice(dot + 1).toLowerCase();
}

/**
 * A best-effort MIME type from the file's extension. The stored file is
 * re-inspected from the bytes on finalize, so this only decides what the
 * browser is offered before that check runs.
 */
export function inferMimeType(filename: string): string {
  return MIME_BY_EXTENSION[extensionOf(filename)] ?? DEFAULT_SHARE_MIME_TYPE;
}

/** How the chat groups a file: image, pdf, video, audio, code or document. */
export function attachmentCategory(mimeType: string): AttachmentCategory {
  const normalized = mimeType.split(';', 1)[0].trim().toLowerCase();
  if (normalized.startsWith('image/')) return 'image';
  if (normalized.startsWith('video/')) return 'video';
  if (normalized.startsWith('audio/')) return 'audio';
  if (normalized === 'application/pdf') return 'pdf';
  if (CODE_MIME_TYPES.has(normalized)) return 'code';
  if (TEXT_MIME_TYPES.has(normalized)) return 'document';
  return 'document';
}

export interface DescribeSharedFileInput {
  fileId: string;
  mimeType: string;
  name: string;
  size: number;
}

/**
 * The descriptor written onto the assistant message. `id` mirrors `fileId`
 * because the chat's renderer keys attachments by `id`.
 */
export function describeSharedFile(input: DescribeSharedFileInput): SharedFileDescriptor {
  const mimeType = input.mimeType.split(';', 1)[0].trim().toLowerCase() || DEFAULT_SHARE_MIME_TYPE;
  return {
    category: attachmentCategory(mimeType),
    fileId: input.fileId,
    id: input.fileId,
    mimeType,
    name: input.name,
    size: input.size,
    source: 'computer',
  };
}

/** A byte count as a short, human label for the timeline. */
export function formatByteSize(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes < 0) return '0 B';
  if (bytes < 1024) return `${Math.round(bytes)} B`;
  if (bytes < 1024 * 1024) return `${Math.round((bytes / 1024) * 10) / 10} KB`;
  return `${Math.round((bytes / (1024 * 1024)) * 10) / 10} MB`;
}

/** True when a URL the model asked to capture is safe to hand to the browser. */
export function isCapturableUrl(value: string): boolean {
  try {
    const url = new URL(value);
    return url.protocol === 'http:' || url.protocol === 'https:';
  } catch {
    return false;
  }
}

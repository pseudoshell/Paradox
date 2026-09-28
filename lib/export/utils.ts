/**
 * Utility functions for artifact and report document exports.
 */

export function sanitizeFilename(title: string): string {
  const clean = title
    .normalize('NFKD')
    .replace(/[^a-zA-Z0-9\s-]/g, '')
    .trim()
    .replace(/\s+/g, '-')
    .replace(/-+/g, '-')
    .toLowerCase()
    .slice(0, 80);

  return clean || 'deep-research-report';
}

export function getExportFilename(title: string, extension: string, date?: string | number | Date): string {
  const base = sanitizeFilename(title);
  const now = date ? new Date(date) : new Date();
  const dateStr = !isNaN(now.getTime())
    ? now.toISOString().slice(0, 10)
    : new Date().toISOString().slice(0, 10);

  const ext = extension.startsWith('.') ? extension.slice(1) : extension;
  return `paradox-${base}-${dateStr}.${ext}`;
}

export function formatExportDate(date?: string | number | Date): string {
  const target = date ? new Date(date) : new Date();
  if (isNaN(target.getTime())) return new Date().toLocaleDateString('en-US', { year: 'numeric', month: 'long', day: 'numeric' });
  return target.toLocaleDateString('en-US', { year: 'numeric', month: 'long', day: 'numeric' });
}

export function triggerBlobDownload(blob: Blob, filename: string): void {
  if (typeof window === 'undefined') return;
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  anchor.style.display = 'none';
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

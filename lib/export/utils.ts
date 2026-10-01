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

/**
 * Escapes characters for safe interpolation into HTML attributes and body text.
 */
export function escapeHtml(str: string | null | undefined): string {
  if (!str || typeof str !== 'string') return '';
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

/**
 * Verifies that a URL string uses a safe HTTP or HTTPS protocol.
 * Rejects javascript:, data:, file:, vbscript:, and malformed strings.
 */
export function isSafeHttpUrl(urlString: string | null | undefined): boolean {
  if (!urlString || typeof urlString !== 'string') return false;
  try {
    const parsed = new URL(urlString);
    return parsed.protocol === 'http:' || parsed.protocol === 'https:';
  } catch {
    return false;
  }
}

/**
 * Strips executable scripts, dangerous HTML tags, and inline event handlers
 * from Markdown HTML output before rendering to printable frames or exports.
 */
export function sanitizeHtmlForPrint(html: string | null | undefined): string {
  if (!html || typeof html !== 'string') return '';

  let sanitized = html;

  // 1. Strip dangerous tags and their content: script, iframe, object, embed, applet, form, base, meta, link
  sanitized = sanitized.replace(/<script\b[^<]*(?:(?!<\/script>)<[^<]*)*<\/script>/gi, '');
  sanitized = sanitized.replace(/<iframe\b[^<]*(?:(?!<\/iframe>)<[^<]*)*<\/iframe>/gi, '');
  sanitized = sanitized.replace(/<object\b[^<]*(?:(?!<\/object>)<[^<]*)*<\/object>/gi, '');
  sanitized = sanitized.replace(/<embed\b[^>]*>/gi, '');
  sanitized = sanitized.replace(/<applet\b[^<]*(?:(?!<\/applet>)<[^<]*)*<\/applet>/gi, '');
  sanitized = sanitized.replace(/<form\b[^<]*(?:(?!<\/form>)<[^<]*)*<\/form>/gi, '');
  sanitized = sanitized.replace(/<base\b[^>]*>/gi, '');
  sanitized = sanitized.replace(/<meta\b[^>]*>/gi, '');
  sanitized = sanitized.replace(/<link\b[^>]*>/gi, '');

  // 2. Strip inline event handlers on any tag (e.g. onload, onerror, onclick, etc.)
  sanitized = sanitized.replace(/\s+on[a-zA-Z]+\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi, '');

  // 3. Neutralize dangerous URL schemes in href and src attributes (javascript:, vbscript:, data: except safe image data)
  sanitized = sanitized.replace(/(href|src)\s*=\s*(["'])(.*?)\2/gi, (match, attr, quote, val) => {
    const cleanVal = val.trim().toLowerCase();
    if (
      cleanVal.startsWith('javascript:') ||
      cleanVal.startsWith('vbscript:') ||
      (cleanVal.startsWith('data:') && !cleanVal.startsWith('data:image/'))
    ) {
      return `${attr}=${quote}#${quote}`;
    }
    return match;
  });

  return sanitized;
}


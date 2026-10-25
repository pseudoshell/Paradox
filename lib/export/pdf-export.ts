import { marked } from 'marked';
import type { ExportDocumentData } from './types.ts';
import {
  getExportFilename,
  formatExportDate,
  triggerBlobDownload,
  escapeHtml,
  isSafeHttpUrl,
  sanitizeHtmlForPrint,
} from './utils.ts';

/**
 * Builds a publication-grade standalone HTML string for PDF rendering and printing.
 */
export function buildDocumentHtml(data: ExportDocumentData): string {
  const { title, markdown, sources = [], date, kind = 'deep-research-report' } = data;
  const formattedDate = formatExportDate(date);
  const isResearchReport = kind === 'deep-research-report';
  const subtitle = isResearchReport ? 'Paradox AI • Deep Research Report' : 'Paradox AI • Document Artifact';

  const safeTitle = escapeHtml(title || 'Paradox Document');
  const safeSubtitle = escapeHtml(subtitle);
  const safeFormattedDate = escapeHtml(formattedDate);

  const rawBodyHtml = marked.parse(markdown || '', { gfm: true, breaks: true }) as string;
  const bodyHtml = sanitizeHtmlForPrint(rawBodyHtml);

  const validSources = sources.filter((s) => s && isSafeHttpUrl(s.url));
  const sourcesHtml = validSources.length > 0
    ? `
      <section class="export-sources-section">
        <h2>References &amp; Verified Sources</h2>
        <ol class="export-sources-list">
          ${validSources
            .map((s) => {
              const rawTitle = s.title?.trim() || s.domain || s.url;
              const safeItemTitle = escapeHtml(rawTitle);
              const safeUrl = escapeHtml(s.url);
              const domainLabel = s.domain && !rawTitle.includes(s.domain)
                ? `<span class="source-domain"> — ${escapeHtml(s.domain)}</span>`
                : '';
              return `<li><a href="${safeUrl}" target="_blank" rel="noopener noreferrer">${safeItemTitle}</a>${domainLabel}</li>`;
            })
            .join('\n')}
        </ol>
      </section>
    `
    : '';

  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <title>${safeTitle}</title>
  <style>
    @page {
      size: A4;
      margin: 20mm;
    }
    * {
      box-sizing: border-box;
      -webkit-print-color-adjust: exact;
      print-color-adjust: exact;
    }
    body {
      font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Helvetica, Arial, sans-serif;
      color: #09090b;
      background: #ffffff;
      line-height: 1.6;
      font-size: 13.5px;
      margin: 0;
      padding: 24px;
    }
    .export-header {
      border-bottom: 1.5px solid #e4e4e7;
      padding-bottom: 16px;
      margin-bottom: 24px;
    }
    .export-brand {
      font-size: 11px;
      font-weight: 600;
      text-transform: uppercase;
      letter-spacing: 0.08em;
      color: #71717a;
      margin-bottom: 6px;
    }
    .export-title {
      font-size: 24px;
      font-weight: 700;
      color: #09090b;
      margin: 0 0 8px 0;
      line-height: 1.25;
    }
    .export-meta {
      font-size: 12px;
      color: #71717a;
      margin: 0;
    }
    h1, h2, h3, h4, h5, h6 {
      color: #18181b;
      font-weight: 600;
      line-height: 1.3;
      page-break-after: avoid;
      break-after: avoid;
    }
    h1 { font-size: 20px; margin-top: 28px; margin-bottom: 12px; }
    h2 { font-size: 16px; margin-top: 24px; margin-bottom: 10px; border-bottom: 1px solid #f4f4f5; padding-bottom: 4px; }
    h3 { font-size: 14px; margin-top: 20px; margin-bottom: 8px; }
    h4 { font-size: 13px; margin-top: 16px; margin-bottom: 6px; }
    p { margin: 0 0 12px 0; }
    ul, ol { margin: 0 0 14px 0; padding-left: 24px; }
    li { margin-bottom: 4px; }
    blockquote {
      margin: 14px 0;
      padding: 8px 16px;
      border-left: 3px solid #18181b;
      background: #fafafa;
      color: #52525b;
      font-style: italic;
    }
    code {
      font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;
      font-size: 12px;
      background: #f4f4f5;
      padding: 2px 4px;
      border-radius: 4px;
      color: #27272a;
    }
    pre {
      background: #f4f4f5;
      padding: 12px 14px;
      border-radius: 6px;
      overflow-x: auto;
      page-break-inside: avoid;
      break-inside: avoid;
      margin: 14px 0;
    }
    pre code {
      background: transparent;
      padding: 0;
      border-radius: 0;
      font-size: 11.5px;
      line-height: 1.45;
    }
    table {
      width: 100%;
      border-collapse: collapse;
      margin: 16px 0;
      font-size: 12px;
      page-break-inside: avoid;
      break-inside: avoid;
    }
    th, td {
      border: 1px solid #e4e4e7;
      padding: 6px 10px;
      text-align: left;
    }
    th {
      background: #f4f4f5;
      font-weight: 600;
      color: #18181b;
    }
    tr:nth-child(even) td {
      background: #fafafa;
    }
    a {
      color: #2563eb;
      text-decoration: underline;
    }
    hr {
      border: none;
      border-top: 1px solid #e4e4e7;
      margin: 20px 0;
    }
    .export-sources-section {
      margin-top: 36px;
      border-top: 1.5px solid #e4e4e7;
      padding-top: 16px;
      page-break-before: auto;
    }
    .export-sources-list {
      padding-left: 20px;
      font-size: 12px;
    }
    .export-sources-list li {
      margin-bottom: 6px;
    }
    .source-domain {
      color: #71717a;
      font-style: italic;
    }
  </style>
</head>
<body>
  <header class="export-header">
    <div class="export-brand">${safeSubtitle}</div>
    <h1 class="export-title">${safeTitle}</h1>
    <p class="export-meta">Generated on ${safeFormattedDate} • Paradox AI</p>
  </header>
  <main class="export-content">
    ${bodyHtml}
  </main>
  ${sourcesHtml}
</body>
</html>`;
}

/**
 * Direct high-quality vector PDF export via server API.
 */
export async function exportToPdf(data: ExportDocumentData): Promise<void> {
  if (typeof window === 'undefined') return;

  const filename = getExportFilename(data.title, 'pdf', data.date);

  try {
    const res = await fetch('/api/export/pdf', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        title: data.title,
        content: data.markdown,
        markdown: data.markdown,
        sources: data.sources || [],
        kind: data.kind || 'deep-research-report',
        date: data.date,
        meta: data.meta,
      }),
    });

    if (!res.ok) {
      const errText = await res.text();
      throw new Error(errText || 'Failed to generate PDF');
    }

    const blob = await res.blob();
    triggerBlobDownload(blob, filename);
  } catch (error) {
    console.warn('[PDF Export] Direct PDF generation failed, falling back to print dialog:', error);
    printArtifactDocument(data);
  }
}

/**
 * Triggers clean native vector print / save-as-PDF using an isolated printable iframe.
 */
export function printArtifactDocument(data: ExportDocumentData): void {
  if (typeof window === 'undefined') return;

  const html = buildDocumentHtml(data);
  const iframe = document.createElement('iframe');
  // The print document is built from model-authored markdown, so the frame is
  // sandboxed before it is attached. Omitting `allow-scripts` means injected
  // script and `javascript:` URLs cannot execute; `allow-same-origin` keeps the
  // parent's DOM access (needed for document.write and focus) and `allow-modals`
  // permits the Window.print() call below.
  iframe.setAttribute('sandbox', 'allow-same-origin allow-modals');
  iframe.style.position = 'fixed';
  iframe.style.right = '0';
  iframe.style.bottom = '0';
  iframe.style.width = '0';
  iframe.style.height = '0';
  iframe.style.border = '0';

  document.body.appendChild(iframe);

  const doc = iframe.contentWindow?.document;
  if (!doc) {
    iframe.remove();
    window.print();
    return;
  }

  doc.open();
  doc.write(html);
  doc.close();

  iframe.contentWindow?.focus();
  setTimeout(() => {
    try {
      iframe.contentWindow?.print();
    } finally {
      setTimeout(() => iframe.remove(), 1000);
    }
  }, 250);
}

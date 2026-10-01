import type { ExportDocumentData } from './types.ts';
import { getExportFilename, formatExportDate, triggerBlobDownload, isSafeHttpUrl } from './utils.ts';

/**
 * Compiles an artifact or research report into enhanced GitHub Flavored Markdown with YAML metadata.
 */
export function compileEnhancedMarkdown(data: ExportDocumentData): string {
  const { title, markdown, sources = [], date, kind = 'deep-research-report' } = data;
  const formattedDate = formatExportDate(date);
  const isoDate = date ? new Date(date).toISOString().slice(0, 10) : new Date().toISOString().slice(0, 10);

  const frontmatter = [
    '---',
    `title: ${JSON.stringify(title)}`,
    `date: ${isoDate}`,
    `type: ${JSON.stringify(kind === 'deep-research-report' ? 'Deep Research Report' : 'Document Artifact')}`,
    `sources_count: ${sources.length}`,
    'exported_by: "Paradox AI"',
    '---',
    '',
  ].join('\n');

  let body = markdown.trim();

  // If the markdown does not already start with an H1 matching the title, prepend it
  if (!body.startsWith('# ')) {
    body = `# ${title}\n\n*Generated on ${formattedDate} by Paradox AI*\n\n${body}`;
  }

  // If sources exist and are not already embedded in the markdown text, append an appendix
  if (sources.length > 0 && !body.toLowerCase().includes('## references') && !body.toLowerCase().includes('## sources')) {
    const sourcesSection = [
      '',
      '---',
      '',
      '## References & Verified Sources',
      '',
      ...sources.map((s, idx) => {
        const rawTitle = s.title?.trim() || s.domain || s.url;
        const itemTitle = rawTitle.replace(/[[\]]/g, '\\$&');
        const domainSuffix = s.domain && !rawTitle.includes(s.domain) ? ` — *${s.domain}*` : '';
        if (isSafeHttpUrl(s.url)) {
          return `${idx + 1}. [${itemTitle}](${s.url})${domainSuffix}`;
        }
        return `${idx + 1}. ${itemTitle}${domainSuffix}`;
      }),
    ].join('\n');

    body = `${body}\n${sourcesSection}`;
  }

  return `${frontmatter}${body}\n`;
}

/**
 * Downloads the artifact as a clean, standardized Markdown file.
 */
export function exportToMarkdown(data: ExportDocumentData): void {
  const compiled = compileEnhancedMarkdown(data);
  const filename = getExportFilename(data.title, 'md', data.date);
  const blob = new Blob([compiled], { type: 'text/markdown;charset=utf-8' });
  triggerBlobDownload(blob, filename);
}

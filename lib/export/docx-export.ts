import {
  Document,
  Packer,
  Paragraph,
  TextRun,
  HeadingLevel,
  Table,
  TableRow,
  TableCell,
  WidthType,
  BorderStyle,
  ShadingType,
  ExternalHyperlink,
  AlignmentType,
} from 'docx';
import { marked, type Tokens } from 'marked';
import type { ExportDocumentData, ExportSource } from './types.ts';
import { getExportFilename, formatExportDate, triggerBlobDownload, isSafeHttpUrl } from './utils.ts';

/**
 * Converts inline markdown tokens to docx TextRun and ExternalHyperlink elements.
 */
function parseInlineMarkdown(text: string): (TextRun | ExternalHyperlink)[] {
  if (!text) return [];
  const tokens = marked.Lexer.lexInline(text);
  const elements: (TextRun | ExternalHyperlink)[] = [];

  for (const token of tokens) {
    switch (token.type) {
      case 'text':
        elements.push(new TextRun({ text: token.text }));
        break;

      case 'strong':
        elements.push(new TextRun({ text: token.text, bold: true }));
        break;

      case 'em':
        elements.push(new TextRun({ text: token.text, italics: true }));
        break;

      case 'del':
        elements.push(new TextRun({ text: token.text, strike: true }));
        break;

      case 'codespan':
        elements.push(
          new TextRun({
            text: ` ${token.text} `,
            font: 'Consolas',
            size: 19, // ~9.5pt
            shading: {
              type: ShadingType.CLEAR,
              fill: 'F4F4F5',
            },
          }),
        );
        break;

      case 'link':
        if (isSafeHttpUrl(token.href)) {
          elements.push(
            new ExternalHyperlink({
              link: token.href,
              children: [
                new TextRun({
                  text: token.text,
                  color: '2563EB',
                  underline: {},
                }),
              ],
            }),
          );
        } else {
          elements.push(new TextRun({ text: token.text }));
        }
        break;

      default:
        elements.push(new TextRun({ text: (token as any).raw || '' }));
        break;
    }
  }

  return elements;
}

const borderStyle = {
  style: BorderStyle.SINGLE,
  size: 1,
  color: 'E4E4E7',
};

const cellBorders = {
  top: borderStyle,
  bottom: borderStyle,
  left: borderStyle,
  right: borderStyle,
};

/**
 * Constructs a production-grade docx Document from ExportDocumentData.
 */
export function buildDocxDocument(data: ExportDocumentData): Document {
  const { title, markdown, sources = [], date, kind = 'deep-research-report' } = data;
  const formattedDate = formatExportDate(date);
  const isResearchReport = kind === 'deep-research-report';
  const subtitleLabel = isResearchReport ? 'Paradox AI • Deep Research Report' : 'Paradox AI • Document Artifact';

  const children: (Paragraph | Table)[] = [];

  // 1. Document Title Header
  children.push(
    new Paragraph({
      heading: HeadingLevel.TITLE,
      spacing: { before: 0, after: 120 },
      children: [
        new TextRun({
          text: title,
          bold: true,
          size: 44, // 22pt
          color: '09090B',
          font: 'Calibri',
        }),
      ],
    }),
  );

  // 2. Metadata Subtitle
  children.push(
    new Paragraph({
      spacing: { before: 0, after: 360 },
      children: [
        new TextRun({
          text: `${subtitleLabel} • ${formattedDate}`,
          color: '71717A',
          size: 20, // 10pt
          font: 'Calibri',
        }),
      ],
    }),
  );

  // 3. Parse Markdown Tokens
  const tokens = marked.lexer(markdown || '');

  for (const token of tokens) {
    switch (token.type) {
      case 'heading': {
        let headingLevel: (typeof HeadingLevel)[keyof typeof HeadingLevel];
        let fontSize = 28;
        if (token.depth === 1) {
          headingLevel = HeadingLevel.HEADING_1;
          fontSize = 32; // 16pt
        } else if (token.depth === 2) {
          headingLevel = HeadingLevel.HEADING_2;
          fontSize = 28; // 14pt
        } else if (token.depth === 3) {
          headingLevel = HeadingLevel.HEADING_3;
          fontSize = 24; // 12pt
        } else {
          headingLevel = HeadingLevel.HEADING_4;
          fontSize = 22; // 11pt
        }

        children.push(
          new Paragraph({
            heading: headingLevel,
            spacing: { before: 240, after: 120 },
            children: [
              new TextRun({
                text: token.text,
                bold: true,
                size: fontSize,
                color: '18181B',
                font: 'Calibri',
              }),
            ],
          }),
        );
        break;
      }

      case 'paragraph': {
        children.push(
          new Paragraph({
            spacing: { before: 0, after: 140 },
            children: parseInlineMarkdown(token.text),
          }),
        );
        break;
      }

      case 'code': {
        // Multi-line Code Block
        const codeLines = token.text.split('\n');
        for (const line of codeLines) {
          children.push(
            new Paragraph({
              spacing: { before: 0, after: 40 },
              shading: {
                type: ShadingType.CLEAR,
                fill: 'F4F4F5',
              },
              children: [
                new TextRun({
                  text: line || ' ',
                  font: 'Consolas',
                  size: 19, // 9.5pt
                  color: '27272A',
                }),
              ],
            }),
          );
        }
        break;
      }

      case 'blockquote': {
        const quoteText = token.text.replace(/^>\s*/gm, '').trim();
        children.push(
          new Paragraph({
            spacing: { before: 120, after: 140 },
            border: {
              left: {
                color: '09090B',
                size: 3,
                style: BorderStyle.SINGLE,
                space: 12,
              },
            },
            children: [
              new TextRun({
                text: quoteText,
                italics: true,
                color: '52525B',
              }),
            ],
          }),
        );
        break;
      }

      case 'list': {
        const isOrdered = token.ordered;
        token.items.forEach((item: Tokens.ListItem, itemIdx: number) => {
          const prefix = isOrdered ? `${itemIdx + 1}.  ` : '•  ';
          children.push(
            new Paragraph({
              spacing: { before: 0, after: 80 },
              indent: { left: 360 },
              children: [
                new TextRun({ text: prefix, bold: isOrdered, color: '71717A' }),
                ...parseInlineMarkdown(item.text),
              ],
            }),
          );
        });
        break;
      }

      case 'table': {
        const tableRows: TableRow[] = [];

        // Header Row
        if (token.header && token.header.length > 0) {
          tableRows.push(
            new TableRow({
              tableHeader: true,
              children: token.header.map(
                (cell: Tokens.TableCell) =>
                  new TableCell({
                    shading: {
                      type: ShadingType.CLEAR,
                      fill: 'F4F4F5',
                    },
                    borders: cellBorders,
                    margins: { top: 100, bottom: 100, left: 140, right: 140 },
                    children: [
                      new Paragraph({
                        children: [
                          new TextRun({
                            text: cell.text,
                            bold: true,
                            size: 20,
                            color: '18181B',
                          }),
                        ],
                      }),
                    ],
                  }),
              ),
            }),
          );
        }

        // Data Rows
        if (token.rows && token.rows.length > 0) {
          token.rows.forEach((row: Tokens.TableCell[], rowIdx: number) => {
            tableRows.push(
              new TableRow({
                children: row.map(
                  (cell: Tokens.TableCell) =>
                    new TableCell({
                      shading: rowIdx % 2 === 1 ? { type: ShadingType.CLEAR, fill: 'FAFAFA' } : undefined,
                      borders: cellBorders,
                      margins: { top: 80, bottom: 80, left: 140, right: 140 },
                      children: [
                        new Paragraph({
                          children: parseInlineMarkdown(cell.text),
                        }),
                      ],
                    }),
                ),
              }),
            );
          });
        }

        children.push(
          new Table({
            width: { size: 100, type: WidthType.PERCENTAGE },
            rows: tableRows,
          }),
        );
        children.push(new Paragraph({ spacing: { before: 120, after: 120 } }));
        break;
      }

      case 'hr': {
        children.push(
          new Paragraph({
            spacing: { before: 180, after: 180 },
            border: {
              bottom: {
                color: 'E4E4E7',
                size: 1,
                style: BorderStyle.SINGLE,
              },
            },
          }),
        );
        break;
      }
    }
  }

  // 4. Append References & Verified Sources Section (if available)
  if (sources.length > 0) {
    children.push(
      new Paragraph({
        heading: HeadingLevel.HEADING_2,
        spacing: { before: 360, after: 140 },
        children: [
          new TextRun({
            text: 'References & Verified Sources',
            bold: true,
            size: 28,
            color: '18181B',
          }),
        ],
      }),
    );

    sources.forEach((source: ExportSource, idx: number) => {
      const sourceTitle = source.title?.trim() || source.domain || source.url;
      const domainLabel = source.domain && !sourceTitle.includes(source.domain) ? ` (${source.domain})` : '';

      const isSafe = isSafeHttpUrl(source.url);
      const linkOrText = isSafe
        ? new ExternalHyperlink({
            link: source.url,
            children: [
              new TextRun({
                text: sourceTitle,
                color: '2563EB',
                underline: {},
              }),
            ],
          })
        : new TextRun({
            text: sourceTitle,
            color: '18181B',
          });

      children.push(
        new Paragraph({
          spacing: { before: 0, after: 80 },
          indent: { left: 360 },
          children: [
            new TextRun({ text: `[${idx + 1}]  `, color: '71717A', bold: true }),
            linkOrText,
            new TextRun({ text: domainLabel, color: '71717A', italics: true }),
          ],
        }),
      );
    });
  }

  return new Document({
    sections: [
      {
        properties: {
          page: {
            margin: {
              top: 1440, // 1 inch (1440 twips)
              right: 1440,
              bottom: 1440,
              left: 1440,
            },
          },
        },
        children,
      },
    ],
  });
}

/**
 * Builds and downloads the artifact as a native Microsoft Word (.docx) document.
 */
export async function exportToDocx(data: ExportDocumentData): Promise<void> {
  const doc = buildDocxDocument(data);
  const blob = await Packer.toBlob(doc);
  const filename = getExportFilename(data.title, 'docx', data.date);
  triggerBlobDownload(blob, filename);
}

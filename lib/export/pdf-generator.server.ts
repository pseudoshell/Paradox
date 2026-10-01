import {
  PDFDocument,
  rgb,
  StandardFonts,
  PDFName,
  PDFString,
  type PDFFont,
  type PDFPage,
} from 'pdf-lib';
import fontkit from '@pdf-lib/fontkit';
import { readFileSync, existsSync } from 'node:fs';
import path from 'node:path';
import { marked, Lexer, type Tokens } from 'marked';
import sharp from 'sharp';
import { mathjax } from '@mathjax/src/mjs/mathjax.js';
import { TeX } from '@mathjax/src/mjs/input/tex.js';
import { SVG } from '@mathjax/src/mjs/output/svg.js';
import { MathJaxNewcmFont } from '@mathjax/mathjax-newcm-font/mjs/svg.js';
import { liteAdaptor } from '@mathjax/src/mjs/adaptors/liteAdaptor.js';
import { RegisterHTMLHandler } from '@mathjax/src/mjs/handlers/html.js';
import '@mathjax/src/mjs/util/asyncLoad/esm.js';
import '@mathjax/src/mjs/input/tex/base/BaseConfiguration.js';
import '@mathjax/src/mjs/input/tex/ams/AmsConfiguration.js';

import type { ExportDocumentData, ExportSource } from './types.ts';
import { formatExportDate, isSafeHttpUrl } from './utils.ts';

// Layout & Spacing Constants
const PAGE_WIDTH = 595.28; // A4 width in pt
const PAGE_HEIGHT = 841.89; // A4 height in pt
const MARGIN = 48; // 48pt margins (left, right, top, bottom)
const CONTENT_WIDTH = PAGE_WIDTH - MARGIN * 2; // ~499pt printable width
const FONT_SIZE = 11;
const LINE_GAP = 5;

const SPACE_BEFORE_HEADING = 14;
const SPACE_AFTER_HEADING = 6;
const SPACE_AFTER_PARAGRAPH = 7;
const SPACE_BEFORE_TABLE = 10;
const SPACE_AFTER_TABLE = 14;
const SPACE_AFTER_LIST = 6;
const SPACE_AFTER_BLOCKQUOTE = 8;
const SPACE_AFTER_CODE = 16;
const KEEP_WITH_NEXT_MIN_SPACE_TABLE = 140;
const KEEP_WITH_NEXT_MIN_SPACE_GENERIC = 50;

const MATH_SVG_SCALE_FACTOR = 4;
const MATH_DISPLAY_MAX_WIDTH_RATIO = 0.95;
const MATH_DISPLAY_MAX_HEIGHT_RATIO = 0.28;
const MATH_DISPLAY_MIN_HEIGHT_MULTIPLIER = 1.4;
const MATH_DISPLAY_SPACING_MULTIPLIER = 0.65;
const MATH_INLINE_BASELINE_MULTIPLIER = 0.25;

// Lazy MathJax Singleton
let cachedMjDocument: any = null;
let cachedMjAdaptor: any = null;

function getMathJax() {
  if (cachedMjDocument && cachedMjAdaptor) {
    return { mjDocument: cachedMjDocument, mjAdaptor: cachedMjAdaptor };
  }
  try {
    const adaptor = liteAdaptor();
    RegisterHTMLHandler(adaptor);
    const tex = new TeX({ packages: ['base', 'ams'] });
    const svg = new SVG({ fontCache: 'local', fontData: MathJaxNewcmFont });
    cachedMjDocument = mathjax.document('', { InputJax: tex, OutputJax: svg });
    cachedMjAdaptor = adaptor;
    return { mjDocument: cachedMjDocument, mjAdaptor: cachedMjAdaptor };
  } catch (err) {
    console.warn('[PDF Generator] MathJax initialization failed:', err);
    return null;
  }
}

function extractMathSvg(markup: string): string {
  const match = markup.match(/<svg[^>]*>[\s\S]*?<\/svg>/);
  if (!match) throw new Error('No SVG element found in MathJax output');
  return match[0];
}

function cleanMathSvg(
  svg: string,
  options: {
    removeRectElements?: boolean;
    removeLineElements?: boolean;
  } = {},
): string {
  let out = svg;
  out = out.replace(/stroke="[^"]*"/g, '');
  out = out.replace(/stroke-width="[^"]*"/g, '');
  out = out.replace(/stroke-opacity="[^"]*"/g, '');
  out = out.replace(/stroke-dasharray="[^"]*"/g, '');
  out = out.replace(/stroke-linecap="[^"]*"/g, '');
  out = out.replace(/stroke-linejoin="[^"]*"/g, '');
  out = out.replace(/outline="[^"]*"/g, '');
  out = out.replace(/border="[^"]*"/g, '');
  out = out.replace(/fill-opacity="[^"]*"/g, '');
  out = out.replace(/opacity="[^"]*"/g, '');
  out = out.replace(/style="([^"]*)"/g, (_match, styles) => {
    const cleaned = String(styles)
      .replace(/stroke[^;]*;?/g, '')
      .replace(/border[^;]*;?/g, '')
      .replace(/outline[^;]*;?/g, '')
      .replace(/;;+/g, ';')
      .replace(/^;|;$/g, '');
    return cleaned ? `style="${cleaned}"` : '';
  });
  if (options.removeRectElements) {
    out = out.replace(/<rect\b[^>]*\/>/g, '');
    out = out.replace(/<rect\b[^>]*>[\s\S]*?<\/rect>/g, '');
  }
  if (options.removeLineElements) {
    out = out.replace(/<line\b[^>]*\/>/g, '');
    out = out.replace(/<line\b[^>]*>[\s\S]*?<\/line>/g, '');
  }
  return out;
}

function simplifyLatex(lx: string): string {
  return (lx || '')
    .replace(/\\,|\\;|\\:\s*/g, ' ')
    .replace(/\\displaystyle|\\textstyle|\\scriptstyle/g, '')
    .replace(/\\text\{([^}]*)\}/g, '$1')
    .replace(/\\mathrm\{([^}]*)\}/g, '$1')
    .replace(/\\begin\{[bp]?matrix\}([\s\S]*?)\\end\{[bp]?matrix\}/g, (_m, content) => {
      const norm = String(content)
        .replace(/(?:\\\\|\\cr|\\0|\\n)/g, '; ')
        .replace(/&/g, ', ')
        .replace(/\s+/g, ' ')
        .trim();
      return '[' + norm + ']';
    })
    .replace(/\\begin\{pmatrix\}([\s\S]*?)\\end\{pmatrix\}/g, (_m, content) => {
      const norm = String(content)
        .replace(/(?:\\\\|\\cr|\\0|\\n)/g, '; ')
        .replace(/&/g, ', ')
        .replace(/\s+/g, ' ')
        .trim();
      return '(' + norm + ')';
    })
    .replace(/\\frac\s*\{([^{}]+)\}\s*\{([^{}]+)\}/g, '$1/$2')
    .replace(/\\lambda\b/g, 'lambda')
    .replace(/\\alpha\b/g, 'alpha')
    .replace(/\\beta\b/g, 'beta')
    .replace(/\\gamma\b/g, 'gamma')
    .replace(/\\theta\b/g, 'theta')
    .replace(/\\tau\b/g, 'tau')
    .replace(/\\mu\b/g, 'mu')
    .replace(/\\Delta\b/g, 'Delta');
}

function preprocessMarkdownForCitationsAndMath(md: string): string {
  if (!md) return '';
  const footnoteDefs: Record<string, string> = {};
  md = md.replace(
    /^\[\^([^\]]+)\]:\s*([\s\S]*?)(?=\n{2,}|\n\[\^|\s*$)/gm,
    (_m: string, lbl: string, txt: string) => {
      footnoteDefs[String(lbl)] = String(txt).trim();
      return '';
    },
  );

  const footnoteOrder: string[] = [];
  md = md.replace(/\[\^([^\]]+)\]/g, (_m: string, lbl: string) => {
    const label = String(lbl);
    let idx = footnoteOrder.indexOf(label);
    if (idx === -1) {
      footnoteOrder.push(label);
      idx = footnoteOrder.length - 1;
    }
    return `[${idx + 1}]`;
  });

  const citationOrder: string[] = [];
  md = md.replace(/\[@([^\]]+)\]/g, (_m: string, key: string) => {
    const k = String(key);
    let idx = citationOrder.indexOf(k);
    if (idx === -1) {
      citationOrder.push(k);
      idx = citationOrder.length - 1;
    }
    return `[${idx + 1}]`;
  });

  md = md.replace(/\\begin\{bmatrix\}([\s\S]*?)\\end\{bmatrix\}/g, (_m: string, content: string) => {
    const norm = content
      .replace(/(?:\\\\|\\cr|\\0|\\n)/g, '; ')
      .replace(/&/g, ', ')
      .replace(/\s+/g, ' ')
      .trim();
    return `[${norm}]`;
  });
  md = md.replace(/\\begin\{pmatrix\}([\s\S]*?)\\end\{pmatrix\}/g, (_m: string, content: string) => {
    const norm = content
      .replace(/(?:\\\\|\\cr|\\0|\\n)/g, '; ')
      .replace(/&/g, ', ')
      .replace(/\s+/g, ' ')
      .trim();
    return `(${norm})`;
  });

  if (footnoteOrder.length > 0) {
    md += `\n\n## Notes`;
    footnoteOrder.forEach((label, i) => {
      const text = footnoteDefs[label] || label;
      md += `\n- [${i + 1}] ${text}`;
    });
  }

  return md;
}

interface Seg {
  text: string;
  font: PDFFont;
  size: number;
  color?: ReturnType<typeof rgb>;
  href?: string;
  superscript?: boolean;
  subscript?: boolean;
  break?: boolean;
  center?: boolean;
  latex?: string;
  _drawW?: number;
  _drawH?: number;
  _img?: any;
}

function measureTextWidth(font: PDFFont, text: string, size: number, fallbackMultiplier = 0.5): number {
  try {
    return font.widthOfTextAtSize(text, size);
  } catch {
    return text.length * size * fallbackMultiplier;
  }
}

function isSupportedByFont(ch: string, testFont: PDFFont): boolean {
  if (!testFont) return false;
  try {
    const width = testFont.widthOfTextAtSize(ch, 10);
    return width !== undefined && width > 0;
  } catch {
    return false;
  }
}

/**
 * Generates an authoritative, vector-crisp PDF buffer for an artifact or Deep Research report.
 */
export async function generateArtifactPdfBuffer(data: ExportDocumentData): Promise<Uint8Array> {
  const { title, markdown, sources = [], date, kind = 'deep-research-report', meta } = data;
  const formattedDate = formatExportDate(date);
  const isResearchReport = kind === 'deep-research-report';
  const brandLabel = isResearchReport ? 'PARADOX AI • DEEP RESEARCH REPORT' : 'PARADOX AI • DOCUMENT ARTIFACT';

  const content = preprocessMarkdownForCitationsAndMath(markdown || '');

  const pdfDoc = await PDFDocument.create();
  pdfDoc.registerFontkit(fontkit);

  // 1. Embed Fonts
  let font: PDFFont;
  let fontBold: PDFFont;
  let fontItalic: PDFFont;
  let fontCode: PDFFont;
  const fontGreek = await pdfDoc.embedFont(StandardFonts.Symbol);

  const resolveFontFile = (fontName: string): string => {
    const libFont = path.join(process.cwd(), 'lib/export/fonts', fontName);
    if (existsSync(libFont)) return libFont;
    return path.join(process.cwd(), 'app/api/export/pdf/fonts', fontName);
  };

  const switzerRegular = resolveFontFile('Switzer-Regular.ttf');
  const switzerBold = resolveFontFile('Switzer-Bold.ttf');
  const switzerItalic = resolveFontFile('Switzer-Italic.ttf');

  const geistRegular = resolveFontFile('Geist-Regular.ttf');
  const geistBold = resolveFontFile('Geist-Bold.ttf');
  const geistItalic = resolveFontFile('Geist-RegularItalic.ttf');
  const fontPathMono = resolveFontFile('GeistMono-Regular.ttf');

  // Pre-embed publication logo asynchronously to prevent race conditions during save()
  const logoPath = path.join(process.cwd(), 'public/chaticons/logo_chat.png');
  let preEmbeddedLogo: any = null;
  if (existsSync(logoPath)) {
    try {
      const logoBytes = readFileSync(logoPath);
      preEmbeddedLogo = await pdfDoc.embedPng(logoBytes);
    } catch {
      preEmbeddedLogo = null;
    }
  }

  if (existsSync(switzerRegular) && existsSync(switzerBold)) {
    try {
      font = await pdfDoc.embedFont(readFileSync(switzerRegular));
      fontBold = await pdfDoc.embedFont(readFileSync(switzerBold));
      fontItalic = existsSync(switzerItalic)
        ? await pdfDoc.embedFont(readFileSync(switzerItalic))
        : font;
      fontCode = existsSync(fontPathMono)
        ? await pdfDoc.embedFont(readFileSync(fontPathMono))
        : await pdfDoc.embedFont(StandardFonts.Courier);
    } catch (err) {
      console.warn('[PDF Generator] Failed to load Switzer fonts, falling back to Geist/Helvetica:', err);
      if (existsSync(geistRegular) && existsSync(geistBold)) {
        try {
          font = await pdfDoc.embedFont(readFileSync(geistRegular));
          fontBold = await pdfDoc.embedFont(readFileSync(geistBold));
          fontItalic = existsSync(geistItalic)
            ? await pdfDoc.embedFont(readFileSync(geistItalic))
            : font;
          fontCode = existsSync(fontPathMono)
            ? await pdfDoc.embedFont(readFileSync(fontPathMono))
            : await pdfDoc.embedFont(StandardFonts.Courier);
        } catch {
          font = await pdfDoc.embedFont(StandardFonts.Helvetica);
          fontBold = await pdfDoc.embedFont(StandardFonts.HelveticaBold);
          fontItalic = await pdfDoc.embedFont(StandardFonts.HelveticaOblique);
          fontCode = await pdfDoc.embedFont(StandardFonts.Courier);
        }
      } else {
        font = await pdfDoc.embedFont(StandardFonts.Helvetica);
        fontBold = await pdfDoc.embedFont(StandardFonts.HelveticaBold);
        fontItalic = await pdfDoc.embedFont(StandardFonts.HelveticaOblique);
        fontCode = await pdfDoc.embedFont(StandardFonts.Courier);
      }
    }
  } else if (existsSync(geistRegular) && existsSync(geistBold)) {
    try {
      font = await pdfDoc.embedFont(readFileSync(geistRegular));
      fontBold = await pdfDoc.embedFont(readFileSync(geistBold));
      fontItalic = existsSync(geistItalic)
        ? await pdfDoc.embedFont(readFileSync(geistItalic))
        : font;
      fontCode = existsSync(fontPathMono)
        ? await pdfDoc.embedFont(readFileSync(fontPathMono))
        : await pdfDoc.embedFont(StandardFonts.Courier);
    } catch {
      font = await pdfDoc.embedFont(StandardFonts.Helvetica);
      fontBold = await pdfDoc.embedFont(StandardFonts.HelveticaBold);
      fontItalic = await pdfDoc.embedFont(StandardFonts.HelveticaOblique);
      fontCode = await pdfDoc.embedFont(StandardFonts.Courier);
    }
  } else {
    font = await pdfDoc.embedFont(StandardFonts.Helvetica);
    fontBold = await pdfDoc.embedFont(StandardFonts.HelveticaBold);
    fontItalic = await pdfDoc.embedFont(StandardFonts.HelveticaOblique);
    fontCode = await pdfDoc.embedFont(StandardFonts.Courier);
  }

  // Page Management
  const addPage = () => pdfDoc.addPage([PAGE_WIDTH, PAGE_HEIGHT]);
  let page = addPage();
  let y = PAGE_HEIGHT - MARGIN;

  const drawTextWithFallback = (text: string, x: number, yPos: number, size: number, mainFont: PDFFont, color: ReturnType<typeof rgb>) => {
    if (!text) return;
    let currentX = x;
    for (const char of Array.from(text)) {
      if (char === '\t') {
        try {
          currentX += mainFont.widthOfTextAtSize('  ', size);
        } catch {
          currentX += size;
        }
        continue;
      }
      if (char === '\n') continue;

      if (!isSupportedByFont(char, mainFont)) {
        continue;
      }

      try {
        page.drawText(char, {
          x: currentX,
          y: yPos,
          size,
          font: mainFont,
          color,
        });
        currentX += mainFont.widthOfTextAtSize(char, size);
      } catch {
        // Safe continuation on character drawing failure
      }
    }
  };

  const sanitizeForFont = (text: string, testFont: PDFFont): string => {
    if (!text) return '';
    return Array.from(text)
      .map((ch) => {
        if (ch === '\t') return '  ';
        if (ch === '\n') return ' ';
        return isSupportedByFont(ch, testFont) ? ch : '';
      })
      .join('');
  };

  const addLinkAnnotation = (href: string, x: number, yPos: number, width: number, height: number) => {
    if (!href || !isSafeHttpUrl(href)) return;
    try {
      const linkRef = pdfDoc.context.register(
        pdfDoc.context.obj({
          Type: 'Annot',
          Subtype: 'Link',
          Rect: [x, yPos, x + width, yPos + height],
          Border: [0, 0, 0],
          A: { Type: 'Action', S: 'URI', URI: PDFString.of(href) },
        }),
      );
      const existingAnnots: any = page.node.get(PDFName.of('Annots'));
      if (existingAnnots) {
        existingAnnots.push(linkRef);
      } else {
        page.node.set(PDFName.of('Annots'), pdfDoc.context.obj([linkRef]));
      }
    } catch {
      // Graceful fallback
    }
  };

  // Math Rendering Helpers
  const svgToPngImage = async (svg: string, scaleFactor: number) => {
    const tempPngBuf = await sharp(Buffer.from(svg)).png().toBuffer();
    const tempPngImg = await pdfDoc.embedPng(tempPngBuf);
    const pngBuf = await sharp(Buffer.from(svg))
      .png({ quality: 100 })
      .resize({
        width: Math.round(tempPngImg.width * scaleFactor),
        height: Math.round(tempPngImg.height * scaleFactor),
        fit: 'contain',
      })
      .toBuffer();
    const pngImg = await pdfDoc.embedPng(pngBuf);
    return { pngImg, tempWidth: tempPngImg.width, tempHeight: tempPngImg.height };
  };

  const drawMathBlock = async (latex: string, baseSize: number) => {
    const mj = getMathJax();
    if (!mj) {
      drawTextWithFallback(simplifyLatex(latex), MARGIN, y, baseSize, fontItalic, rgb(0.2, 0.2, 0.2));
      y -= baseSize + LINE_GAP;
      return;
    }
    try {
      const node = mj.mjDocument.convert(latex, { display: true });
      const svg = mj.mjAdaptor.outerHTML(node);
      const baseSvg = extractMathSvg(svg);
      const cleanSvg = cleanMathSvg(baseSvg);

      const heightExMatch = baseSvg.match(/height\s*=\s*"([\d.]+)ex"/) || baseSvg.match(/height:\s*([\d.]+)ex/);
      const heightEx = heightExMatch ? parseFloat(heightExMatch[1]) : NaN;
      const naturalDisplayH = Number.isFinite(heightEx) ? heightEx * baseSize : baseSize * 2;

      const { pngImg, tempWidth, tempHeight } = await svgToPngImage(cleanSvg, MATH_SVG_SCALE_FACTOR);

      const targetH = Math.max(
        baseSize * MATH_DISPLAY_MIN_HEIGHT_MULTIPLIER,
        Math.min(naturalDisplayH, PAGE_HEIGHT * MATH_DISPLAY_MAX_HEIGHT_RATIO),
      );
      const targetW = tempWidth * (targetH / tempHeight);
      const finalW = Math.min(targetW, CONTENT_WIDTH * MATH_DISPLAY_MAX_WIDTH_RATIO);
      const finalH = tempHeight * (finalW / tempWidth);

      const extraSpacing = baseSize * MATH_DISPLAY_SPACING_MULTIPLIER;
      const blockSpace = finalH + extraSpacing * 2;

      if (y - blockSpace <= MARGIN) {
        page = addPage();
        y = PAGE_HEIGHT - MARGIN;
      }

      y -= extraSpacing;
      const x = MARGIN + (CONTENT_WIDTH - finalW) / 2;
      page.drawImage(pngImg, { x, y: y - finalH, width: finalW, height: finalH });
      y -= finalH + extraSpacing;
    } catch {
      drawTextWithFallback(simplifyLatex(latex), MARGIN, y, baseSize, fontItalic, rgb(0.2, 0.2, 0.2));
      y -= baseSize + LINE_GAP;
    }
  };

  // 2. Publication Header
  const drawPublicationHeader = () => {
    const titleSize = 15;
    let logoOffset = 0;

    if (preEmbeddedLogo) {
      const logoWidth = 24;
      const logoHeight = 24;
      const logoY = y - 6;
      page.drawImage(preEmbeddedLogo, {
        x: MARGIN,
        y: logoY,
        width: logoWidth,
        height: logoHeight,
      });
      logoOffset = logoWidth + 10;
    }

    const headerText = title || 'Paradox Document';
    const availableTitleWidth = CONTENT_WIDTH - logoOffset;
    const words = headerText.split(/\s+/);
    const titleLines: string[] = [];
    let curLine = '';

    for (const w of words) {
      const candidate = curLine ? `${curLine} ${w}` : w;
      if (measureTextWidth(fontBold, candidate, titleSize) > availableTitleWidth && curLine) {
        titleLines.push(curLine);
        curLine = w;
      } else {
        curLine = candidate;
      }
    }
    if (curLine) titleLines.push(curLine);

    for (let i = 0; i < titleLines.length; i++) {
      drawTextWithFallback(titleLines[i], MARGIN + logoOffset, y, titleSize, fontBold, rgb(0.06, 0.06, 0.08));
      y -= titleSize + 4;
    }
    y -= 4;

    // Subtitle metadata
    const info: string[] = [brandLabel];
    if (meta?.modelLabel) info.push(`Model: ${meta.modelLabel}`);
    info.push(`Generated: ${formattedDate}`);

    const metaLine = info.join(' • ');
    drawTextWithFallback(metaLine, MARGIN, y, 9, font, rgb(0.45, 0.45, 0.5));
    y -= 12;

    // Divider Line
    page.drawLine({
      start: { x: MARGIN, y },
      end: { x: PAGE_WIDTH - MARGIN, y },
      thickness: 0.75,
      color: rgb(0.85, 0.85, 0.88),
    });
    y -= 16;
  };

  drawPublicationHeader();

  // 3. Citations & References Setup
  const citationIndex = new Map<string, number>();
  const citationText = new Map<string, string>();

  // Pre-populate citationIndex with explicit sources if provided
  if (Array.isArray(sources) && sources.length > 0) {
    sources.forEach((s: ExportSource) => {
      if (s.url && !citationIndex.has(s.url)) {
        const nextNum = citationIndex.size + 1;
        citationIndex.set(s.url, nextNum);
        const display = s.title?.trim() || s.domain || s.url;
        citationText.set(s.url, display);
      }
    });
  }

  // 4. Inline Wrapping Engine
  const widthOfSeg = (seg: Seg): number => {
    if (typeof seg._drawW === 'number') return seg._drawW;
    return measureTextWidth(seg.font, seg.text, seg.size);
  };

  const drawInlineWrapped = async (segments: Seg[], baseSize: number, indent = 0) => {
    let available = CONTENT_WIDTH - indent;
    let line: Seg[] = [];

    const flushLine = () => {
      let x = MARGIN + indent;
      if (line.length && line[0].center) {
        const totalW = line.reduce((sum, s) => sum + widthOfSeg(s), 0);
        x = MARGIN + Math.max(0, (CONTENT_WIDTH - totalW) / 2);
      }

      for (const seg of line) {
        if (seg.latex && !seg.center && seg._img) {
          const img = seg._img;
          const w = seg._drawW ?? 0;
          const h = seg._drawH ?? 0;
          const imgY = y - h * MATH_INLINE_BASELINE_MULTIPLIER;
          page.drawImage(img, { x, y: imgY, width: w, height: h });
          x += w;
          continue;
        }

        if (!seg.text) continue;
        const segWidth = widthOfSeg(seg);
        let advanceWidth = segWidth;

        if (seg.superscript) {
          const supSize = Math.max(6, Math.round(seg.size * 0.8));
          const yOffset = supSize * 0.35;
          drawTextWithFallback(seg.text, x, y + yOffset, supSize, seg.font ?? fontBold, seg.color ?? rgb(0.2, 0.4, 0.8));
          advanceWidth = measureTextWidth(seg.font ?? fontBold, seg.text, supSize) + 1;
        } else if (seg.subscript) {
          const subSize = Math.max(6, Math.round(seg.size * 0.8));
          const yOffset = -subSize * 0.15;
          drawTextWithFallback(seg.text, x, y + yOffset, subSize, seg.font ?? fontItalic, seg.color ?? rgb(0.1, 0.1, 0.1));
          advanceWidth = measureTextWidth(seg.font ?? fontItalic, seg.text, subSize) + 0.5;
        } else {
          drawTextWithFallback(seg.text, x, y, seg.size, seg.font, seg.color ?? rgb(0.08, 0.08, 0.1));
        }

        if (seg.href) {
          addLinkAnnotation(String(seg.href), x, y, advanceWidth, seg.size);
        }

        x += advanceWidth;
      }

      y -= baseSize + LINE_GAP;
      if (y <= MARGIN) {
        page = addPage();
        y = PAGE_HEIGHT - MARGIN;
      }
      line = [];
      available = CONTENT_WIDTH - indent;
    };

    for (const seg of segments) {
      if (seg.latex && seg.center) {
        if (line.length) flushLine();
        await drawMathBlock(seg.latex, baseSize);
        available = CONTENT_WIDTH - indent;
        continue;
      }

      if (seg.break) {
        if (line.length) flushLine();
        continue;
      }

      if (seg.latex && !seg.center && seg._drawW) {
        const w = seg._drawW;
        if (w <= available) {
          line.push(seg);
          available -= w;
        } else {
          if (line.length) flushLine();
          available = CONTENT_WIDTH - indent;
          line.push(seg);
          available -= w;
        }
        continue;
      }

      const tokens = seg.text.match(/[^\s]+|\s+/g) || [];
      for (let tIdx = 0; tIdx < tokens.length; tIdx++) {
        const token = tokens[tIdx];
        const isSpace = /^\s+$/.test(token);
        const tokWidth = measureTextWidth(seg.font, token, seg.size);

        if (tokWidth <= available) {
          if (!isSpace || line.length) {
            line.push({ ...seg, text: token });
            available -= tokWidth;
          }
          continue;
        }

        if (line.length) {
          flushLine();
          available = CONTENT_WIDTH - indent;
        }

        if (tokWidth <= available) {
          line.push({ ...seg, text: token });
          available -= tokWidth;
          continue;
        }

        // Extremely long token: break character by character
        let start = 0;
        while (start < token.length) {
          let end = start;
          let part = '';
          while (end < token.length) {
            const cand = token.slice(start, end + 1);
            const cw = measureTextWidth(seg.font, cand, seg.size);
            if (cw > available) break;
            part = cand;
            end++;
          }

          if (!part) {
            flushLine();
            available = CONTENT_WIDTH - indent;
            continue;
          }

          line.push({ ...seg, text: part });
          available -= measureTextWidth(seg.font, part, seg.size);
          start += part.length;

          if (start < token.length) {
            flushLine();
            available = CONTENT_WIDTH - indent;
          }
        }
      }
    }
    if (line.length) flushLine();
  };

  const drawInlineWrappedHanging = (segments: Seg[], baseSize: number, firstIndent = 0, hangingIndent = 20) => {
    let indent = firstIndent;
    let available = CONTENT_WIDTH - indent;
    let line: Seg[] = [];

    const flushLine = () => {
      let x = MARGIN + indent;
      if (line.length === 1 && line[0].center) {
        const w = widthOfSeg(line[0]);
        x = MARGIN + Math.max(0, (CONTENT_WIDTH - w) / 2);
      }

      for (const seg of line) {
        if (!seg.text) continue;
        const segWidth = widthOfSeg(seg);
        let advanceWidth = segWidth;

        if (seg.superscript) {
          const yOffset = seg.size * 0.25;
          drawTextWithFallback(seg.text, x, y + yOffset, seg.size, fontBold, rgb(0.2, 0.4, 0.8));
          advanceWidth = segWidth + 1;
        } else {
          drawTextWithFallback(seg.text, x, y, seg.size, seg.font, seg.color ?? rgb(0.08, 0.08, 0.1));
        }

        if (seg.href) {
          addLinkAnnotation(String(seg.href), x, y, advanceWidth, seg.size);
        }

        x += advanceWidth;
      }

      y -= baseSize + LINE_GAP;
      if (y <= MARGIN) {
        page = addPage();
        y = PAGE_HEIGHT - MARGIN;
      }
      line = [];
      indent = hangingIndent;
      available = CONTENT_WIDTH - indent;
    };

    for (const seg of segments ?? []) {
      if (seg.break) {
        if (line.length) flushLine();
        else {
          y -= baseSize + LINE_GAP;
          if (y <= MARGIN) {
            page = addPage();
            y = PAGE_HEIGHT - MARGIN;
          }
        }
        continue;
      }

      let remaining = seg.text;
      while (remaining.length) {
        const w = measureTextWidth(seg.font, remaining, seg.size);
        if (w <= available) {
          line.push({ ...seg, text: remaining });
          available -= w;
          remaining = '';
        } else {
          let cut = 0;
          for (let i = 1; i <= remaining.length; i++) {
            const cand = remaining.slice(0, i);
            const cw = measureTextWidth(seg.font, cand, seg.size);
            if (cw > available) {
              cut = i - 1;
              break;
            }
            cut = i;
          }

          if (cut <= 0) {
            if (line.length) flushLine();
            else {
              y -= baseSize + LINE_GAP;
              if (y <= MARGIN) {
                page = addPage();
                y = PAGE_HEIGHT - MARGIN;
              }
            }
            available = CONTENT_WIDTH - indent;
            continue;
          }

          const fit = remaining.slice(0, cut);
          const rest = remaining.slice(cut).replace(/^\s+/, '');
          line.push({ ...seg, text: fit });
          remaining = rest;
          available -= measureTextWidth(seg.font, fit, seg.size);
          if (available <= 1) flushLine();
        }
      }
    }
    if (line.length) flushLine();
  };

  const splitMathInline = (input: string, baseFont: PDFFont, baseSize: number): Seg[] => {
    const segs: Seg[] = [];
    const s = input || '';
    let i = 0;

    const isMonetaryAmount = (str: string, dollarIdx: number): boolean => {
      if (dollarIdx < 0 || dollarIdx >= str.length) return false;
      const after = str.slice(dollarIdx + 1);
      return /^\d+(?:,\d{3})*(?:\.\d+)?(?:[kKmMbBtT]|\s+(?:thousand|million|billion|trillion|k|K|M|B|T))?/.test(after);
    };

    const pushPlain = (txt: string) => {
      if (!txt) return;
      let buf = '';
      for (const ch of txt) {
        if (/[αβγθτμΔλ]/.test(ch)) {
          if (buf) segs.push({ text: buf, font: baseFont, size: baseSize });
          segs.push({ text: ch, font: fontGreek, size: baseSize });
          buf = '';
        } else {
          buf += ch;
        }
      }
      if (buf) segs.push({ text: buf, font: baseFont, size: baseSize });
    };

    while (i < s.length) {
      // 1. Check Display Math $$ first
      if (s.slice(i, i + 2) === '$$') {
        const end = s.indexOf('$$', i + 2);
        if (end !== -1) {
          const mathContent = s.slice(i + 2, end).trim();
          segs.push({ text: '', font: baseFont, size: baseSize, break: true });
          segs.push({ text: '', font: baseFont, size: baseSize + 2, center: true, latex: mathContent });
          segs.push({ text: '', font: baseFont, size: baseSize, break: true });
          i = end + 2;
          continue;
        }
      }

      // 2. Check Display Math \[
      if (s.slice(i, i + 2) === '\\[') {
        const end = s.indexOf('\\]', i + 2);
        if (end !== -1) {
          const mathContent = s.slice(i + 2, end).trim();
          segs.push({ text: '', font: baseFont, size: baseSize, break: true });
          segs.push({ text: '', font: baseFont, size: baseSize + 2, center: true, latex: mathContent });
          segs.push({ text: '', font: baseFont, size: baseSize, break: true });
          i = end + 2;
          continue;
        }
      }

      const idxDoubleDollar = s.indexOf('$$', i);
      const idxDollar = s.indexOf('$', i);
      const idxInline = s.indexOf('\\(', i);
      const idxDisplay = s.indexOf('\\[', i);
      const cands = [idxDoubleDollar, idxDollar, idxInline, idxDisplay].filter((n) => n !== -1);
      if (!cands.length) {
        pushPlain(s.slice(i));
        break;
      }
      const next = Math.min(...cands);
      if (next > i) pushPlain(s.slice(i, next));

      // Handle next match
      if (s.slice(next, next + 2) === '$$') {
        i = next;
        continue;
      }
      if (s.slice(next, next + 2) === '\\[') {
        i = next;
        continue;
      }

      if (s[next] === '$') {
        if (isMonetaryAmount(s, next)) {
          const after = s.slice(next + 1);
          const match = after.match(/^\d+(?:,\d{3})*(?:\.\d+)?(?:[kKmMbBtT]|\s+(?:thousand|million|billion|trillion|k|K|M|B|T))?/);
          if (match) {
            const monText = '$' + match[0];
            pushPlain(monText);
            i = next + monText.length;
            continue;
          }
        }

        const end = s.indexOf('$', next + 1);
        if (end === -1) {
          pushPlain(s.slice(next));
          break;
        }
        const mathContent = s.slice(next + 1, end).trim();
        segs.push({ text: '', font: baseFont, size: baseSize, latex: mathContent });
        i = end + 1;
        continue;
      }

      if (s.slice(next, next + 2) === '\\(') {
        const end = s.indexOf('\\)', next + 2);
        if (end === -1) {
          pushPlain(s.slice(next));
          break;
        }
        const mathContent = s.slice(next + 2, end).trim();
        segs.push({ text: '', font: baseFont, size: baseSize, latex: mathContent });
        i = end + 2;
        continue;
      }

      pushPlain(s[next]);
      i = next + 1;
    }

    return segs;
  };

  const flattenInline = async (tokens: any[] | undefined, baseFont: PDFFont, baseSize: number): Promise<Seg[]> => {
    if (!tokens || !Array.isArray(tokens)) return [];
    const segs: Seg[] = [];
    const sanitize = (s: string) => (s || '').replace(/\r?\n/g, ' ');

    for (let idx = 0; idx < tokens.length; idx++) {
      const t = tokens[idx];
      const raw = String(t?.raw ?? '');

      switch (t.type) {
        case 'text': {
          const txt = sanitize(String(t.text ?? t.raw ?? ''));
          if (txt) {
            const mathSegs = splitMathInline(txt, baseFont, baseSize);
            if (mathSegs.length) segs.push(...mathSegs);
            else segs.push({ text: txt, font: baseFont, size: baseSize });
          }
          break;
        }
        case 'escape': {
          const txt = String(t.text ?? '').trim();
          const out = txt || raw.replace(/^\\/, '');
          if (out) segs.push({ text: out, font: baseFont, size: baseSize });
          break;
        }
        case 'space': {
          segs.push({ text: ' ', font: baseFont, size: baseSize });
          break;
        }
        case 'strong': {
          const inner = t.tokens ?? [{ type: 'text', text: t.text }];
          segs.push(...(await flattenInline(inner, fontBold, baseSize)));
          break;
        }
        case 'em': {
          const inner = t.tokens ?? [{ type: 'text', text: t.text }];
          segs.push(...(await flattenInline(inner, fontItalic, baseSize)));
          break;
        }
        case 'codespan': {
          const txt = sanitize(String(t.text ?? ''));
          if (txt) segs.push({ text: txt, font: fontCode, size: Math.max(8, baseSize - 1) });
          break;
        }
        case 'link': {
          const display = sanitize(String(t.text ?? t.href ?? t.raw ?? ''));
          const href = String(t.href ?? '');
          if (display || href) {
            let num = citationIndex.get(href);
            if (num == null) {
              num = citationIndex.size + 1;
              citationIndex.set(href, num);
            }
            if (display) citationText.set(href, display);
            segs.push({
              text: `[${num}]`,
              font: baseFont,
              size: baseSize * 0.75,
              href,
              superscript: true,
              color: rgb(0.2, 0.4, 0.8),
            });
          }
          break;
        }
        case 'br': {
          segs.push({ text: '', font: baseFont, size: baseSize, break: true });
          break;
        }
        default: {
          const txt = sanitize(String(t.text ?? t.raw ?? ''));
          if (txt) segs.push({ text: txt, font: baseFont, size: baseSize });
          break;
        }
      }
    }

    // Pre-render inline math images so width and height are known during line-wrapping
    for (const seg of segs) {
      if (seg.latex && !seg.center) {
        const mj = getMathJax();
        if (mj) {
          try {
            const node = mj.mjDocument.convert(seg.latex, { display: false });
            const svg = mj.mjAdaptor.outerHTML(node);
            const baseSvg = extractMathSvg(svg);
            const cleanSvg = cleanMathSvg(baseSvg);
            const { pngImg, tempWidth, tempHeight } = await svgToPngImage(cleanSvg, 4);
            const targetH = Math.max(9, Math.round(baseSize * 1.05));
            const targetW = tempWidth * (targetH / tempHeight);
            seg._img = pngImg;
            seg._drawW = targetW;
            seg._drawH = targetH;
          } catch {
            seg.text = simplifyLatex(seg.latex);
            delete seg.latex;
          }
        } else {
          seg.text = simplifyLatex(seg.latex);
          delete seg.latex;
        }
      }
    }

    return segs;
  };

  // 5. Block Elements Drawing
  const drawListItem = async (item: any, bullet: string, orderedIndex?: number, baseIndent = 0) => {
    const bulletText = orderedIndex != null ? `${orderedIndex}.` : bullet;
    const bulletWidth = measureTextWidth(fontBold, bulletText, FONT_SIZE);

    drawTextWithFallback(bulletText, MARGIN + baseIndent, y, FONT_SIZE, fontBold, rgb(0.3, 0.3, 0.35));
    const indent = baseIndent + bulletWidth + 8;

    let segs: Seg[] = [];
    const tks = item?.tokens;
    if (Array.isArray(tks) && tks.length) {
      for (const bt of tks) {
        if (bt?.type === 'list') {
          if (segs.length) {
            await drawInlineWrapped(segs, FONT_SIZE, indent);
            segs = [];
          }
          let nestedCounter = bt.ordered ? bt.start || 1 : 1;
          for (const nItem of bt.items || []) {
            await drawListItem(nItem, '•', bt.ordered ? nestedCounter : undefined, indent);
            if (bt.ordered) nestedCounter++;
          }
          continue;
        }

        if (bt && Array.isArray(bt.tokens)) {
          segs.push(...(await flattenInline(bt.tokens, font, FONT_SIZE)));
          segs.push({ text: '', font, size: FONT_SIZE, break: true });
        } else {
          segs.push(...(await flattenInline([bt], font, FONT_SIZE)));
        }
      }
      if (segs.length && segs[segs.length - 1].break) segs.pop();
      if (segs.length) {
        await drawInlineWrapped(segs, FONT_SIZE, indent);
      }
    } else {
      const mathSegs = splitMathInline(item?.text || '', font, FONT_SIZE);
      await drawInlineWrapped(mathSegs, FONT_SIZE, indent);
    }
  };

  const drawTable = async (tableToken: any) => {
    const headerRow = tableToken.header || [];
    const rows = tableToken.rows || [];
    const nCols = headerRow.length;
    if (!nCols) return;

    const colWidth = CONTENT_WIDTH / nCols;
    const padX = 6;
    const padY = 5;
    const cellFontSize = 8.5;
    const headerFontSize = 9;

    const wrapSegments = (segs: Seg[], maxWidth: number, size: number) => {
      const lines: Seg[][] = [];
      const lineHeights: number[] = [];
      let currentLine: Seg[] = [];
      let curW = 0;

      const flush = () => {
        if (!currentLine.length) return;
        lines.push(currentLine);
        lineHeights.push(Math.max(...currentLine.map((s) => s.size || size)));
        currentLine = [];
        curW = 0;
      };

      for (const seg of segs) {
        const textWords = (seg.text || '').split(/\s+/);
        for (const word of textWords) {
          if (!word) continue;
          const wordW = measureTextWidth(seg.font, word + ' ', seg.size);
          if (curW + wordW <= maxWidth) {
            currentLine.push({ ...seg, text: word + ' ' });
            curW += wordW;
          } else {
            flush();
            currentLine.push({ ...seg, text: word + ' ' });
            curW = wordW;
          }
        }
      }
      flush();
      return { lines, lineHeights };
    };

    const measureRow = (cells: Seg[][], usedFont: PDFFont, usedSize: number) => {
      const wraps: Seg[][][] = [];
      const lineHeights: number[][] = [];
      const cellHeights: number[] = [];
      let rowHeight = 0;

      for (let c = 0; c < nCols; c++) {
        const segs = cells[c] || [];
        const wrapped = wrapSegments(segs, colWidth - 2 * padX, usedSize);
        wraps.push(wrapped.lines);
        lineHeights.push(wrapped.lineHeights);
        const contentH = wrapped.lineHeights.reduce((sum, h) => sum + h, 0) + Math.max(0, wrapped.lineHeights.length - 1) * 3;
        cellHeights.push(contentH);
        rowHeight = Math.max(rowHeight, 2 * padY + contentH);
      }
      return { wraps, lineHeights, cellHeights, rowHeight };
    };

    const renderMeasuredRow = (
      measured: { wraps: Seg[][][]; lineHeights: number[][]; cellHeights: number[]; rowHeight: number },
      usedFont: PDFFont,
      usedSize: number,
      isHeader = false,
    ) => {
      const { wraps, rowHeight } = measured;

      if (y - rowHeight <= MARGIN) {
        page = addPage();
        y = PAGE_HEIGHT - MARGIN;
      }

      const rowBottom = y - rowHeight;

      // Draw cell backgrounds and borders
      for (let c = 0; c < nCols; c++) {
        const cellX = MARGIN + c * colWidth;
        const fillColor = isHeader ? rgb(0.94, 0.94, 0.97) : undefined;
        page.drawRectangle({
          x: cellX,
          y: rowBottom,
          width: colWidth,
          height: rowHeight,
          color: fillColor,
          borderColor: rgb(0.85, 0.85, 0.88),
          borderWidth: 0.5,
        });
      }

      if (isHeader) {
        page.drawLine({
          start: { x: MARGIN, y: rowBottom },
          end: { x: MARGIN + nCols * colWidth, y: rowBottom },
          thickness: 1,
          color: rgb(0.7, 0.7, 0.75),
        });
      }

      // Draw text within cells
      for (let c = 0; c < nCols; c++) {
        const cellX = MARGIN + c * colWidth + padX;
        let lineY = y - padY - usedSize;
        const cellLines = wraps[c] || [];

        for (const lineSegs of cellLines) {
          let segX = cellX;
          for (const s of lineSegs) {
            drawTextWithFallback(s.text, segX, lineY, s.size, s.font, s.color ?? (isHeader ? rgb(0.08, 0.08, 0.1) : rgb(0.15, 0.15, 0.18)));
            segX += measureTextWidth(s.font, s.text, s.size);
          }
          lineY -= usedSize + 3;
        }
      }

      y = rowBottom;
    };

    // Render Table Header
    if (headerRow.length) {
      const hSegs: Seg[][] = [];
      for (const cell of headerRow) {
        hSegs.push(await flattenInline(cell.tokens ?? [{ type: 'text', text: cell.text }], fontBold, headerFontSize));
      }
      const mh = measureRow(hSegs, fontBold, headerFontSize);
      renderMeasuredRow(mh, fontBold, headerFontSize, true);
    }

    // Render Table Data Rows
    for (let rIdx = 0; rIdx < rows.length; rIdx++) {
      const row = rows[rIdx];
      const rSegs: Seg[][] = [];
      for (const cell of row) {
        rSegs.push(await flattenInline(cell.tokens ?? [{ type: 'text', text: cell.text }], font, cellFontSize));
      }
      const mr = measureRow(rSegs, font, cellFontSize);
      renderMeasuredRow(mr, font, cellFontSize, false);
    }
  };

  // 6. Main Markdown Lexer Walk
  const tokens: any[] = Lexer.lex(content);

  for (let idx = 0; idx < tokens.length; idx++) {
    const tk = tokens[idx];
    const nextTk = tokens[idx + 1];

    switch (tk.type) {
      case 'heading': {
        const sizeByLevel = [0, 18, 15, 13.5, 12, 11, 10.5];
        const depth = tk.depth ?? tk.level ?? 1;
        const headingSize = sizeByLevel[Math.max(1, Math.min(6, depth))];

        const minSpaceNeeded = nextTk?.type === 'table' ? KEEP_WITH_NEXT_MIN_SPACE_TABLE : KEEP_WITH_NEXT_MIN_SPACE_GENERIC;
        if (y - (SPACE_BEFORE_HEADING + headingSize + minSpaceNeeded) <= MARGIN) {
          page = addPage();
          y = PAGE_HEIGHT - MARGIN;
        }

        y -= SPACE_BEFORE_HEADING;
        if (y <= MARGIN) {
          page = addPage();
          y = PAGE_HEIGHT - MARGIN;
        }

        if (tk.tokens) {
          const segs = await flattenInline(tk.tokens, fontBold, headingSize);
          await drawInlineWrapped(segs, headingSize);
        } else {
          drawTextWithFallback(tk.text || '', MARGIN, y, headingSize, fontBold, rgb(0.08, 0.08, 0.1));
          y -= headingSize + SPACE_AFTER_HEADING;
        }
        break;
      }

      case 'paragraph': {
        if (tk.tokens) {
          const segs = await flattenInline(tk.tokens, font, FONT_SIZE);
          await drawInlineWrapped(segs, FONT_SIZE);
        } else {
          const mathSegs = splitMathInline(tk.text || '', font, FONT_SIZE);
          await drawInlineWrapped(mathSegs, FONT_SIZE);
        }
        y -= SPACE_AFTER_PARAGRAPH;
        break;
      }

      case 'blockquote': {
        const quoteText = (tk.text || '').replace(/^>\s*/gm, '').trim();
        const quoteSize = FONT_SIZE - 0.5;
        const indent = 16;
        const startY = y;

        const mathSegs = splitMathInline(quoteText, fontItalic, quoteSize);
        await drawInlineWrapped(mathSegs, quoteSize, indent);

        // Draw left vertical accent line
        page.drawLine({
          start: { x: MARGIN + 4, y: startY + 2 },
          end: { x: MARGIN + 4, y: y + 4 },
          thickness: 2,
          color: rgb(0.2, 0.2, 0.25),
        });

        y -= SPACE_AFTER_BLOCKQUOTE;
        break;
      }

      case 'code': {
        const padX = 10;
        const padY = 8;
        const codeSize = Math.max(8.5, FONT_SIZE - 1.5);
        const lineStep = codeSize + 3.5;
        const raw = String(tk.text || '');
        const rawLines = raw.split('\n');

        const wrappedLines: string[] = [];
        for (const ln of rawLines) {
          if (!ln.length) {
            wrappedLines.push('');
            continue;
          }
          let start = 0;
          while (start < ln.length) {
            let end = ln.length;
            while (end > start && measureTextWidth(fontCode, ln.slice(start, end), codeSize) > CONTENT_WIDTH - 2 * padX) {
              end--;
            }
            if (end === start) end = Math.min(start + 1, ln.length);
            wrappedLines.push(ln.slice(start, end));
            start = end;
          }
        }

        const blockHeight = wrappedLines.length * lineStep + 2 * padY;
        if (y - blockHeight <= MARGIN) {
          page = addPage();
          y = PAGE_HEIGHT - MARGIN;
        }

        const rectY = y - blockHeight + padY;
        page.drawRectangle({
          x: MARGIN,
          y: rectY,
          width: CONTENT_WIDTH,
          height: blockHeight - padY,
          color: rgb(0.965, 0.97, 0.985),
          borderColor: rgb(0.88, 0.9, 0.94),
          borderWidth: 0.5,
        });

        let drawY = y - padY - codeSize;
        for (const lineText of wrappedLines) {
          const safeText = sanitizeForFont(lineText, fontCode);
          drawTextWithFallback(safeText, MARGIN + padX, drawY, codeSize, fontCode, rgb(0.18, 0.18, 0.22));
          drawY -= lineStep;
        }

        y = rectY - SPACE_AFTER_CODE;
        break;
      }

      case 'list': {
        let counter = tk.ordered ? tk.start || 1 : 1;
        for (const item of tk.items || []) {
          await drawListItem(item, '•', tk.ordered ? counter : undefined);
          if (tk.ordered) counter++;
        }
        y -= SPACE_AFTER_LIST;
        break;
      }

      case 'table': {
        y -= SPACE_BEFORE_TABLE;
        if (y <= MARGIN) {
          page = addPage();
          y = PAGE_HEIGHT - MARGIN;
        }
        await drawTable(tk);
        y -= SPACE_AFTER_TABLE;
        break;
      }

      case 'hr': {
        if (y - 14 <= MARGIN) {
          page = addPage();
          y = PAGE_HEIGHT - MARGIN;
        }
        y -= 8;
        page.drawLine({
          start: { x: MARGIN, y },
          end: { x: PAGE_WIDTH - MARGIN, y },
          thickness: 0.5,
          color: rgb(0.85, 0.85, 0.88),
        });
        y -= 12;
        break;
      }

      default: {
        if (tk.type === 'text' && tk.text) {
          const segs = splitMathInline(tk.text, font, FONT_SIZE);
          await drawInlineWrapped(segs, FONT_SIZE);
        }
        break;
      }
    }
  }

  // 7. References & Verified Sources Section
  const citations = Array.from(citationText.entries());
  if (citations.length > 0) {
    y -= 16;
    if (y <= MARGIN + 80) {
      page = addPage();
      y = PAGE_HEIGHT - MARGIN;
    }

    const refTitle = 'References & Verified Sources';
    drawTextWithFallback(refTitle, MARGIN, y, 13, fontBold, rgb(0.08, 0.08, 0.1));
    y -= 16;

    const sortedRefs = citations
      .map(([href, label]) => ({ href, label, num: citationIndex.get(href) || Infinity }))
      .sort((a, b) => a.num - b.num);

    for (const { href, label, num } of sortedRefs) {
      const refSize = FONT_SIZE - 1.5;
      const safeHref = isSafeHttpUrl(String(href)) ? String(href) : undefined;
      let hostname = '';
      try {
        hostname = new URL(String(href)).hostname;
      } catch {
        hostname = String(href).replace(/^https?:\/\/(www\.)?/, '').split('/')[0];
      }

      const numLabel = num !== Infinity ? `[${num}] ` : '[-] ';
      const linkSegs: Seg[] = [
        { text: numLabel, font: fontBold, size: refSize, color: rgb(0.35, 0.35, 0.4) },
        { text: String(label), font, size: refSize, href: safeHref, color: rgb(0.12, 0.4, 0.85) },
        { text: hostname ? ` (${hostname})` : '', font, size: refSize - 0.5, color: rgb(0.45, 0.45, 0.5) },
        { text: '', font, size: refSize, break: true },
      ];
      drawInlineWrappedHanging(linkSegs, refSize, 0, 18);
    }
  }

  // 8. Running Page Footers across all pages
  const totalPages = pdfDoc.getPageCount();
  const pages = pdfDoc.getPages();
  for (let i = 0; i < totalPages; i++) {
    const p = pages[i];
    const footerText = `Page ${i + 1} of ${totalPages}`;
    const footerWidth = measureTextWidth(font, footerText, 8);

    p.drawText(footerText, {
      x: PAGE_WIDTH - MARGIN - footerWidth,
      y: MARGIN - 20,
      size: 8,
      font,
      color: rgb(0.5, 0.5, 0.55),
    });

    p.drawText('Paradox AI', {
      x: MARGIN,
      y: MARGIN - 20,
      size: 8,
      font: fontBold,
      color: rgb(0.55, 0.55, 0.6),
    });
  }

  return await pdfDoc.save();
}

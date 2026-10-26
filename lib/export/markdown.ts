import { Marked, Renderer } from 'marked';
import { sanitizeHtmlForPrint } from './utils.ts';

/**
 * Raw HTML inside model-authored markdown is the injection vector for the
 * export surfaces: marked passes it through verbatim, which turns a crafted
 * report into markup the print frame then has to survive. Dropping HTML tokens
 * at render time removes the vector at its source, and the regex sweep stays on
 * as a backstop for the URL attributes marked does emit.
 */
const renderer = new Renderer();
renderer.html = () => '';

const marked = new Marked({ gfm: true, breaks: true, renderer });

export function renderPrintableMarkdown(markdown: string | null | undefined): string {
  if (!markdown || typeof markdown !== 'string') return '';
  const rendered = marked.parse(markdown) as string;
  return sanitizeHtmlForPrint(rendered);
}

/**
 * Money is not math.
 *
 * remark-math treats any `$…$` pair as inline math, so a reply that mentions
 * prices — "$38 in May 2012 and fell … $38" — turns the text between two
 * dollars into a formula. KaTeX then renders it as math: spaces dropped, letters
 * italicised, and one unbreakable inline box, which is the long line that runs
 * past the edge of the transcript.
 *
 * This module decides which dollar signs are delimiters before remark sees the
 * text. Genuine math is left alone; money is escaped to a literal `$`, which
 * renders as a dollar sign and never reaches the math pipeline.
 */

const CODE_SEGMENT = /(```[\s\S]*?```|~~~[\s\S]*?~~~|`[^`\n]*`)/;

/**
 * Inline math carries LaTeX structure: a command, a superscript, a subscript,
 * or a group. A price, a date range, or a sentence between two dollar signs
 * carries none of it.
 */
function looksLikeInlineMath(inner: string): boolean {
  if (!inner.trim()) return false;
  return /\\[a-zA-Z]+|[\^_{}]/.test(inner);
}

interface PreparedMarkdown {
  markdown: string;
  hasMath: boolean;
}

function scanSegment(segment: string): PreparedMarkdown {
  let markdown = '';
  let hasMath = false;
  let index = 0;

  while (index < segment.length) {
    const character = segment[index];

    // A backslash escape already protects whatever follows it.
    if (character === '\\') {
      markdown += segment.slice(index, index + 2);
      index += 2;
      continue;
    }

    if (character !== '$') {
      markdown += character;
      index += 1;
      continue;
    }

    if (segment[index + 1] === '$') {
      const close = segment.indexOf('$$', index + 2);
      if (close !== -1) {
        markdown += segment.slice(index, close + 2);
        hasMath = true;
        index = close + 2;
        continue;
      }
      // An unmatched `$$` is a literal dollar sign, not an opening delimiter.
      markdown += '\\$';
      index += 1;
      continue;
    }

    // A single dollar can only open inline math that closes on the same line.
    const lineEnd = segment.indexOf('\n', index);
    const limit = lineEnd === -1 ? segment.length : lineEnd;
    let close = -1;
    for (let cursor = index + 1; cursor < limit; cursor += 1) {
      if (segment[cursor] === '\\') {
        cursor += 1;
        continue;
      }
      if (segment[cursor] === '$') {
        close = cursor;
        break;
      }
    }

    if (close !== -1 && looksLikeInlineMath(segment.slice(index + 1, close))) {
      markdown += segment.slice(index, close + 1);
      hasMath = true;
      index = close + 1;
      continue;
    }

    markdown += '\\$';
    index += 1;
  }

  return { markdown, hasMath };
}

export function normalizeMathDelimiters(input: string): PreparedMarkdown {
  if (!input.includes('$') && !input.includes('\\(') && !input.includes('\\[')) {
    return { markdown: input, hasMath: false };
  }

  let markdown = '';
  let hasMath = false;
  for (const part of input.split(CODE_SEGMENT)) {
    // Code keeps whatever it contains; split() keeps the delimiters in the array.
    if (!part) continue;
    if (part.startsWith('```') || part.startsWith('~~~') || part.startsWith('`')) {
      markdown += part;
      continue;
    }
    const scanned = scanSegment(part);
    markdown += scanned.markdown;
    hasMath = hasMath || scanned.hasMath;
  }

  // remark-math does not read \(…\) or \[…\], but a reply using them still needs
  // the math pipeline for the delimiters it does understand, and the presence of
  // these marks the reply as mathematical.
  if (input.includes('\\(') || input.includes('\\[')) hasMath = true;

  return { markdown, hasMath };
}

/** Whether a reply needs the math renderer at all. */
export function hasMathContent(text: string): boolean {
  return normalizeMathDelimiters(text).hasMath;
}

import remarkGfm from 'remark-gfm';
import remarkMath from 'remark-math';
import rehypeKatex from 'rehype-katex';

/**
 * Plugin set for a reply that contains math.
 *
 * GFM has to be in here: a reply mentioning a price — `$1.5 billion` inside a
 * table cell, for instance — counted as math, and the math set replaced the
 * basic one instead of extending it, so every table, task list, and strikethrough
 * in those replies quietly stopped rendering. Kept free of stylesheet imports so
 * the composition can be tested.
 */
export const katexRemarkPlugins = [remarkGfm, remarkMath];
export const katexRehypePlugins = [rehypeKatex];

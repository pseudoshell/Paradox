import remarkMath from 'remark-math';
import rehypeKatex from 'rehype-katex';
import 'katex/dist/katex.min.css';

/**
 * Everything a reply needs to turn `$$…$$` into typeset math: the remark and
 * rehype plugins plus KaTeX's stylesheet. Imported on demand so a reply without
 * math never downloads it.
 */
export interface KatexPlugins {
  remarkPlugins: any[];
  rehypePlugins: any[];
}

export const katexPlugins: KatexPlugins = {
  remarkPlugins: [remarkMath],
  rehypePlugins: [rehypeKatex],
};

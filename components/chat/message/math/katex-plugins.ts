import 'katex/dist/katex.min.css';
import { katexRehypePlugins, katexRemarkPlugins } from './katex-plugin-list';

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
  remarkPlugins: katexRemarkPlugins,
  rehypePlugins: katexRehypePlugins,
};

import { normalizeSourceCollection } from '../research/source-normalization.ts';

export interface SearchResult {
  title: string;
  url: string;
  content: string;
}

/**
 * One row per page. Collapsing by domain would drop the second filing, article
 * or ruling a primary source often needs to cite, so only exact URLs repeat.
 */
export function deduplicateResults(results: SearchResult[]): SearchResult[] {
  const seenUrls = new Set<string>();

  return normalizeSourceCollection(results).filter((item) => {
    if (seenUrls.has(item.url)) return false;
    seenUrls.add(item.url);
    return true;
  });
}

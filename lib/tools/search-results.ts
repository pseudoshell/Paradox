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
export function deduplicateResults(results: readonly SearchResult[]): SearchResult[] {
  const seenUrls = new Set<string>();

  return normalizeSourceCollection(results).filter((item) => {
    if (seenUrls.has(item.url)) return false;
    seenUrls.add(item.url);
    return true;
  });
}

/** One search request is billed for up to ten results, so ten is the default. */
export const DEFAULT_RESULTS_PER_QUERY = 10;

/** A fan-out covers alternate angles without billing an unbounded number of searches. */
export const MAX_SEARCH_QUERIES = 3;

/** The merged set a turn can cite without flooding its context. */
export const MAX_SEARCH_RESULTS = 15;

/**
 * The queries one search call runs: the primary first, then distinct alternates.
 * Order matters — merged results keep the primary query's own ranking on top.
 */
export function normalizeSearchQueries(
  query: string,
  additional: readonly string[] = [],
): string[] {
  const seen = new Set<string>();
  const queries: string[] = [];

  for (const candidate of [query, ...additional]) {
    const trimmed = typeof candidate === 'string' ? candidate.trim() : '';
    if (!trimmed || seen.has(trimmed.toLowerCase())) continue;
    seen.add(trimmed.toLowerCase());
    queries.push(trimmed);
    if (queries.length === MAX_SEARCH_QUERIES) break;
  }

  return queries;
}

/**
 * Merges every query's results into one citation set by rank: each round takes
 * the next unclaimed result per query, in query order. Concatenating instead
 * would let the primary query's tail crowd the other angles out of the budget.
 */
export function mergeSearchResults(
  groups: readonly (readonly SearchResult[])[],
  limit = MAX_SEARCH_RESULTS,
): SearchResult[] {
  const perQuery = groups.map((group) => deduplicateResults(group));
  const rounds = perQuery.reduce((longest, group) => Math.max(longest, group.length), 0);
  const seenUrls = new Set<string>();
  const merged: SearchResult[] = [];

  for (let round = 0; round < rounds; round++) {
    for (const group of perQuery) {
      const item = group[round];
      if (!item || seenUrls.has(item.url)) continue;
      seenUrls.add(item.url);
      merged.push(item);
      if (merged.length === limit) return merged;
    }
  }

  return merged;
}

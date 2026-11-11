import { tool } from 'ai';
import { z } from 'zod';
import { executeScrapePage, executeMapPage } from '../research/client';
import { isPublicWebUrl } from '../research/source-normalization';
import {
  DEFAULT_RESULTS_PER_QUERY,
  MAX_SEARCH_QUERIES,
  mergeSearchResults,
  normalizeSearchQueries,
  type SearchResult,
} from './search-results';

type ToolExecution = { abortSignal?: AbortSignal };

function abortError(): Error {
  const error = new Error('The turn was stopped before this request finished.');
  error.name = 'AbortError';
  return error;
}

export type { SearchResult };

interface SearchKeys {
  tavilyKey?: string | null;
  exaKey?: string | null;
  firecrawlKey?: string | null;
}

// Helper to extract root domain name for citation displays
const extractDomain = (url: string): string => {
  try {
    return new URL(url).hostname.replace('www.', '');
  } catch {
    return url;
  }
};

// Clean titles from common clutter
const cleanTitle = (title: string): string => {
  return title
    .replace(/\[.*?\]/g, '')
    .replace(/\(.*?\)/g, '')
    .replace(/\s+/g, ' ')
    .trim();
};

// Request budget for one provider call: its own timeout, or the turn's abort
// signal if the reader stopped the turn first.
const createTimeoutSignal = (ms: number, signal?: AbortSignal): AbortSignal => {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), ms);
  const stop = () => {
    clearTimeout(timer);
    controller.abort();
  };
  if (signal) {
    if (signal.aborted) stop();
    else signal.addEventListener('abort', stop, { once: true });
  }
  controller.signal.addEventListener('abort', () => {
    clearTimeout(timer);
    signal?.removeEventListener('abort', stop);
  }, { once: true });
  return controller.signal;
};

// 1. Exa Search Implementation — the primary web search.
async function searchExa(query: string, apiKey: string, maxResults = DEFAULT_RESULTS_PER_QUERY, signal?: AbortSignal): Promise<SearchResult[]> {
  const response = await fetch('https://api.exa.ai/search', {
    method: 'POST',
    headers: {
      'x-api-key': apiKey,
      'Content-Type': 'application/json',
      'accept': 'application/json'
    },
    body: JSON.stringify({
      query,
      type: 'auto',
      numResults: maxResults,
      contents: {
        // Excerpts chosen against this query, so a result carries the passage
        // that answers it rather than a generic opening paragraph.
        highlights: { query, maxCharacters: 1200 },
        text: { maxCharacters: 1500 },
      },
    }),
    signal: createTimeoutSignal(15000, signal),
  });

  if (!response.ok) {
    const errText = await response.text().catch(() => 'unknown error');
    throw new Error(`Exa API error ${response.status}: ${errText}`);
  }

  const data = await response.json();
  if (!Array.isArray(data?.results)) return [];

  return data.results.flatMap((result: any): SearchResult[] => {
    const url = typeof result?.url === 'string' ? result.url : '';
    if (!url) return [];
    const highlights = Array.isArray(result.highlights) ? result.highlights.join(' ').trim() : '';
    const content = highlights || (typeof result.text === 'string' ? result.text : '');
    return [{
      // A result without a headline still cites fine by its hostname.
      title: cleanTitle(result.title || '') || extractDomain(url),
      url,
      content: content.substring(0, 1500),
    }];
  });
}

// 2. Firecrawl Search Implementation — the fallback when Exa returns nothing.
async function searchFirecrawl(query: string, apiKey: string, maxResults = DEFAULT_RESULTS_PER_QUERY, signal?: AbortSignal): Promise<SearchResult[]> {
  const response = await fetch('https://api.firecrawl.dev/v2/search', {
    method: 'POST',
    headers: {
      'Authorization': `Bearer ${apiKey}`,
      'Content-Type': 'application/json'
    },
    body: JSON.stringify({
      query,
      limit: maxResults,
      scrapeOptions: {
        formats: ['markdown'],
      }
    }),
    signal: createTimeoutSignal(20000, signal),
  });

  if (!response.ok) {
    const errText = await response.text().catch(() => 'unknown error');
    throw new Error(`Firecrawl API error ${response.status}: ${errText}`);
  }

  const data = await response.json();

  // Firecrawl v2 returns { success: true, data: { web: [...] } }.
  const results = Array.isArray(data?.data?.web) ? data.data.web : [];

  return results.map((r: any) => ({
    title: cleanTitle(r.metadata?.title || r.title || ''),
    url: r.metadata?.sourceURL || r.url || '',
    content: (r.markdown || r.metadata?.description || r.description || '').substring(0, 1500)
  }));
}

// Helper to check if a query is a direct URL
const isUrl = (str: string): boolean => {
  try {
    const parsed = new URL(str.trim());
    return parsed.protocol === 'http:' || parsed.protocol === 'https:';
  } catch {
    return false;
  }
};

// Orchestrator: Exa first, Firecrawl when Exa fails or returns nothing.
async function executeSearch(query: string, keys: SearchKeys, maxResults = DEFAULT_RESULTS_PER_QUERY, signal?: AbortSignal): Promise<SearchResult[]> {
  if (signal?.aborted) throw abortError();
  if (!query || !query.trim()) {
    console.log('⚠️ Empty search query, returning empty results immediately.');
    return [];
  }

  // Intercept direct URLs and scrape directly
  if (isUrl(query)) {
    if (!isPublicWebUrl(query)) {
      console.warn(`[webSearch] Direct URL is private or internal: ${query}, skipping direct scrape.`);
      return [];
    }
    try {
      console.log(`[webSearch] Query is a direct URL. Scraping content directly: ${query}`);
      const content = await executeScrapePage(query, keys, signal);
      let hostname = 'Page';
      try {
        hostname = new URL(query).hostname.replace('www.', '');
      } catch {}
      return [{
        title: `Directly Scraped Page - ${hostname}`,
        url: query.trim(),
        content: (content || 'Failed to extract content from page.').substring(0, 1500)
      }];
    } catch (err: any) {
      if (signal?.aborted) throw err;
      console.warn(`[webSearch] Direct URL scraping failed for ${query}, falling back to search:`, err.message);
    }
  }

  // Exa first: the primary web search.
  if (keys.exaKey) {
    try {
      console.log('🔍 Executing web search via Exa...');
      const results = await searchExa(query, keys.exaKey, maxResults, signal);
      if (results.length > 0) {
        console.log(`✅ Exa returned ${results.length} results`);
        return results;
      }
    } catch (err) {
      if (signal?.aborted) throw err;
      console.warn('⚠️ Exa search failed, trying fallback...', (err as Error).message);
    }
  }

  // Firecrawl covers Exa being down, rate limited, or empty.
  if (keys.firecrawlKey) {
    try {
      console.log('🔍 Fallback: Executing web search via Firecrawl...');
      const results = await searchFirecrawl(query, keys.firecrawlKey, maxResults, signal);
      if (results && results.length > 0) {
        console.log(`✅ Firecrawl returned ${results.length} results`);
        return results;
      }
    } catch (err) {
      if (signal?.aborted) throw err;
      console.warn('⚠️ Firecrawl search failed:', (err as Error).message);
    }
  }

  console.warn('❌ All search providers failed or returned no results');
  return [];
}

// Exported Vercel AI SDK Tool
export const createWebSearchTool = (keys: SearchKeys) => {
  return tool({
    description: [
      'Search the web for real-time information, current events, or factual answers.',
      'One call returns up to ten sources you can cite.',
      'When a question has several angles, pass alternate queries and they run together as one citation set.',
      'You MUST provide a non-empty search query. Never pass an empty string as the query.',
    ].join(' '),
    inputSchema: z.object({
      query: z.string().min(1).describe('The search query to look up on the web. Must be a non-empty, meaningful search query.'),
      queries: z
        .array(z.string().min(1))
        .max(MAX_SEARCH_QUERIES - 1)
        .optional()
        .describe('Alternate queries for other angles of the same question. They run alongside the main query and their sources are merged into one list.'),
      maxResults: z
        .number()
        .int()
        .min(1)
        .max(DEFAULT_RESULTS_PER_QUERY)
        .optional()
        .default(DEFAULT_RESULTS_PER_QUERY)
        .describe('Sources per query. Ten is what one search is billed for, so ask for fewer only to save context.'),
    }),
    execute: async (
      { query, queries, maxResults }: { query: string; queries?: string[]; maxResults: number },
      { abortSignal }: ToolExecution,
    ) => {
      // Reject empty queries with an explicit error message for the model
      if (!query || !query.trim()) {
        return {
          query: '',
          results: [],
          error: 'Empty search query provided. Please provide a specific, non-empty search query.'
        };
      }

      const searchQueries = normalizeSearchQueries(query, queries ?? []);
      const perQuery = maxResults ?? DEFAULT_RESULTS_PER_QUERY;

      try {
        // Each query keeps its own provider fallback; a single failing angle
        // must not take the others down with it.
        const settled = await Promise.allSettled(
          searchQueries.map(searchTerm => executeSearch(searchTerm, keys, perQuery, abortSignal)),
        );
        if (abortSignal?.aborted) throw abortSignal.reason ?? abortError();

        const groups = settled.flatMap(outcome => outcome.status === 'fulfilled' ? [outcome.value] : []);
        if (groups.length === 0) {
          const failure = settled.find(outcome => outcome.status === 'rejected');
          throw failure && failure.status === 'rejected' && failure.reason instanceof Error
            ? failure.reason
            : new Error('Web search failed');
        }

        const results = mergeSearchResults(groups);
        const askedFor = searchQueries.length > 1 ? `"${searchQueries.join('", "')}"` : `"${query}"`;

        // Build a formatted context string the model can directly reference
        const searchContext = results
          .map((r, i) => `[${i + 1}] ${r.title} (${r.url})\n${r.content}`)
          .join('\n\n');

        return {
          query,
          queries: searchQueries,
          results,
          searchContext: results.length > 0
            ? `Search results for ${askedFor}:\n\n${searchContext}`
            : `No results found for ${askedFor}.`
        };
      } catch (error) {
        if (abortSignal?.aborted) throw error;
        console.error('Web search execution error:', error);
        return {
          query,
          results: [],
          error: error instanceof Error ? error.message : 'Unknown search error'
        };
      }
    }
  } as any);
};

export const createBrowsePageTool = (keys: SearchKeys) => {
  return tool({
    description: 'Scrape the full markdown contents of a specific web page URL using Firecrawl or Exa.',
    inputSchema: z.object({
      url: z.string().url().describe('The absolute URL of the web page to scrape.'),
    }),
    execute: async ({ url }: { url: string }, { abortSignal }: ToolExecution) => {
      if (!isPublicWebUrl(url)) {
        return {
          url,
          error: 'Target URL is a private, internal, or restricted network address and cannot be accessed.'
        };
      }
      try {
        const content = await executeScrapePage(url, keys, abortSignal);
        return {
          url,
          content: content || 'Failed to extract content from page.'
        };
      } catch (error) {
        if (abortSignal?.aborted) throw error;
        return {
          url,
          error: error instanceof Error ? error.message : 'Unknown scrape error'
        };
      }
    }
  } as any);
};

export const createMapWebsiteTool = (keys: SearchKeys) => {
  return tool({
    description: 'Discover and map all pages and links of a website or URL.',
    inputSchema: z.object({
      url: z.string().url().describe('The base URL of the website to map.'),
      limit: z.number().optional().default(20).describe('Maximum number of URLs/links to return.'),
    }),
    execute: async (
      { url, limit }: { url: string; limit: number },
      { abortSignal }: ToolExecution,
    ) => {
      if (!isPublicWebUrl(url)) {
        return {
          url,
          error: 'Target URL is a private, internal, or restricted network address and cannot be mapped.'
        };
      }
      try {
        const links = await executeMapPage(url, keys, limit, abortSignal);
        return {
          url,
          links,
          resultsContext: links.length > 0
            ? `Discovered ${links.length} pages on ${url}:\n${links.map((link, idx) => `[${idx + 1}] ${link}`).join('\n')}`
            : `No pages found for ${url}.`
        };
      } catch (error) {
        return {
          url,
          error: error instanceof Error ? error.message : 'Unknown map error'
        };
      }
    }
  } as any);
};

import { tool } from 'ai';
import { z } from 'zod';
import { executeScrapePage, executeMapPage } from '../research/client';
import { isPublicWebUrl, normalizeSourceCollection } from '../research/source-normalization';

type ToolExecution = { abortSignal?: AbortSignal };

function abortError(): Error {
  const error = new Error('The turn was stopped before this request finished.');
  error.name = 'AbortError';
  return error;
}

export interface SearchResult {
  title: string;
  url: string;
  content: string;
}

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

// Deduplicate results by URL and domain to maintain clean contexts
const deduplicateResults = (results: SearchResult[]): SearchResult[] => {
  const seenUrls = new Set<string>();
  const seenDomains = new Set<string>();

  return normalizeSourceCollection(results).filter((item) => {
    const domain = extractDomain(item.url);
    const isNewUrl = !seenUrls.has(item.url);
    const isNewDomain = !seenDomains.has(domain);

    if (isNewUrl && isNewDomain) {
      seenUrls.add(item.url);
      seenDomains.add(domain);
      return true;
    }
    return false;
  });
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

// 1. Tavily Search Implementation
async function searchTavily(query: string, apiKey: string, maxResults = 6, signal?: AbortSignal): Promise<SearchResult[]> {
  const response = await fetch('https://api.tavily.com/search', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      api_key: apiKey,
      query,
      max_results: maxResults,
      search_depth: 'basic',
    }),
    signal: createTimeoutSignal(15000, signal),
  });

  if (!response.ok) {
    const errText = await response.text().catch(() => 'unknown error');
    throw new Error(`Tavily API error ${response.status}: ${errText}`);
  }

  const data = await response.json();
  if (!data.results || !Array.isArray(data.results)) return [];

  return data.results.map((r: any) => ({
    title: cleanTitle(r.title || ''),
    url: r.url || '',
    content: (r.content || '').substring(0, 1500)
  }));
}

// 2. Exa Search Implementation
async function searchExa(query: string, apiKey: string, maxResults = 10, signal?: AbortSignal): Promise<SearchResult[]> {
  const response = await fetch('https://api.exa.ai/search', {
    method: 'POST',
    headers: {
      'x-api-key': apiKey,
      'Content-Type': 'application/json',
      'accept': 'application/json'
    },
    body: JSON.stringify({
      query,
      numResults: maxResults,
      contents: {
        highlights: {
          maxCharacters: 4000
        }
      }
    }),
    signal: createTimeoutSignal(15000, signal),
  });

  if (!response.ok) {
    const errText = await response.text().catch(() => 'unknown error');
    throw new Error(`Exa API error ${response.status}: ${errText}`);
  }

  const data = await response.json();
  if (!data.results || !Array.isArray(data.results)) return [];

  return data.results.map((r: any) => ({
    title: cleanTitle(r.title || ''),
    url: r.url || '',
    content: (
      (r.highlights && Array.isArray(r.highlights) ? r.highlights.join(' ') : '') ||
      (r.text || '')
    ).substring(0, 1500)
  }));
}

// 3. Firecrawl Search Implementation
async function searchFirecrawl(query: string, apiKey: string, maxResults = 6, signal?: AbortSignal): Promise<SearchResult[]> {
  const response = await fetch('https://api.firecrawl.dev/v1/search', {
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

  // Firecrawl v1 returns { success: true, data: [...] }
  if (data.success && Array.isArray(data.data)) {
    return data.data.map((r: any) => ({
      title: cleanTitle(r.metadata?.title || r.title || ''),
      url: r.metadata?.sourceURL || r.url || '',
      content: (r.markdown || r.metadata?.description || '').substring(0, 1500)
    }));
  }

  // Fallback: some versions return { data: [...] } without success field
  if (Array.isArray(data.data)) {
    return data.data.map((r: any) => ({
      title: cleanTitle(r.title || ''),
      url: r.url || '',
      content: (r.markdown || r.description || '').substring(0, 1500)
    }));
  }

  return [];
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

// Orchestrator: Try Tavily -> Exa -> Firecrawl sequentially (fallback only on failure)
async function executeSearch(query: string, keys: SearchKeys, maxResults = 6, signal?: AbortSignal): Promise<SearchResult[]> {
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

  // Try Tavily first (primary)
  if (keys.tavilyKey) {
    try {
      console.log('🔍 Executing web search via Tavily...');
      const results = await searchTavily(query, keys.tavilyKey, maxResults, signal);
      if (results && results.length > 0) {
        console.log(`✅ Tavily returned ${results.length} results`);
        return results;
      }
    } catch (err) {
      if (signal?.aborted) throw err;
      console.warn('⚠️ Tavily search failed, trying fallback...', (err as Error).message);
    }
  }

  // Fallback to Exa
  if (keys.exaKey) {
    try {
      console.log('🔍 Fallback: Executing web search via Exa...');
      const results = await searchExa(query, keys.exaKey, maxResults, signal);
      if (results && results.length > 0) {
        console.log(`✅ Exa returned ${results.length} results`);
        return results;
      }
    } catch (err) {
      if (signal?.aborted) throw err;
      console.warn('⚠️ Exa search failed, trying fallback...', (err as Error).message);
    }
  }

  // Fallback to Firecrawl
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
    description: 'Search the web for real-time information, current events, or factual answers. You MUST provide a non-empty search query. Never pass an empty string as the query.',
    inputSchema: z.object({
      query: z.string().min(1).describe('The search query to look up on the web. Must be a non-empty, meaningful search query.'),
      maxResults: z.number().optional().default(6).describe('The number of search results to return (default: 6).')
    }),
    execute: async (
      { query, maxResults }: { query: string; maxResults: number },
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

      try {
        const rawResults = await executeSearch(query, keys, maxResults, abortSignal);
        const results = deduplicateResults(rawResults);

        // Build a formatted context string the model can directly reference
        const searchContext = results
          .map((r, i) => `[${i + 1}] ${r.title} (${r.url})\n${r.content}`)
          .join('\n\n');

        return {
          query,
          results,
          searchContext: results.length > 0
            ? `Search results for "${query}":\n\n${searchContext}`
            : `No results found for "${query}".`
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

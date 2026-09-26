import type { SearchResultItem } from './types';

export interface HarvestedSearchResult {
  content?: string;
  title?: string;
  url: string;
}

export function extractTitleFromMarkdown(markdown: string, fallback: string): string {
  if (!markdown) return fallback;
  for (const line of markdown.split('\n')) {
    const trimmed = line.trim();
    if (trimmed.startsWith('# ')) {
      return trimmed.substring(2).trim();
    }
  }
  return fallback;
}

export function getFriendlyTitleFromUrl(urlString: string): string {
  try {
    const url = new URL(urlString);
    const hostname = url.hostname.replace(/^www\./, '');
    const pathname = url.pathname.replace(/\/$/, '');
    if (!pathname || pathname === '') {
      return `${hostname} (Home)`;
    }
    const segments = pathname.split('/');
    const lastSegment = segments[segments.length - 1];
    const cleanSegment = lastSegment
      .replace(/[-_]/g, ' ')
      .replace(/\.[a-zA-Z0-9]+$/, '')
      .replace(/\b\w/g, (character) => character.toUpperCase());
    return `${cleanSegment} - ${hostname}`;
  } catch {
    return urlString;
  }
}

export function findCitations(value: any): string[] | null {
  if (!value || typeof value !== 'object') return null;
  if (Array.isArray(value.citations)) {
    return value.citations.every((item: any) => typeof item === 'string')
      ? value.citations
      : null;
  }
  for (const key of Object.keys(value)) {
    if (key === 'model' || key === 'id' || key === 'usage') continue;
    const child = value[key];
    if (child && typeof child === 'object') {
      const found = findCitations(child);
      if (found) return found;
    }
  }
  return null;
}

export function findSearchResults(value: any): HarvestedSearchResult[] | null {
  if (!value || typeof value !== 'object') return null;

  const candidateArrays = [
    value.search_results,
    value.web_search_results,
    value.searchResults,
  ];

  for (const candidate of candidateArrays) {
    if (Array.isArray(candidate)) {
      const results: HarvestedSearchResult[] = [];
      for (const item of candidate) {
        if (item && typeof item === 'object') {
          const rawUrl =
            typeof item.url === 'string'
              ? item.url
              : typeof item.link === 'string'
                ? item.link
                : null;
          if (rawUrl) {
            const rawTitle =
              typeof item.title === 'string' && item.title.trim()
                ? item.title.trim()
                : typeof item.name === 'string' && item.name.trim()
                  ? item.name.trim()
                  : undefined;
            const rawSnippet =
              typeof item.snippet === 'string' && item.snippet.trim()
                ? item.snippet.trim()
                : typeof item.content === 'string' && item.content.trim()
                  ? item.content.trim()
                  : typeof item.text === 'string' && item.text.trim()
                    ? item.text.trim()
                    : undefined;

            results.push({
              url: rawUrl,
              title: rawTitle,
              content: rawSnippet,
            });
          }
        }
      }
      if (results.length > 0) return results;
    }
  }

  if (Array.isArray(value.citations)) {
    const objectResults: HarvestedSearchResult[] = [];
    for (const item of value.citations) {
      if (item && typeof item === 'object') {
        const rawUrl = typeof item.url === 'string' ? item.url : null;
        if (rawUrl) {
          const rawTitle = typeof item.title === 'string' ? item.title.trim() : undefined;
          const rawSnippet =
            typeof item.snippet === 'string'
              ? item.snippet.trim()
              : typeof item.content === 'string'
                ? item.content.trim()
                : typeof item.text === 'string'
                  ? item.text.trim()
                  : undefined;
          objectResults.push({ url: rawUrl, title: rawTitle, content: rawSnippet });
        }
      }
    }
    if (objectResults.length > 0) return objectResults;
  }

  for (const key of Object.keys(value)) {
    if (key === 'model' || key === 'id' || key === 'usage') continue;
    const child = value[key];
    if (child && typeof child === 'object') {
      const found = findSearchResults(child);
      if (found) return found;
    }
  }

  return null;
}

export function buildPerplexitySearchResults(
  orderedCitationUrls: Iterable<string>,
  harvestedSourcesMap: ReadonlyMap<string, { content?: string; title?: string }>,
): SearchResultItem[] {
  const allUrls: string[] = [];
  const seenUrls = new Set<string>();

  const appendUrl = (url: string) => {
    if (url && !seenUrls.has(url)) {
      seenUrls.add(url);
      allUrls.push(url);
    }
  };

  Array.from(orderedCitationUrls).forEach(appendUrl);
  Array.from(harvestedSourcesMap.keys()).forEach(appendUrl);

  const results: SearchResultItem[] = [];

  for (let index = 0; index < allUrls.length; index += 1) {
    const url = allUrls[index];
    const metadata = harvestedSourcesMap.get(url);
    let hostname = 'Source';
    try {
      hostname = new URL(url).hostname.replace(/^www\./, '');
    } catch {}

    const title = metadata?.title || getFriendlyTitleFromUrl(url);
    const content =
      metadata?.content ||
      (metadata?.title
        ? `Grounded search source from ${hostname}: ${metadata.title}`
        : `Grounded search source cited from ${hostname}.`);

    results.push({
      title,
      url,
      content,
    });
  }

  return results;
}


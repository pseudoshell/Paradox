import type { ResearchStep } from '../../../lib/research/parser.ts';
import { normalizeSourceCollection } from '../../../lib/research/source-normalization.ts';
import { decodeSearchTaskMarkerAttribute } from '../../../lib/streaming/search-task-stream.ts';
import {
  parseTurnLimitMarkers,
  type TurnLimitNotice,
} from '../../../lib/agent-loop/turn-budget.ts';
import type { SearchData, SearchResult } from './types.ts';

export function processThinkingContent(content: string) {
  let mainContent = content;
  let normalizedContent = content
    .replace(/<thought>/gi, '<think>')
    .replace(/<\/thought>/gi, '</think>')
    .replace(/<thinking>/gi, '<think>')
    .replace(/<\/thinking>/gi, '</think>');
  if (normalizedContent.includes('</think>') && !normalizedContent.includes('<think>')) {
    normalizedContent = `<think>${normalizedContent}`;
  }

  const thinkRegex = /<think>([\s\S]*?)<\/think>/g;
  const thoughts: string[] = [];
  let match: RegExpExecArray | null;
  while ((match = thinkRegex.exec(normalizedContent)) !== null) {
    thoughts.push(match[1].trim());
  }

  const lastThinkStart = normalizedContent.lastIndexOf('<think>');
  const lastThinkEnd = normalizedContent.lastIndexOf('</think>');
  if (lastThinkStart !== -1 && (lastThinkEnd === -1 || lastThinkEnd < lastThinkStart)) {
    const ongoingThought = normalizedContent.substring(lastThinkStart + 7).trim();
    const searchTagIndex = ongoingThought.search(/<(search-loading|search-sources|search-results)/);
    if (searchTagIndex !== -1) {
      thoughts.push(ongoingThought.substring(0, searchTagIndex).trim());
      mainContent = normalizedContent.substring(0, lastThinkStart) + ongoingThought.substring(searchTagIndex);
    } else {
      thoughts.push(ongoingThought);
      mainContent = normalizedContent.substring(0, lastThinkStart);
    }
  } else {
    mainContent = normalizedContent;
  }

  mainContent = mainContent.replace(thinkRegex, '').trim();
  const timeMatch = content.match(/<thinkingTime>([\d\.]+)<\/thinkingTime>/);
  if (timeMatch) {
    mainContent = mainContent.replace(/<thinkingTime>[\d\.]+<\/thinkingTime>/g, '');
  }
  return { thinking: thoughts.join('\n\n').trim(), mainContent };
}

/**
 * A marker a brief build wrote into the answer text, before sources came from
 * the results block. Kept out of anything rendered, and cut to the end when the
 * turn was interrupted before its closing slash.
 */
const LEGACY_SOURCES_MARKER = /<search-sources\b[\s\S]*?(?:\/>|$)/g;

export interface ExtractedSearchResults {
  cleanContent: string;
  searchData: SearchData | null;
  /** One entry per search result block, keeping the query that produced it. */
  blocks: { query: string; results: SearchResult[] }[];
}

export interface ExtractedSearchLoading {
  cleanContent: string;
  searchLoadingQuery: string | null;
  toolSteps: string[];
}

export function parseSearchResultsBlocks(content: string): ExtractedSearchResults {
  const resultsRegex = /<search-results(?:\s+[^>]*)?>([\s\S]*?)<\/search-results>/g;
  const resultsMatches = Array.from(content.matchAll(resultsRegex));

  if (resultsMatches.length === 0) {
    return { searchData: null, blocks: [], cleanContent: content };
  }

  const combinedResults: SearchResult[] = [];
  const queries: string[] = [];
  const blocks: ExtractedSearchResults['blocks'] = [];

  for (const match of resultsMatches) {
    try {
      const parsed = JSON.parse(match[1]);
      if (parsed) {
        const query = typeof parsed.query === 'string' ? parsed.query.trim() : '';
        if (query) {
          queries.push(query);
        }
        const rawResults: SearchResult[] = Array.isArray(parsed)
          ? parsed
          : Array.isArray(parsed.results)
            ? parsed.results
            : [];
        combinedResults.push(...rawResults);
        if (query && rawResults.length > 0) blocks.push({ query, results: rawResults });
      }
    } catch (error) {
      console.warn('Failed to parse search results:', error);
    }
  }

  const normalizedResults = normalizeSourceCollection(combinedResults);
  const searchData: SearchData | null =
    normalizedResults.length > 0 || queries.length > 0
      ? {
          query: Array.from(new Set(queries)).join(', '),
          results: normalizedResults,
        }
      : null;

  const cleanContent = content.replace(resultsRegex, '');
  return { searchData, blocks, cleanContent };
}

function hostOf(url: string): string {
  try {
    return new URL(url).hostname.replace(/^www\./, '');
  } catch {
    return url;
  }
}

/** One site, however a model wrote its url: `ira.so`, `www.ira.so`, `https://ira.so/`. */
function siteKey(value: string): string {
  return value
    .trim()
    .replace(/^https?:\/\//i, '')
    .replace(/^www\./i, '')
    .replace(/\/+$/, '')
    .toLowerCase();
}

export function parseSearchLoadingBlocks(content: string): ExtractedSearchLoading {
  const loadingRegex = /<search-loading query="([\s\S]*?)" \/>/g;
  const loadingMatches = Array.from(content.matchAll(loadingRegex));

  if (loadingMatches.length === 0) {
    return { searchLoadingQuery: null, toolSteps: [], cleanContent: content };
  }

  const toolSteps = loadingMatches.map(match => decodeSearchTaskMarkerAttribute(match[1]));
  const searchLoadingQuery = decodeSearchTaskMarkerAttribute(
    loadingMatches[loadingMatches.length - 1][1],
  );
  const cleanContent = content.replace(loadingRegex, '');

  return { searchLoadingQuery, toolSteps, cleanContent };
}

export function extractSearchData(content: string) {
  const {
    searchData,
    blocks,
    cleanContent: contentWithoutResults,
  } = parseSearchResultsBlocks(content.replace(LEGACY_SOURCES_MARKER, ''));
  const {
    searchLoadingQuery,
    toolSteps,
    cleanContent: contentWithoutMarkers,
  } = parseSearchLoadingBlocks(contentWithoutResults);

  // A result block names the query that produced it, which is exactly the step's
  // label, so a step finds its sources in any answer, including stored ones. A
  // mapped site is the exception: its block carries the site's url while the
  // step reads `Mapping <url>`, so those two are matched by the site they name.
  const stepLabels = new Set(toolSteps);
  const mappedStepsBySite = new Map<string, string[]>();
  for (const label of toolSteps) {
    const site = /^Mapping\s+(.+)$/i.exec(label)?.[1];
    if (!site) continue;
    const key = siteKey(site);
    mappedStepsBySite.set(key, [...(mappedStepsBySite.get(key) ?? []), label]);
  }
  const resultsByUrl = new Map<string, SearchResult>();
  for (const result of searchData?.results ?? []) resultsByUrl.set(result.url, result);
  const stepSources: Record<string, SearchResult[]> = {};
  for (const block of blocks) {
    const labels = stepLabels.has(block.query)
      ? [block.query]
      : mappedStepsBySite.get(siteKey(block.query)) ?? [];
    for (const label of labels) {
      const merged = stepSources[label] ?? [];
      const seenUrls = new Set(merged.map(source => source.url));
      for (const result of block.results) {
        if (seenUrls.has(result.url)) continue;
        seenUrls.add(result.url);
        merged.push(resultsByUrl.get(result.url) ?? { title: hostOf(result.url), url: result.url, content: '' });
      }
      stepSources[label] = merged;
    }
  }
  const { turnLimit, cleanContent: finalCleanContent } =
    parseTurnLimitMarkers(contentWithoutMarkers);

  return {
    searchLoadingQuery,
    searchData,
    toolSteps,
    stepSources,
    turnLimit,
    cleanContent: finalCleanContent.trim(),
  };
}

/** The pause marker a turn carries when its step budget ended the work. */
export type { TurnLimitNotice };

export function areStepsEqual(first: ResearchStep, second: ResearchStep): boolean {
  if (first.type !== second.type || first.status !== second.status
    || first.id !== second.id || first.parentId !== second.parentId
    || first.order !== second.order || first.sequence !== second.sequence
    || first.query !== second.query || first.url !== second.url) return false;
  if (!first.results && !second.results) return true;
  if (!first.results || !second.results || first.results.length !== second.results.length) return false;
  return first.results.every((result, index) => {
    const other = second.results![index];
    return result.url === other.url && result.title === other.title && result.content === other.content;
  });
}

export function areSearchDataEqual(first: SearchData | null, second: SearchData | null): boolean {
  if (!first && !second) return true;
  if (!first || !second || first.query !== second.query || first.results.length !== second.results.length) return false;
  return first.results.every((result, index) => {
    const other = second.results[index];
    return result.url === other.url && result.title === other.title && result.content === other.content;
  });
}

export function linkifyCitations(content: string, results?: Array<{ url: string }>) {
  if (!results?.length || !content.includes('[')) return content;
  return content.replace(/\[(\d+)\](?!\()/g, (match, numberText) => {
    const result = results[parseInt(numberText, 10) - 1];
    return result?.url ? `[${numberText}](${result.url})` : match;
  });
}

export function cleanMarkdownCitations(text: string): string {
  if (!text || !text.includes('[') || !text.includes('](')) return text;
  return text.replace(/\[([^\]]+)\]\s*\(\s*(https?:\/\/[^)]+)\)/gi, (_match, label, url) => {
    const cleanUrl = url.replace(/\s+/g, '');
    let cleanLabel = label.trim();
    const compactLabel = cleanLabel.replace(/\s+/g, '');
    if (/^[a-zA-Z0-9-]+\.[a-zA-Z]{2,10}$/.test(compactLabel)) cleanLabel = compactLabel;
    return `[${cleanLabel}](${cleanUrl})`;
  });
}

export function autoCloseMarkdownLinks(text: string): string {
  if (!text) return text;
  const lastOpenBracket = text.lastIndexOf('[');
  if (lastOpenBracket === -1) return text;
  const lastCloseBracket = text.lastIndexOf(']');
  const lastOpenParen = text.lastIndexOf('(');
  const lastCloseParen = text.lastIndexOf(')');
  return lastOpenParen > lastCloseBracket && lastCloseBracket > lastOpenBracket && lastOpenParen > lastCloseParen
    ? `${text})`
    : text;
}

"use client";

import { memo, useEffect, useMemo, useRef, useState } from 'react';
import { Aperture, BookText, ChevronDown, Eye, Network, PanelRight, PauseCircle, PenLine, Search, Share2, Terminal } from 'lucide-react';
import type { TurnLimitNotice } from '@/lib/agent-loop/turn-budget';
import { AnimatePresence, motion } from 'framer-motion';
import { getProviderPresentation } from '@/components/chat/integrations/provider-catalog';
import { cn } from '@/lib/utils';
import { getIntegrationFromToolName } from '@/utils/mcp-helpers';
import { sourceHosts } from '@/lib/research/source-normalization';
import { parseComputerStep, previewOfDetail } from '@/lib/sandbox/step-label';
import { useSourcePanel } from '@/components/chat/use-source-panel';
import { FaviconImage } from '@/components/chat/FaviconImage';
import { getSourceDomain } from '@/components/chat/SourceList';
import { safeExternalHref } from '@/utils/safe-external-url';
import type { SearchResult } from './types';
import { DotmSquare11 } from '@/components/ui/dotm-square-11';

const RAIL_LINE = 'w-0.5 bg-zinc-300 dark:bg-zinc-600';

/** A URL reads better without its scheme; expanding the row still gives it whole. */
const withoutScheme = (url: string) => url.replace(/^https?:\/\/(?:www\.)?/, '');
const RAIL_EDGE = 'border-b-2 border-l-2 border-zinc-300 dark:border-zinc-600';

interface Props {
  steps: string[];
  /** The results each search step found, keyed by the step's label. */
  sources?: Record<string, SearchResult[]>;
  isStreaming: boolean;
  /** Set when the turn's step budget ended the work before the model was done. */
  turnLimit?: TurnLimitNotice | null;
}

interface CommandLineProps {
  /** The whole command, as the tool received it. */
  detail: string;
  /** How the closed row shows it, when the whole thing reads worse up front. */
  preview?: string;
  /** A control for the row's right edge, replacing the expand chevron. */
  accessory?: React.ReactNode;
  /**
   * The row's own click, for a step whose expansion belongs to the step rather
   * than to its text. The line never rewraps then, so one click moves one box.
   */
  onRowClick?: () => void;
  isExpanded?: boolean;
  onToggle?: () => void;
}

/**
 * One command under a step. The first line stands in for the whole command
 * until a reader asks for the rest, either because the text runs past the
 * column or because the command continues onto further lines.
 */
const CommandLine = memo(({ detail, preview: previewOverride, accessory, onRowClick, isExpanded, onToggle }: CommandLineProps) => {
  const previewRef = useRef<HTMLSpanElement>(null);
  const [isClipped, setIsClipped] = useState(false);
  const preview = previewOfDetail(previewOverride ?? detail);
  const continues = previewOverride === undefined && preview !== detail.trim();

  useEffect(() => {
    const element = previewRef.current;
    if (!element || isExpanded) return undefined;
    const measure = () => setIsClipped(element.scrollWidth > element.clientWidth + 1);
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    return () => observer.disconnect();
  }, [detail, isExpanded]);

  const canExpand = Boolean(onRowClick) || continues || isClipped;
  const isOpen = Boolean(isExpanded) && !onRowClick;

  const handleTextClick = () => {
    if (!canExpand) return;
    // A click that ends a selection is how a reader copies a command.
    if (window.getSelection()?.toString()) return;
    (onRowClick ?? onToggle)?.();
  };

  return (
    <div className="flex items-start gap-1.5">
      <div
        onClick={handleTextClick}
        title={onRowClick ? detail : undefined}
        className={cn(
          'min-w-0 flex-1 select-text font-mono text-[11px] leading-4 text-zinc-500',
          canExpand && 'cursor-pointer transition-colors duration-150 hover:text-zinc-600 dark:hover:text-zinc-400',
        )}
      >
        <span ref={previewRef} className={cn('block truncate', isOpen && 'hidden')}>
          {preview}
        </span>
        <AnimatePresence initial={false}>
          {isOpen && (
            <motion.div
              initial={{ height: 0, opacity: 0 }}
              animate={{ height: 'auto', opacity: 1 }}
              exit={{ height: 0, opacity: 0 }}
              transition={{ duration: 0.2, ease: 'easeOut' }}
              className="overflow-hidden"
            >
              <pre className="custom-scrollbar max-h-40 overflow-y-auto overscroll-contain whitespace-pre-wrap break-words pr-1 font-mono text-[11px] leading-4">
                {detail}
              </pre>
            </motion.div>
          )}
        </AnimatePresence>
      </div>
      {accessory}
      {canExpand && !accessory && !onRowClick && (
        <button
          type="button"
          onClick={onToggle}
          aria-expanded={isExpanded}
          aria-label={isExpanded ? 'Hide the whole command' : 'Show the whole command'}
          title={isExpanded ? 'Hide the whole command' : 'Show the whole command'}
          className="mt-px flex h-4 w-4 shrink-0 cursor-pointer items-center justify-center rounded text-zinc-500 transition-[opacity,color] duration-150 hover:text-zinc-300 focus-visible:opacity-100 focus-visible:outline-none md:opacity-0 md:group-hover/step:opacity-100 md:group-focus-within/step:opacity-100"
        >
          <ChevronDown className={cn('h-3.5 w-3.5 transition-transform duration-150', isExpanded && 'rotate-180')} />
        </button>
      )}
    </div>
  );
});
CommandLine.displayName = 'CommandLine';

interface SearchSourcesProps {
  sources: SearchResult[];
  onOpen: () => void;
}

/**
 * What a search step found. The step already says what was asked, so this says
 * how much came back and from where; opening it shows every result in the
 * sources sidebar, the same panel an answer's sources use.
 */
const SearchSources = memo(({ sources, onOpen }: SearchSourcesProps) => {
  const sites = sourceHosts(sources.map((source) => source.url));
  const names = sites.slice(0, 3).map((site) => site.host).join(', ');
  const count = `${sources.length} ${sources.length === 1 ? 'source' : 'sources'}`;

  return (
    <button
      type="button"
      onClick={onOpen}
      title={sites.map((site) => site.host).join(', ')}
      aria-label={`Open the ${count} from this search`}
      className="mt-1 flex max-w-full cursor-pointer items-center gap-1.5 text-left font-mono text-[11px] leading-4 text-zinc-500 transition-colors hover:text-zinc-600 dark:hover:text-zinc-400"
    >
      <PanelRight className="h-3 w-3 shrink-0" strokeWidth={1.75} />
      <span className="truncate">
        {count}
        {names ? ` \u00b7 ${names}` : ''}
      </span>
    </button>
  );
});
SearchSources.displayName = 'SearchSources';

/**
 * A site map, drawn: the host sits at the top as the origin, and every page it
 * mapped hangs off it on a branch, so the step reads as the shape of the site
 * rather than as another list of links. The map draws itself once, top-down,
 * as the pages arrive; while the mapping runs, the same branches sketch out and
 * breathe, so nothing pretends a page has been found before it has.
 */
interface MappedSourcesProps {
  isExpanded: boolean;
  isLoading: boolean;
  onToggle: () => void;
  /** The url this step mapped, which the map's own origin line names. */
  site: string;
  sources: SearchResult[];
}

interface MappedPage {
  host: string;
  path: string;
  title: string;
  url: string;
}

/** The path under a host, which is the part a site map is made of. */
function mappedPathOf(url: string): string {
  try {
    return new URL(url).pathname || '/';
  } catch {
    return withoutScheme(url);
  }
}

/** One row of the map: the spacing its branch and its row share. */
const MAP_ROW_HEIGHT = 20;
/** Rows a map shows before it scrolls: the block never outgrows six pages. */
const MAP_VISIBLE_PAGES = 6;
/** The spine every page hangs from, and where its tick stops. */
const MAP_SPINE_X = 8;
const MAP_TICK_END = 20;
/** A page's row starts here, clear of its tick. */
const MAP_ROW_PADDING = 26;

/** A sharp branch: the spine down the side, one flat tick per row. */
function mapSpinePath(height: number): string {
  return `M${MAP_SPINE_X},0 L${MAP_SPINE_X},${height}`;
}

function mapTickPath(center: number): string {
  return `M${MAP_SPINE_X},${center} L${MAP_TICK_END},${center}`;
}

const MappedSources = memo(({ isExpanded, isLoading, onToggle, site, sources }: MappedSourcesProps) => {
  const { host, pages } = useMemo(() => {
    const seen = new Set<string>();
    const rows: MappedPage[] = [];
    let primary = '';
    for (const source of sources) {
      const sourceHost = getSourceDomain(source.url);
      if (!primary) primary = sourceHost;
      const path = mappedPathOf(source.url);
      const key = `${sourceHost}${path}`;
      if (seen.has(key)) continue;
      seen.add(key);
      rows.push({ host: sourceHost, path, title: source.title, url: source.url });
    }
    rows.sort((first, second) => first.path.localeCompare(second.path));
    return { host: primary, pages: rows };
  }, [sources]);

  const isMapping = isLoading && pages.length === 0;
  // The step above already says the work is running, so the origin line stays
  // quiet until it has a real count to give.
  const count = pages.length > 0
    ? `${pages.length} ${pages.length === 1 ? 'page' : 'pages'}`
    : isMapping ? '' : 'no pages';
  const shownPages = pages;

  return (
    <div className="mt-1">
      <button
        type="button"
        onClick={onToggle}
        aria-expanded={isExpanded}
        aria-label={`${isExpanded ? 'Hide' : 'Show'} the ${pages.length} pages this site mapped to`}
        className="flex max-w-full cursor-pointer items-center gap-1.5 text-left"
      >
        <FaviconImage domain={getSourceDomain(site || host)} className="h-3.5 w-3.5 shrink-0 rounded-sm" />
        <span className="truncate font-mono text-[11px] leading-4 text-zinc-600 transition-colors dark:text-zinc-300">
          {site ? withoutScheme(site) : host}
        </span>
        {count && (
          <span className="shrink-0 font-mono text-[10px] leading-4 tabular-nums text-zinc-400 dark:text-zinc-500">
            {count}
          </span>
        )}
        {pages.length > 0 && (
          <ChevronDown className={cn(
            'h-3 w-3 shrink-0 text-zinc-400 transition-transform duration-150 dark:text-zinc-500',
            isExpanded && 'rotate-180',
          )} />
        )}
      </button>

      <AnimatePresence initial={false}>
        {isExpanded && pages.length > 0 && (
          <motion.div
            initial={{ height: 0, opacity: 0 }}
            animate={{ height: 'auto', opacity: 1 }}
            exit={{ height: 0, opacity: 0 }}
            transition={{ duration: 0.2, ease: 'easeOut' }}
            className="overflow-hidden"
          >
            <div className="relative mt-1">
              <div
                className={cn(
                  'custom-scrollbar relative pr-1 [contain:content]',
                  pages.length > MAP_VISIBLE_PAGES && 'overflow-y-auto overscroll-contain',
                )}
                style={pages.length > MAP_VISIBLE_PAGES ? { maxHeight: MAP_VISIBLE_PAGES * MAP_ROW_HEIGHT } : undefined}
              >
                <svg
                  aria-hidden="true"
                  width={MAP_TICK_END + 2}
                  height={shownPages.length * MAP_ROW_HEIGHT}
                  className="pointer-events-none absolute left-0 top-0 overflow-visible"
                >
                  <path
                    d={mapSpinePath((shownPages.length - 0.5) * MAP_ROW_HEIGHT)}
                    fill="none"
                    strokeWidth={1}
                    className="stroke-zinc-300 dark:stroke-zinc-600"
                  />
                  {shownPages.map((page, index) => (
                    <path
                      key={`${page.host}${page.path}`}
                      d={mapTickPath(index * MAP_ROW_HEIGHT + MAP_ROW_HEIGHT / 2)}
                      fill="none"
                      strokeWidth={1}
                      className="stroke-zinc-300 dark:stroke-zinc-600"
                    />
                  ))}
                </svg>
                {shownPages.map((page) => (
                  <a
                    key={`${page.host}${page.path}`}
                    href={safeExternalHref(page.url)}
                    target="_blank"
                    rel="noopener noreferrer"
                    title={page.title || page.url}
                    style={{ height: MAP_ROW_HEIGHT, paddingLeft: MAP_ROW_PADDING }}
                    className="group/page relative flex min-w-0 items-center gap-1.5 rounded pr-1 font-mono text-[11px] leading-4 text-zinc-500 no-underline transition-colors hover:text-zinc-900 dark:text-zinc-400 dark:hover:text-zinc-100"
                  >
                    {page.host !== host && (
                      <span className="shrink-0 text-zinc-400 dark:text-zinc-500">{page.host}</span>
                    )}
                    <span className="truncate">{page.path}</span>
                  </a>
                ))}
              </div>
              {pages.length > MAP_VISIBLE_PAGES && (
                <div
                  aria-hidden="true"
                  className="pointer-events-none absolute inset-x-0 bottom-0 h-5 bg-gradient-to-t from-background to-transparent"
                />
              )}
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
});
MappedSources.displayName = 'MappedSources';

export const ParadoxTaskTimeline = memo(({ steps, sources, isStreaming, turnLimit }: Props) => {
  const [isCollapsed, setIsCollapsed] = useState(true);
  const [expandedCommands, setExpandedCommands] = useState<Set<string>>(() => new Set());
  const [expandedSources, setExpandedSources] = useState<Set<string>>(() => new Set());
  const toggleStepSources = (key: string) => {
    setExpandedSources((previous) => {
      const next = new Set(previous);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  };
  const sourcePanel = useSourcePanel({ context: 'search', historyKey: 'search-step' });
  const toggleCommand = (key: string) => {
    setExpandedCommands((previous) => {
      const next = new Set(previous);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  };
  useEffect(() => {
    if (isStreaming) setIsCollapsed(false);
  }, [isStreaming]);
  const showsPause = Boolean(turnLimit) && !isStreaming;
  const toolToIntegrationMap = useMemo(() => new Map<string, never>(), []);
  const groupedSteps = useMemo(() => {
    interface GroupedStep {
      type: 'integration' | 'web' | 'read' | 'map' | 'shot' | 'share' | 'code';
      key: string;
      integrationId?: string;
      logo?: any;
      label: string;
      subActions: string[];
      /** Set for a mapping step: the url it mapped, which its own map names. */
      mapSite?: string;
      /** Set for a search step, so the row can open what it found. */
      sources?: SearchResult[];
      isItemLoading: boolean;
      /** Set for computer calls, so each kind reads with its own icon. */
      tool?: string;
    }
    const grouped: GroupedStep[] = [];
    const lastStepIndex = steps.length - 1;
    steps.forEach((step, index) => {
      const isItemLoading = isStreaming && index === lastStepIndex;
      const computerStep = parseComputerStep(step);
      if (computerStep) {
        // A computer capture of a page reads the same as any other page capture.
        const capturesPage = computerStep.tool === 'screenshot' && Boolean(computerStep.detail);
        grouped.push({
          type: capturesPage ? 'shot' : 'code',
          key: `${capturesPage ? 'shot' : 'code'}-${index}-${step}`,
          label: computerStep.label,
          subActions: computerStep.detail ? [computerStep.detail] : [],
          isItemLoading,
          tool: computerStep.tool,
        });
        return;
      }
      const integration = getIntegrationFromToolName(step, toolToIntegrationMap);
      if (integration) {
        const previous = grouped[grouped.length - 1];
        if (previous?.type === 'integration' && previous.integrationId === integration.id) {
          if (!previous.subActions.includes(integration.action)) previous.subActions.push(integration.action);
          if (isItemLoading) previous.isItemLoading = true;
        } else {
          grouped.push({
            type: 'integration',
            key: `integration-${integration.id}-${grouped.length}`,
            integrationId: integration.id,
            logo: integration.logo,
            label: `Using ${getProviderPresentation(integration).name}`,
            subActions: [integration.action],
            isItemLoading,
          });
        }
        return;
      }
      let label = step;
      let type: GroupedStep['type'] = 'web';
      let mapSite: string | undefined;
      const subActions: string[] = [];
      if (step.startsWith('Reading ')) {
        // The URL reads as the step's detail, the way a search query does, so a
        // long path truncates instead of swallowing the label.
        label = 'Reading page';
        type = 'read';
        subActions.push(step.replace('Reading ', ''));
      } else if (step.startsWith('Mapping ')) {
        // The map under this row opens with the site's own name, so repeating it
        // here would say the same thing twice.
        label = 'Mapping site';
        type = 'map';
        mapSite = step.replace('Mapping ', '');
      } else if (step.startsWith('Capturing ')) {
        // The picture lands as an attachment; the step says what was captured.
        label = 'Capturing page';
        type = 'shot';
        subActions.push(step.replace('Capturing ', ''));
      } else if (step === 'Sharing image' || step === 'Sharing file') {
        // The picture arrives a beat after the capture, so it gets its own row.
        label = step;
        type = 'share';
      } else if (step === 'Searching web...' || step === 'Search the web' || step === 'Perplexity Search') {
        label = step === 'Perplexity Search' ? 'Perplexity search' : 'Searching the web';
      } else {
        label = 'Searching the web';
        subActions.push(step);
      }
      grouped.push({
        type,
        key: `${type}-${index}-${step}`,
        label,
        mapSite,
        subActions,
        sources: sources?.[step],
        isItemLoading,
      });
    });
    return grouped;
  }, [isStreaming, sources, steps, toolToIntegrationMap]);

  // A map is the answer to "what is on this site", so it opens as it is found:
  // the pages land in view instead of behind a chevron nobody thinks to press.
  // Collapsing it stays the reader's call for the rest of the message's life.
  const mapsWithPages = useMemo(
    () => groupedSteps
      .filter((group) => group.type === 'map' && (group.sources?.length ?? 0) > 0)
      .map((group) => group.key),
    [groupedSteps],
  );
  useEffect(() => {
    if (!isStreaming || mapsWithPages.length === 0) return;
    setExpandedSources((previous) => {
      const next = new Set(previous);
      let changed = false;
      for (const key of mapsWithPages) {
        if (next.has(key)) continue;
        next.add(key);
        changed = true;
      }
      return changed ? next : previous;
    });
  }, [isStreaming, mapsWithPages]);

  if (!steps?.length) return null;
  return (
    <div className="w-full mb-6 mt-1.5 select-none">
      <button
        type="button"
        onClick={() => setIsCollapsed(previous => !previous)}
        className="flex items-center gap-2 text-left cursor-pointer focus:outline-hidden group"
      >
        {isStreaming && (
          <div className="relative w-4 h-4 flex items-center justify-center shrink-0">
            <DotmSquare11
              size={17}
              dotSize={2}
              cellPadding={1}
              speed={1.35}
              opacityBase={0.12}
              opacityMid={0.42}
              opacityPeak={1}
              className="text-zinc-500/85 dark:text-zinc-400/85"
            />
          </div>
        )}
        <span className={cn(
          'flex items-center gap-1.5 text-sm font-medium',
          !isStreaming && 'text-foreground',
        )}>
          <span className={cn(!isStreaming && 'text-inherit', isStreaming && 'thinking-shine')}>
            {isStreaming
              ? 'Running Paradox task...'
              : turnLimit
                ? 'Paradox task paused'
                : 'Paradox task complete'}
          </span>
          <span className="text-xs font-normal text-zinc-500">
            ({steps.length} {steps.length === 1 ? 'action' : 'actions'})
          </span>
        </span>
        <ChevronDown className={cn(
          'w-3.5 h-3.5 text-zinc-500 transition-transform duration-250',
          !isCollapsed && 'rotate-180',
        )} />
      </button>
      <AnimatePresence initial={false}>
        {!isCollapsed && (
          <motion.div
            initial={{ height: 0, opacity: 0 }}
            animate={{ height: 'auto', opacity: 1 }}
            exit={{ height: 0, opacity: 0 }}
            transition={{ duration: 0.2, ease: 'easeOut' }}
            className="overflow-hidden"
          >
            <div className="pt-3 pl-3 ml-[7px] mt-1.5">
              <AnimatePresence initial={false}>
                {groupedSteps.map((group, groupIndex) => {
                  let icon: React.ReactNode;
                  if (group.type === 'integration') {
                    const AppIcon = group.logo;
                    icon = (
                      <div className="w-4 h-4 shrink-0 flex items-center justify-center text-foreground">
                        <AppIcon className="w-3.5 h-3.5" />
                      </div>
                    );
                  } else {
                    // A page read is a document, not the web itself: the globe
                    // sits too close to the map and capture rows beside it.
                    const LucideIcon = group.type === 'read'
                      ? BookText
                      : group.type === 'shot' ? Aperture
                      : group.type === 'share' ? Share2
                      : group.type === 'map' ? Network
                        : group.type !== 'code' ? Search
                          : group.tool === 'write_file' ? PenLine
                            : group.tool === 'share_file' ? Share2
                              : group.tool === 'screenshot' ? Aperture
                                : group.tool === 'read_file' ? Eye : Terminal;
                    icon = <LucideIcon className="h-4 w-4 text-zinc-500 shrink-0" strokeWidth={1.75} />;
                  }
                const isLast = groupIndex === groupedSteps.length - 1 && !showsPause;
                return (
                  <motion.div
                    key={group.key}
                    initial={{ height: 0, opacity: 0 }}
                    animate={{ height: 'auto', opacity: 1 }}
                    transition={{ duration: 0.18, ease: 'easeOut' }}
                    className="relative group group/step"
                  >
                    <span
                      aria-hidden="true"
                      className={cn('pointer-events-none absolute -left-3 top-0 h-2.5 w-3 rounded-bl-[10px]', RAIL_EDGE)}
                    />
                    {groupIndex === 0 && (
                      <span
                        aria-hidden="true"
                        className={cn('pointer-events-none absolute -left-3 -top-[18px] h-[18px]', RAIL_LINE)}
                      />
                    )}
                    {!isLast && (
                      <span
                        aria-hidden="true"
                        className={cn('pointer-events-none absolute -left-3 top-0 bottom-0', RAIL_LINE)}
                      />
                    )}
                    <div className="overflow-hidden">
                      <div className="flex items-start gap-2.5 pb-3">
                        <div className="flex h-[18px] shrink-0 items-center justify-center select-none">{icon}</div>
                        <div className="flex-1 min-w-0 flex flex-col">
                          <span className={cn(
                            'text-[13px] font-medium leading-[18px] truncate',
                            group.isItemLoading
                              ? 'thinking-shine'
                              : 'text-zinc-600 dark:text-zinc-400 transition-colors duration-200',
                          )}>
                            {group.label}
                          </span>
                          {group.subActions.length > 0 && (
                            <div className="flex flex-col gap-1 mt-1">
                              {group.subActions.map((action, index) => (
                                <CommandLine
                                  key={`${group.key}:${index}`}
                                  detail={action}
                                  preview={
                                    group.type === 'read' || group.type === 'map' || group.type === 'shot'
                                      ? withoutScheme(action)
                                      : undefined
                                  }
                                  accessory={group.type !== 'map' && index === 0 && Boolean(group.sources?.length) ? (
                                    <button
                                      type="button"
                                      onClick={() => toggleStepSources(group.key)}
                                      aria-expanded={expandedSources.has(group.key)}
                                      aria-label={`${expandedSources.has(group.key) ? 'Hide' : 'Show'} the ${group.sources?.length ?? 0} sources this search found`}
                                      className="mt-px flex h-4 w-4 shrink-0 cursor-pointer items-center justify-center rounded text-zinc-500 transition-[opacity,color] duration-150 hover:text-zinc-300 focus-visible:opacity-100 focus-visible:outline-none md:opacity-0 md:group-hover/step:opacity-100 md:group-focus-within/step:opacity-100"
                                    >
                                      <ChevronDown className={cn(
                                        'h-3.5 w-3.5 transition-transform duration-150',
                                        expandedSources.has(group.key) && 'rotate-180',
                                      )} />
                                    </button>
                                  ) : undefined}
                                  onRowClick={
                                    group.type !== 'map' && index === 0 && group.sources?.length
                                      ? () => toggleStepSources(group.key)
                                      : undefined
                                  }
                                  isExpanded={expandedCommands.has(`${group.key}:${index}`)}
                                  onToggle={() => toggleCommand(`${group.key}:${index}`)}
                                />
                              ))}
                            </div>
                          )}
                          {group.type === 'map' ? (
                            <MappedSources
                              isExpanded={expandedSources.has(group.key)}
                              isLoading={group.isItemLoading}
                              onToggle={() => toggleStepSources(group.key)}
                              site={group.mapSite ?? ''}
                              sources={group.sources ?? []}
                            />
                          ) : (
                            <AnimatePresence initial={false}>
                              {group.sources && group.sources.length > 0 && expandedSources.has(group.key) && (
                                <motion.div
                                  initial={{ height: 0, opacity: 0 }}
                                  animate={{ height: 'auto', opacity: 1 }}
                                  exit={{ height: 0, opacity: 0 }}
                                  transition={{ duration: 0.18, ease: 'easeOut' }}
                                  className="overflow-hidden"
                                >
                                  <SearchSources
                                    sources={group.sources}
                                    onOpen={() => sourcePanel.open(group.sources ?? [])}
                                  />
                                </motion.div>
                              )}
                            </AnimatePresence>
                          )}
                        </div>
                      </div>
                    </div>
                  </motion.div>
                );
                })}
              </AnimatePresence>
              <AnimatePresence initial={false}>
                {showsPause && turnLimit && (
                  <motion.div
                    initial={{ height: 0, opacity: 0 }}
                    animate={{ height: 'auto', opacity: 1 }}
                    exit={{ height: 0, opacity: 0 }}
                    transition={{ duration: 0.18, ease: 'easeOut' }}
                    className="relative"
                  >
                    <span
                      aria-hidden="true"
                      className={cn('pointer-events-none absolute -left-3 top-0 h-2.5 w-3 rounded-bl-[10px]', RAIL_EDGE)}
                    />
                    <div className="flex items-start gap-2.5 pb-1">
                      <div className="flex h-[18px] shrink-0 items-center justify-center select-none">
                        <PauseCircle className="w-3.5 h-3.5 text-zinc-500 shrink-0" />
                      </div>
                      <div className="flex-1 min-w-0 flex flex-col">
                        <span className="text-[13px] font-medium leading-[18px] text-zinc-600 dark:text-zinc-400">
                          {turnLimit.reason === 'time'
                            ? 'Stopped on the time limit'
                            : `Stopped at the ${turnLimit.budget}-action limit`}
                        </span>
                        <span className="text-[11px] leading-4 text-zinc-500">
                          Send “continue” and it picks up where it left off.
                        </span>
                      </div>
                    </div>
                  </motion.div>
                )}
              </AnimatePresence>
            </div>
          </motion.div>
        )}
      </AnimatePresence>
      {sourcePanel.drawer}
    </div>
  );
});
ParadoxTaskTimeline.displayName = 'ParadoxTaskTimeline';

"use client";

import { memo, useEffect, useMemo, useRef, useState } from 'react';
import { Aperture, BookText, ChevronDown, Eye, Network, PanelRight, PauseCircle, PenLine, Search, Share2, Terminal } from 'lucide-react';
import type { TurnLimitNotice } from '@/lib/agent-loop/turn-budget';
import { AnimatePresence, motion } from 'framer-motion';
import { getProviderPresentation } from '@/components/chat/integrations/provider-catalog';
import { cn } from '@/lib/utils';
import { getIntegrationFromToolName } from '@/utils/mcp-helpers';
import { FaviconImage } from '@/components/chat/FaviconImage';
import { getSourceDomain } from '@/components/chat/SourceList';
import { parseComputerStep, previewOfDetail } from '@/lib/sandbox/step-label';
import { sourceHosts } from '@/lib/research/source-normalization';
import { useSourcePanel } from '@/components/chat/use-source-panel';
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
 * What a search step found: the sites it came from as a stack of favicons, the
 * number of results, and one way into the full list. A facepile says "many
 * voices" at a glance, which is what a search result set is.
 */
const SearchSources = memo(({ sources, onOpen }: SearchSourcesProps) => {
  const { domains, total } = useMemo(() => {
    const seen = new Set<string>();
    for (const source of sources) seen.add(getSourceDomain(source.url));
    return { domains: Array.from(seen), total: seen.size };
  }, [sources]);
  const shownDomains = domains.slice(0, 4);
  const hiddenDomains = total - shownDomains.length;
  const count = `${sources.length} ${sources.length === 1 ? 'source' : 'sources'}`;

  return (
    <button
      type="button"
      onClick={onOpen}
      title={domains.join(', ')}
      aria-label={`Open the ${count} from this search`}
      className="mt-1.5 flex max-w-full cursor-pointer items-center gap-2 text-left"
    >
      <span className="flex items-center">
        {shownDomains.map((domain, index) => (
          <FaviconImage
            key={domain}
            domain={domain}
            className={cn(
              'h-4 w-4 shrink-0 rounded-[4px] ring-2 ring-background',
              index > 0 && '-ml-1.5',
            )}
          />
        ))}
        {hiddenDomains > 0 && (
          <span className="-ml-1.5 flex h-4 min-w-4 items-center justify-center rounded-[4px] bg-zinc-200 px-1 font-mono text-[9px] leading-4 tabular-nums text-zinc-600 ring-2 ring-background dark:bg-zinc-700 dark:text-zinc-200">
            +{hiddenDomains}
          </span>
        )}
      </span>
      <span className="truncate font-mono text-[11px] leading-4 text-zinc-500 transition-colors group-hover/step:text-zinc-700 dark:text-zinc-400">
        {count}
      </span>
      <PanelRight className="h-3 w-3 shrink-0 text-zinc-400 dark:text-zinc-500" strokeWidth={1.75} />
    </button>
  );
});
SearchSources.displayName = 'SearchSources';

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
      const subActions: string[] = [];
      if (step.startsWith('Reading ')) {
        // The URL reads as the step's detail, the way a search query does, so a
        // long path truncates instead of swallowing the label.
        label = 'Reading page';
        type = 'read';
        subActions.push(step.replace('Reading ', ''));
      } else if (step.startsWith('Mapping ')) {
        label = 'Mapping site';
        type = 'map';
        subActions.push(step.replace('Mapping ', ''));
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
        subActions,
        sources: sources?.[step],
        isItemLoading,
      });
    });
    return grouped;
  }, [isStreaming, sources, steps, toolToIntegrationMap]);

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
                                  accessory={index === 0 && Boolean(group.sources?.length) ? (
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
                                    index === 0 && group.sources?.length
                                      ? () => toggleStepSources(group.key)
                                      : undefined
                                  }
                                  isExpanded={expandedCommands.has(`${group.key}:${index}`)}
                                  onToggle={() => toggleCommand(`${group.key}:${index}`)}
                                />
                              ))}
                            </div>
                          )}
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

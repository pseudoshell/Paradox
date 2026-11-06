"use client";

import { memo, useEffect, useMemo, useState } from 'react';
import { ChevronDown, Globe, Network, PauseCircle, Search, Terminal } from 'lucide-react';
import type { TurnLimitNotice } from '@/lib/agent-loop/turn-budget';
import { AnimatePresence, motion } from 'framer-motion';
import { getProviderPresentation } from '@/components/chat/integrations/provider-catalog';
import { cn } from '@/lib/utils';
import { getIntegrationFromToolName } from '@/utils/mcp-helpers';
import { parseComputerStep } from '@/lib/sandbox/step-label';
import { DotmSquare11 } from '@/components/ui/dotm-square-11';

const RAIL_LINE = 'w-0.5 bg-zinc-300 dark:bg-zinc-600';
const RAIL_EDGE = 'border-b-2 border-l-2 border-zinc-300 dark:border-zinc-600';

interface Props {
  steps: string[];
  isStreaming: boolean;
  /** Set when the turn's step budget ended the work before the model was done. */
  turnLimit?: TurnLimitNotice | null;
}

export const ParadoxTaskTimeline = memo(({ steps, isStreaming, turnLimit }: Props) => {
  const [isCollapsed, setIsCollapsed] = useState(true);
  useEffect(() => {
    if (isStreaming) setIsCollapsed(false);
  }, [isStreaming]);
  const showsPause = Boolean(turnLimit) && !isStreaming;
  const toolToIntegrationMap = useMemo(() => new Map<string, never>(), []);
  const groupedSteps = useMemo(() => {
    interface GroupedStep {
      type: 'integration' | 'web' | 'read' | 'map' | 'code';
      key: string;
      integrationId?: string;
      logo?: any;
      label: string;
      subActions: string[];
      isItemLoading: boolean;
    }
    const grouped: GroupedStep[] = [];
    const lastStepIndex = steps.length - 1;
    steps.forEach((step, index) => {
      const isItemLoading = isStreaming && index === lastStepIndex;
      const computerStep = parseComputerStep(step);
      if (computerStep) {
        grouped.push({
          type: 'code',
          key: `code-${index}-${step}`,
          label: computerStep.label,
          subActions: computerStep.detail ? [computerStep.detail] : [],
          isItemLoading,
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
        label = `Reading page: ${step.replace('Reading ', '')}`;
        type = 'read';
      } else if (step.startsWith('Mapping ')) {
        label = `Mapping site: ${step.replace('Mapping ', '')}`;
        type = 'map';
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
        isItemLoading,
      });
    });
    return grouped;
  }, [isStreaming, steps, toolToIntegrationMap]);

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
                    const LucideIcon = group.type === 'read'
                      ? Globe
                      : group.type === 'map' ? Network
                        : group.type === 'code' ? Terminal : Search;
                    icon = <LucideIcon className="w-3.5 h-3.5 text-zinc-500 shrink-0" />;
                  }
                const isLast = groupIndex === groupedSteps.length - 1 && !showsPause;
                return (
                  <motion.div
                    key={group.key}
                    initial={{ height: 0, opacity: 0 }}
                    animate={{ height: 'auto', opacity: 1 }}
                    transition={{ duration: 0.18, ease: 'easeOut' }}
                    className="relative group"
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
                                <span key={index} className="text-[11px] font-mono leading-4 text-zinc-500">
                                  {action}
                                </span>
                              ))}
                            </div>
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
    </div>
  );
});
ParadoxTaskTimeline.displayName = 'ParadoxTaskTimeline';

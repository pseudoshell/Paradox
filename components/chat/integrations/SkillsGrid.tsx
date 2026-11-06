"use client";

import { useState } from 'react';
import { ChevronDown, ChevronUp, Puzzle } from 'lucide-react';
import { formatToolName } from './integration-utils';
import { IntegrationToolIcon } from './IntegrationToolIcon';
import type { IntegrationToolView } from './use-integrations-view-model';

/** Same surface and edge as a connector row, denser for a two-line card. */
const toolCardClass =
  'flex min-h-[104px] w-full cursor-pointer select-none flex-col rounded-2xl bg-white/80 p-4 text-left '
  + 'shadow-[var(--pdx-card-edge-shadow)] transition-[box-shadow,background-color] duration-150 ease-soft '
  + 'hover:bg-white hover:shadow-[var(--pdx-card-hover-shadow)] '
  + 'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/50 '
  + 'dark:bg-white/[0.025] dark:hover:bg-white/[0.05]';

const emptyStateClass =
  'flex flex-col items-center justify-center rounded-2xl bg-white/70 p-9 shadow-none dark:bg-white/[0.02]';

export function SkillsGrid({
  tools,
  onSelect,
  isLoadingTools,
}: {
  tools: IntegrationToolView[];
  onSelect: (tool: IntegrationToolView) => void;
  isLoadingTools?: boolean;
}) {
  const [expandedIntegrations, setExpandedIntegrations] = useState<Set<string>>(() => new Set());

  if (tools.length === 0) {
    if (isLoadingTools) {
      return (
        <div className={emptyStateClass}>
          <Puzzle className="mb-3 h-9 w-9 animate-pulse text-muted-foreground opacity-50" strokeWidth={1.5} />
          <p className="text-center text-xs font-medium text-muted-foreground">
            Loading skills and tool definitions...
          </p>
        </div>
      );
    }
    return (
      <div className={emptyStateClass}>
        <Puzzle className="mb-3 h-9 w-9 text-muted-foreground opacity-50" strokeWidth={1.5} />
        <p className="text-center text-xs font-medium text-muted-foreground">
          No active skills or tools found matching your search query.
        </p>
      </div>
    );
  }
  const grouped = tools.reduce((output, tool) => {
    const group = output[tool.integrationId] ||= {
      integrationName: tool.integrationName,
      tools: [],
    };
    group.tools.push(tool);
    return output;
  }, {} as Record<string, { integrationName: string; tools: IntegrationToolView[] }>);

  return (
    <div className="space-y-7">
      {Object.entries(grouped).map(([integrationId, group]) => {
        const { integrationName, tools: integrationTools } = group;
        const isExpanded = expandedIntegrations.has(integrationId);
        const visibleTools = isExpanded ? integrationTools : integrationTools.slice(0, 5);
        const hiddenToolCount = integrationTools.length - 5;
        const toolsRegionId = `integration-tools-${integrationId.replace(/[^a-zA-Z0-9_-]/g, '-')}`;

        return (
          <section key={integrationId} className="space-y-2.5">
            <div className="mb-0.5 flex items-center gap-2 px-1">
              <IntegrationToolIcon
                integrationId={integrationId}
                className="h-4 w-4 rounded-none bg-transparent dark:bg-transparent"
              />
              <h2 className="text-sm font-medium text-zinc-900 dark:text-zinc-100">
                {integrationName}
              </h2>
              <span className="text-xs tabular-nums text-zinc-500 dark:text-zinc-400">
                {integrationTools.length} {integrationTools.length === 1 ? 'tool' : 'tools'}
              </span>
            </div>
            <div id={toolsRegionId} className="grid grid-cols-1 gap-2.5 md:grid-cols-2">
              {visibleTools.map(tool => (
                <button
                  type="button"
                  key={`${tool.integrationId}-${tool.name}`}
                  onClick={() => onSelect(tool)}
                  className={toolCardClass}
                >
                  <span className="truncate text-[13px] font-medium leading-5 text-zinc-900 dark:text-zinc-100">
                    {formatToolName(tool.name)}
                  </span>
                  <span className="mt-1 line-clamp-2 text-[12px] font-normal leading-[18px] text-zinc-600 dark:text-zinc-400">
                    {tool.description}
                  </span>
                  <span className="mt-auto truncate pt-3 font-mono text-[11px] leading-4 text-zinc-500">
                    {tool.name}
                  </span>
                </button>
              ))}
            </div>
            {hiddenToolCount > 0 && (
              <button
                type="button"
                aria-expanded={isExpanded}
                aria-controls={toolsRegionId}
                onClick={() => {
                  setExpandedIntegrations(current => {
                    const next = new Set(current);
                    if (next.has(integrationId)) next.delete(integrationId);
                    else next.add(integrationId);
                    return next;
                  });
                }}
                className="inline-flex items-center gap-1 px-1 pt-0.5 text-xs font-medium text-zinc-500 transition-colors hover:text-zinc-800 focus-visible:outline-none focus-visible:underline dark:text-zinc-400 dark:hover:text-zinc-200 cursor-pointer"
              >
                {isExpanded ? (
                  <>
                    Show less
                    <ChevronUp className="h-3.5 w-3.5" />
                  </>
                ) : (
                  <>
                    Show {hiddenToolCount} more
                    <ChevronDown className="h-3.5 w-3.5" />
                  </>
                )}
              </button>
            )}
          </section>
        );
      })}
    </div>
  );
}


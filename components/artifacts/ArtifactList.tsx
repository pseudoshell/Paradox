"use client";

import { AlertCircle, FileText } from 'lucide-react';
import { formatDistanceToNowStrict } from 'date-fns';
import { DotmSquare15 } from '@/components/ui/dotm-square-15';
import { cn } from '@/lib/utils';
import type { ArtifactRecord } from '@/lib/artifacts/types';

interface Props {
  artifacts: ArtifactRecord[];
  activeArtifactId?: string;
  isLoading?: boolean;
  onSelect: (artifactId: string) => void;
  className?: string;
}

function formatArtifactTime(timestamp: number): string {
  try {
    if (!timestamp || Number.isNaN(timestamp)) return '';
    return formatDistanceToNowStrict(timestamp, { addSuffix: true });
  } catch {
    return '';
  }
}

export function ArtifactList({
  artifacts,
  activeArtifactId,
  isLoading = false,
  onSelect,
  className,
}: Props) {
  if (isLoading) {
    return (
      <div className={cn("space-y-1.5 px-2 pb-6 pt-2.5", className)} aria-label="Loading artifacts">
        {[0, 1, 2].map(item => (
          <div key={item} className="flex flex-col gap-2 rounded-xl px-3.5 py-3">
            <div className="h-3.5 w-4/5 animate-pulse rounded bg-foreground/[0.055] motion-reduce:animate-none" />
            <div className="flex items-center gap-2">
              <div className="h-3 w-3 animate-pulse rounded bg-foreground/[0.04] motion-reduce:animate-none" />
              <div className="h-2.5 w-24 animate-pulse rounded bg-foreground/[0.035] motion-reduce:animate-none" />
            </div>
          </div>
        ))}
      </div>
    );
  }

  if (artifacts.length === 0) {
    return (
      <div className="flex min-h-40 flex-col items-center justify-center px-8 py-10 text-center">
        <FileText className="h-5 w-5 text-muted-foreground/60" aria-hidden="true" />
        <p className="mt-3 text-[13px] font-medium text-foreground">No artifacts yet</p>
        <p className="mt-1 max-w-52 text-[11px] leading-4 text-muted-foreground">
          Documents and research reports created in this chat will appear here.
        </p>
      </div>
    );
  }

  return (
    <div className={cn("space-y-1.5 px-2 pb-6 pt-2.5", className)}>
      {artifacts.map(artifact => {
        const isStreaming = artifact.status === 'streaming';
        const isPartial = artifact.status === 'failed';
        const isResearchReport = artifact.kind === 'deep-research-report';
        const artifactLabel = isResearchReport ? 'Research report' : 'Document';
        const timeAgo = formatArtifactTime(artifact.createdAt);
        const isActive = activeArtifactId === artifact.id;

        return (
          <button
            key={artifact.id}
            type="button"
            onClick={() => onSelect(artifact.id)}
            className={cn(
              "group flex w-full min-w-0 flex-col items-start rounded-xl px-3.5 py-3 text-left transition-colors duration-150",
              "hover:bg-foreground/[0.045] active:bg-foreground/[0.07]",
              isActive && "bg-foreground/[0.06] text-foreground"
            )}
            aria-current={isActive ? 'true' : undefined}
          >
            <p className="line-clamp-2 text-[13px] font-medium leading-snug text-foreground/90 group-hover:text-foreground">
              {artifact.title}
            </p>
            <div className="mt-2 flex min-w-0 items-center gap-2 text-[11px] text-muted-foreground">
              <span className="shrink-0 text-muted-foreground/70 group-hover:text-muted-foreground">
                {isStreaming ? (
                  <DotmSquare15
                    size={14}
                    dotSize={2}
                    cellPadding={1}
                    speed={1.2}
                    opacityBase={0.12}
                    opacityMid={0.48}
                    opacityPeak={1}
                    animated
                    ariaLabel="Writing artifact document"
                    className="text-zinc-600 dark:text-zinc-300"
                  />
                ) : isPartial ? (
                  <AlertCircle className="h-3.5 w-3.5 text-amber-500" />
                ) : (
                  <FileText className="h-3.5 w-3.5" />
                )}
              </span>
              <span>
                {isStreaming ? 'Writing' : isPartial ? `Partial ${artifactLabel.toLowerCase()}` : artifactLabel}
              </span>
              {timeAgo && (
                <>
                  <span className="h-0.5 w-0.5 shrink-0 rounded-full bg-current opacity-40" aria-hidden="true" />
                  <time className="truncate text-muted-foreground/70" dateTime={new Date(artifact.createdAt).toISOString()}>
                    {timeAgo}
                  </time>
                </>
              )}
            </div>
          </button>
        );
      })}
    </div>
  );
}

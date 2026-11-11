"use client";

import { memo } from 'react';
import { cn } from '@/lib/utils';
import { DotmSquare12 } from '@/components/ui/dotm-square-12';
import { ResearchTimeline } from '../ResearchTimeline';
import { MessageMarkdown } from './markdown-renderer';
import { MessageActions } from './MessageActions';
import { ParadoxTaskTimeline } from './ParadoxTaskTimeline';
import { SearchStatus } from './SearchStatus';
import { AssistantAttachments } from './AssistantAttachments';
import { DeepResearchReportCard } from '@/components/artifacts/DeepResearchReportCard';
import { ArtifactDocumentCard } from '@/components/artifacts/ArtifactDocumentCard';
import type { AttachmentDescriptor } from '@/lib/attachments/types';
import type { ParsedMessageContent } from './types';

interface Props {
  parsed: ParsedMessageContent;
  rawContent: string;
  index: number;
  position?: number;
  isLatest?: boolean;
  isStreaming: boolean;
  isThinkingActive: boolean;
  onBranchOff?: (index: number, position?: number) => void;
  chatId?: string | null;
  messageId?: number | string;
  attachments?: AttachmentDescriptor[];
}


export const AssistantMessage = memo(({
  parsed,
  rawContent,
  index,
  position,
  isLatest,
  isStreaming,
  isThinkingActive,
  onBranchOff,
  chatId,
  messageId,
  attachments,
}: Props) => (
  <div className={cn(
    'px-2 sm:px-4 mb-12 text-foreground message-viewport-contain',
    isStreaming && 'streaming-message',
  )}>
    {isThinkingActive && (
      <div className="flex items-center gap-2 sm:gap-2.5 mb-4">
        <div className="w-[19px] h-[19px] sm:w-[21px] sm:h-[21px] flex items-center justify-center overflow-visible">
          <DotmSquare12
            size={19}
            dotSize={3}
            cellPadding={1}
            speed={1.35}
            opacityBase={0.12}
            opacityMid={0.42}
            opacityPeak={1}
            className="text-zinc-500/80 dark:text-zinc-400/80"
          />
        </div>
        <span className="thinking-shine text-sm sm:text-base font-medium">Thinking...</span>
      </div>
    )}
    <div className="relative group w-full">
      {parsed.steps.length > 0 && (
        <ResearchTimeline
          steps={parsed.steps}
          isLoading={isStreaming}
          researchTime={parsed.researchTime}
        />
      )}
      {parsed.toolSteps.length > 0 && (
        <ParadoxTaskTimeline
          steps={parsed.toolSteps}
          sources={parsed.stepSources}
          isStreaming={isStreaming}
          turnLimit={parsed.turnLimit}
        />
      )}
      {parsed.searchLoadingQuery
        && !parsed.searchData
        && isStreaming
        && parsed.toolSteps.length === 0 && (
          <SearchStatus query={parsed.searchLoadingQuery} />
        )}
      {parsed.artifact && chatId && messageId !== undefined && (
        <DeepResearchReportCard
          artifact={parsed.artifact}
          chatId={chatId}
          messageId={messageId}
          sources={parsed.allSearchResults}
          researchTime={parsed.researchTime}
          isMessageStreaming={isStreaming}
        />
      )}
      {parsed.artifactIds.map(artifactId => (
        <ArtifactDocumentCard key={artifactId} artifactId={artifactId} />
      ))}
      <MessageMarkdown
        content={parsed.processedContent}
        searchMap={parsed.searchMap}
        isStreaming={isStreaming}
        messageContent={rawContent}
      />
      {attachments && attachments.length > 0 && (
        <div className="mt-4">
          <AssistantAttachments attachments={attachments} />
        </div>
      )}
      {!isStreaming && parsed.mainContent && (
        <MessageActions
          content={parsed.mainContent}
          index={index}
          position={position}
          isLatest={isLatest}
          onBranchOff={onBranchOff}
          sources={parsed.allSearchResults}
        />
      )}
    </div>
  </div>
));
AssistantMessage.displayName = 'AssistantMessage';

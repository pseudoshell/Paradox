"use client";

import { memo } from 'react';
import 'katex/dist/katex.min.css';
import { AssistantMessage } from './message/AssistantMessage';
import { UserMessage } from './message/UserMessage';
import { useMessageContent } from './message/use-message-content';
import { findModelConfig } from '@/lib/models';
import type { MessageProps } from './message/types';

function isThinkingModel(modelMode?: string) {
  if (!modelMode) return false;
  const config = findModelConfig(modelMode);
  if (config) {
    if (config.tags.includes('Reasoning') || Boolean(config.agentApi?.reasoningEffort)) {
      return true;
    }
  }
  const model = modelMode.toLowerCase();
  return model === 'openai/gpt-5.6-sol'
    || model === 'openai/gpt-5.6-terra'
    || model === 'xai/grok-4.5'
    || model.includes('gemini')
    || model.includes('glm-')
    || model.includes('medium-3.5')
    || model.includes('reasoning')
    || model.includes('gpt-oss')
    || model.includes('step-')
    || model.includes('stepfun')
    || model.includes('minimax')
    || model.includes('nemotron');
}

const MessageComponent = ({
  message,
  index,
  isLatest,
  isStreaming,
  modelMode,
  onBranchOff,
  chatId,
}: MessageProps) => {
  const parsed = useMessageContent(message.content);
  if (message.role === 'user') return <UserMessage message={message} />;

  const effectiveModel = message.model || modelMode;
  const isThinkingActive = isStreaming && (
    (message.content.includes('<think>') && !message.content.includes('</think>'))
    || (
      !message.content.includes('</think>')
      && !parsed.rawMainContent.trim()
      && (isThinkingModel(effectiveModel) || !message.content.trim())
    )
  );
  return (
    <AssistantMessage
      parsed={parsed}
      rawContent={message.content}
      index={index}
      position={message.position}
      isLatest={isLatest}
      isStreaming={isStreaming}
      isThinkingActive={isThinkingActive}
      onBranchOff={onBranchOff}
      chatId={chatId}
      messageId={message.id}
      attachments={message.attachments}
    />
  );
};

export const Message = memo(MessageComponent, (previous, next) => (
  previous.message.content === next.message.content
  && previous.message.id === next.message.id
  && previous.message.role === next.message.role
  && previous.message.position === next.message.position
  && previous.message.model === next.message.model
  && previous.message.attachments === next.message.attachments
  && previous.index === next.index
  && previous.isLatest === next.isLatest
  && previous.isStreaming === next.isStreaming
  && (previous.expandedThinking?.includes(previous.index) ?? false) === (next.expandedThinking?.includes(next.index) ?? false)
  && previous.chatId === next.chatId
  && (next.isStreaming ? (previous.modelMode === next.modelMode && previous.message.model === next.message.model) : true)
));

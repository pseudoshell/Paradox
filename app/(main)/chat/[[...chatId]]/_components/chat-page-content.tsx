"use client";

import dynamic from 'next/dynamic';
import { memo, useMemo, type Dispatch, type Ref, type SetStateAction } from 'react';
import { motion, useReducedMotion, type Variants } from 'framer-motion';
import { ChatBackground } from '@/components/chat/chat-background';
import { Message } from '@/components/chat/Message';
import { MessageAnimator } from '@/components/chat/MessageAnimator';
import { Spinner } from '@/components/ui/Spinner';
import { IncognitoIcon } from '@/components/chat/icons/IncognitoIcon';
import type { ChatMessage } from '../_lib/types';
import { InitialChatComposer, type ChatComposerControls } from './chat-page-composer';
import { ConversationSkeleton } from './conversation-skeleton';

const SearchPageContent = dynamic(
  () => import('@/components/chat/SearchPageContent').then(module => module.SearchPageContent),
  { ssr: false },
);

const chatMessageVariants: Variants = {
  hidden: (shouldReduceMotion: boolean) => ({
    opacity: 0,
    y: shouldReduceMotion ? 0 : -8,
  }),
  visible: {
    opacity: 1,
    y: 0,
    transition: {
      duration: 0.25,
      ease: [0.16, 1, 0.3, 1],
    },
  },
};

interface MessageRowProps {
  message: ChatMessage;
  index: number;
  isStreaming: boolean;
  isNew: boolean;
  isLatest?: boolean;
  expandedThinking: number[];
  setExpandedThinking: Dispatch<SetStateAction<number[]>>;
  selectedModelId: string;
  chatId: string | null;
  onBranchOff?: (messageIndex: number, position?: number) => void;
  shouldReduceMotion?: boolean;
}

const ChatMessageRow = memo(function ChatMessageRow({
  message,
  index,
  isLatest,
  isStreaming,
  isNew,
  expandedThinking,
  setExpandedThinking,
  selectedModelId,
  chatId,
  onBranchOff,
  shouldReduceMotion = false,
}: MessageRowProps) {
  return (
    <motion.div
      custom={shouldReduceMotion}
      variants={chatMessageVariants}
      id={`msg-${message.id ?? index}`}
      className="group"
    >
      <MessageAnimator isNew={isNew}>
        <Message
          message={message}
          index={index}
          isLatest={isLatest}
          isStreaming={isStreaming}
          expandedThinking={expandedThinking}
          setExpandedThinking={setExpandedThinking}
          modelMode={selectedModelId}
          chatId={chatId}
          onBranchOff={onBranchOff}
        />
      </MessageAnimator>
    </motion.div>
  );
}, (prev, next) => (
  prev.message.id === next.message.id
  && prev.message.content === next.message.content
  && prev.message.role === next.message.role
  && prev.message.position === next.message.position
  && prev.message.model === next.message.model
  && prev.message.attachments === next.message.attachments
  && prev.isStreaming === next.isStreaming
  && prev.isLatest === next.isLatest
  && prev.isNew === next.isNew
  && prev.index === next.index
  && prev.selectedModelId === next.selectedModelId
  && prev.chatId === next.chatId
  && prev.shouldReduceMotion === next.shouldReduceMotion
  && (prev.expandedThinking?.includes(prev.index) ?? false) === (next.expandedThinking?.includes(next.index) ?? false)
));

interface Props {
  isSearchActive: boolean;
  isInitialView: boolean;
  isSettingsActive: boolean;
  onSelectChat: (id: string) => void;
  composerControls: ChatComposerControls;
  isInputExpanded: boolean;
  keyboardOffset: number;
  contentRef: Ref<HTMLDivElement>;
  sentinelRef: Ref<HTMLDivElement>;
  messagesEndRef: Ref<HTMLDivElement>;
  isLoadingHistory: boolean;
  isHistoryPending: boolean;
  displayMessages: ChatMessage[];
  streamingMessage: ChatMessage | null;
  initialMessageCount: number;
  expandedThinking: number[];
  setExpandedThinking: Dispatch<SetStateAction<number[]>>;
  selectedModelId: string;
  chatId: string | null;
  feedKey?: string;
  onBranchOff: (messageIndex: number, position?: number) => void;
  isIncognito?: boolean;
}

export const ChatPageContent = memo(function ChatPageContent(props: Props) {
  const shouldReduceMotion = useReducedMotion();

  const containerVariants = useMemo<Variants>(() => {
    const total = props.displayMessages.length;
    // Bounded cascade: max 120ms total stagger regardless of message count
    const stagger = shouldReduceMotion ? 0 : Math.min(0.035, 0.12 / Math.max(1, total));
    return {
      hidden: { opacity: 0 },
      visible: {
        opacity: 1,
        transition: {
          staggerChildren: stagger,
          delayChildren: shouldReduceMotion ? 0 : 0.015,
        },
      },
    };
  }, [props.displayMessages.length, shouldReduceMotion]);

  if (props.isSearchActive) {
    return <SearchPageContent onSelectChat={props.onSelectChat} />;
  }
  if (props.isInitialView) {
    return (
      <>
        <ChatBackground />
        <div className="relative z-10 flex flex-col items-center gap-8 sm:gap-10 px-4 sm:px-0">
          <div className="text-center animate-fade-in-up [animation-delay:200ms] flex flex-col items-center gap-4 sm:gap-5">
            <img
              src="/chaticons/logo_chat.png"
              alt="Wink Logo"
              draggable={false}
              onDragStart={(event) => event.preventDefault()}
              className="select-none w-12 h-12 sm:w-16 sm:h-16 object-contain"
            />
            <p className="text-2xl sm:text-3xl font-normal tracking-tight text-foreground">
              {props.isIncognito ? 'Temporary Chat' : "What doesn't make sense yet?"}
            </p>
          </div>
          {!props.isSettingsActive && (
            <InitialChatComposer
              controls={props.composerControls}
              expanded={props.isInputExpanded}
              keyboardOffset={props.keyboardOffset}
            />
          )}
        </div>
      </>
    );
  }
  const lastAssistantIndex = props.displayMessages.findLastIndex(
    (message) => message.role === 'assistant',
  );

  if (props.displayMessages.length === 0 && props.isHistoryPending) {
    return (
      <div ref={props.contentRef}>
        <ConversationSkeleton />
      </div>
    );
  }

  return (
    <div ref={props.contentRef} className="space-y-6 pb-20 sm:pb-24">
      {props.isIncognito && (
        <div className="flex items-center justify-center my-2">
          <div className="inline-flex items-center gap-2 px-3.5 py-1.5 rounded-full bg-zinc-100/90 dark:bg-zinc-800/90 border border-zinc-200/80 dark:border-zinc-700/60 text-xs text-muted-foreground shadow-2xs">
            <IncognitoIcon className="w-3.5 h-3.5 text-foreground/80" />
            <span>Temporary Chat &bull; Messages and artifacts won&apos;t be saved</span>
          </div>
        </div>
      )}
      {props.isLoadingHistory && (
        <div className="w-full flex justify-center py-2" id="history-loading-spinner">
          <Spinner />
        </div>
      )}
      <div ref={props.sentinelRef} className="h-4 w-full" />
      <motion.div
        key={props.feedKey ?? props.chatId ?? 'empty-chat'}
        initial="hidden"
        animate="visible"
        variants={containerVariants}
        className="space-y-6"
      >
        {(() => {
          const seenKeys = new Set<string>();
          return props.displayMessages.map((message, index) => {
            const isStreaming = index === props.displayMessages.length - 1 && Boolean(props.streamingMessage);
            const isLatest = message.role === 'assistant' && index === lastAssistantIndex;
            let messageKey = message.position !== undefined
              ? `pos-${message.position}`
              : (typeof message.id === 'string' && message.id.includes('-')
                ? message.id
                : `msg-${index}`);

            if (seenKeys.has(messageKey)) {
              messageKey = `${messageKey}-dup-${index}`;
            }
            seenKeys.add(messageKey);

            return (
              <ChatMessageRow
                key={messageKey}
                message={message}
                index={index}
                isLatest={isLatest}
                isStreaming={isStreaming}
                isNew={Boolean(
                  (props.streamingMessage && index === props.displayMessages.length - 1) ||
                  (props.initialMessageCount > 0 && index >= props.initialMessageCount)
                )}
                expandedThinking={props.expandedThinking}
                setExpandedThinking={props.setExpandedThinking}
                selectedModelId={props.selectedModelId}
                chatId={props.chatId}
                onBranchOff={message.role === 'assistant' && props.chatId && !isStreaming
                  ? props.onBranchOff
                  : undefined}
                shouldReduceMotion={shouldReduceMotion ?? false}
              />
            );
          });
        })()}
      </motion.div>
      <div ref={props.messagesEndRef} className="h-px" />
    </div>
  );
});

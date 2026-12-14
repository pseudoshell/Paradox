'use client';

import Link from 'next/link';
import { ArrowRight, LogIn } from 'lucide-react';
import { Spinner } from '@/components/ui/Spinner';
import { SharedMessage } from './SharedMessage';
import { useContinueChat } from './use-continue-chat';
import { cn } from '@/lib/utils';
import type { SharedChatArtifact, SharedChatSnapshot } from '@/lib/sharing/types';

interface SharedChatViewProps {
  artifactsByMessageId: Record<string, SharedChatArtifact[]>;
  capturedAtLabel: string;
  modelLabel: string;
  publishedAtLabel: string;
  signedIn: boolean;
  snapshot: SharedChatSnapshot;
  token: string;
}

export function SharedChatView({
  artifactsByMessageId,
  capturedAtLabel,
  modelLabel,
  publishedAtLabel,
  signedIn,
  snapshot,
  token,
}: SharedChatViewProps) {
  const { busy: continuing, continueInAccount, error } = useContinueChat(
    token,
    snapshot.chat.modelId,
  );

  return (
    <div className="flex min-h-dvh flex-col overflow-x-clip bg-background text-foreground">
      <header className="sticky top-0 z-20 border-b border-black/[0.06] dark:border-white/[0.06] bg-background/80 backdrop-blur-xl">
        <div className="mx-auto flex h-14 w-full max-w-3xl items-center justify-between px-4 sm:px-6">
          <Link
            href="/"
            className="text-sm font-semibold tracking-tight text-foreground/90 transition-colors hover:text-foreground"
          >
            Paradox
          </Link>
          <span className="rounded-full border border-black/[0.08] dark:border-white/[0.08] px-3 py-1 text-[11px] font-medium uppercase tracking-wide text-muted-foreground">
            Shared conversation
          </span>
        </div>
      </header>

      <main className="mx-auto w-full max-w-3xl flex-1 px-4 pb-36 pt-10 sm:px-6">
        <div className="mb-10">
          <h1 className="text-2xl font-semibold leading-tight tracking-tight text-foreground sm:text-[28px]">
            {snapshot.chat.title}
          </h1>
          <p className="mt-3 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-muted-foreground">
            <span>{modelLabel}</span>
            <span aria-hidden="true">·</span>
            <span>
              {snapshot.messages.length} {snapshot.messages.length === 1 ? 'message' : 'messages'}
            </span>
            <span aria-hidden="true">·</span>
            <span>Shared {publishedAtLabel}</span>
            {capturedAtLabel !== publishedAtLabel && (
              <>
                <span aria-hidden="true">·</span>
                <span>Snapshot updated {capturedAtLabel}</span>
              </>
            )}
          </p>
        </div>

        <div>
          {snapshot.messages.map((message, index) => (
            <SharedMessage
              artifacts={artifactsByMessageId[message.id]}
              index={index}
              key={message.id}
              message={message}
              modelId={snapshot.chat.modelId}
              signedIn={signedIn}
              token={token}
            />
          ))}
        </div>

        {snapshot.messages.length === 0 && (
          <p className="text-sm text-muted-foreground">This conversation has no messages yet.</p>
        )}
      </main>

      <div className="fixed inset-x-0 bottom-0 z-30 border-t border-black/[0.06] dark:border-white/[0.06] bg-background/85 backdrop-blur-xl">
        <div className="mx-auto flex w-full max-w-3xl flex-col gap-2 px-4 py-4 sm:flex-row sm:items-center sm:justify-between sm:px-6">
          <p className="text-xs leading-5 text-muted-foreground sm:max-w-md">
            {signedIn
              ? 'Continuing copies this chat into your account.'
              : 'This is a read-only snapshot.'}
          </p>
          {signedIn ? (
            <button
              type="button"
              onClick={continueInAccount}
              disabled={continuing}
              className={cn(
                'inline-flex h-12 items-center justify-center gap-2 rounded-full bg-foreground px-5 text-sm font-medium text-background transition-opacity sm:h-10',
                continuing ? 'opacity-70' : 'hover:opacity-90',
              )}
            >
              {continuing ? (
                <Spinner className="!h-4 !w-4 text-background" />
              ) : (
                <ArrowRight className="size-4" />
              )}
              Continue in my account
            </button>
          ) : (
            <Link
              href={`/login?next=${encodeURIComponent(`/share/${token}`)}`}
              className="inline-flex h-12 items-center justify-center gap-2 rounded-full bg-foreground px-5 text-sm font-medium text-background transition-opacity hover:opacity-90 sm:h-10"
            >
              <LogIn className="size-4" />
              Sign in to continue
            </Link>
          )}
        </div>
        {error && (
          <p role="alert" className="mx-auto w-full max-w-3xl px-4 pb-3 text-xs text-red-400 sm:px-6">
            {error}
          </p>
        )}
      </div>
    </div>
  );
}

'use client';

import { useState } from 'react';
import Link from 'next/link';
import { ArrowRight, ListChecks, Lock, LogIn } from 'lucide-react';
import { Dialog, DialogDescription, DialogTitle } from '@/components/ui/dialog';
import {
  IntegrationDialogContent,
  IntegrationDialogFooter,
  integrationDialogPanelClass,
} from '@/components/chat/integrations/IntegrationDialogContent';
import { Spinner } from '@/components/ui/Spinner';
import { cn } from '@/lib/utils';
import { useContinueChat } from './use-continue-chat';

interface SharedTaskSummaryProps {
  actions: number;
  modelId: string;
  signedIn: boolean;
  token: string;
}

/**
 * The task chain a turn ran, reduced to its headline.
 *
 * The steps themselves are stripped from the snapshot at publish time, so this
 * row is the whole truth a public reader gets: how many actions ran. The detail
 * is reachable only by continuing the conversation into an account, where the
 * reader owns a real copy of the chat.
 */
export function SharedTaskSummary({ actions, modelId, signedIn, token }: SharedTaskSummaryProps) {
  const [open, setOpen] = useState(false);
  const { busy, continueInAccount, error } = useContinueChat(token, modelId);

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="mb-4 inline-flex items-center gap-2 rounded-full bg-white/[0.03] px-3 py-1.5 text-[12px] font-medium text-muted-foreground transition-colors hover:bg-white/[0.06] hover:text-foreground"
        aria-label={`Paradox task complete, ${actions} ${actions === 1 ? 'action' : 'actions'}, locked`}
      >
        <ListChecks className="h-3.5 w-3.5" />
        <span>Paradox task complete</span>
        <span className="text-muted-foreground/60" aria-hidden="true">·</span>
        <span>{actions} {actions === 1 ? 'action' : 'actions'}</span>
        <Lock className="h-3 w-3 opacity-60" />
      </button>

      <Dialog open={open} onOpenChange={next => (!next ? setOpen(false) : undefined)}>
        <IntegrationDialogContent className={integrationDialogPanelClass}>
          <div className="flex items-start gap-3.5 px-7 pb-2 pt-7">
            <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-white/[0.06] text-zinc-300">
              <Lock className="h-4 w-4" />
            </span>
            <div className="min-w-0">
              <DialogTitle className="text-[17px] font-semibold leading-6 tracking-tight text-zinc-950 dark:text-zinc-50">
                Task steps stay private
              </DialogTitle>
              <DialogDescription className="mt-1 text-[13px] leading-5 text-zinc-500 dark:text-zinc-400">
                This conversation ran {actions} {actions === 1 ? 'action' : 'actions'}. Continue it
                in your account to see the steps it took.
              </DialogDescription>
            </div>
          </div>

          <div className="px-7 pb-6 pt-3">
            <p className="text-[13px] leading-5 text-zinc-500 dark:text-zinc-400">
              Continuing copies the conversation into your account. From then on the chat, its
              files and its steps are yours.
            </p>
            {error && (
              <p role="alert" className="mt-3 text-[13px] text-red-500">
                {error}
              </p>
            )}
          </div>

          <IntegrationDialogFooter>
            <button
              type="button"
              onClick={() => setOpen(false)}
              className="h-9 rounded-full px-4 text-xs font-medium text-zinc-500 transition-colors hover:text-zinc-900 dark:text-zinc-400 dark:hover:text-zinc-100"
            >
              Not now
            </button>
            {signedIn ? (
              <button
                type="button"
                onClick={continueInAccount}
                disabled={busy}
                className={cn(
                  'inline-flex h-9 items-center justify-center gap-2 rounded-full bg-white px-5 text-xs font-medium text-zinc-950 transition-colors hover:bg-zinc-200 disabled:opacity-70',
                )}
              >
                {busy ? <Spinner className="!h-3.5 !w-3.5 text-zinc-950" /> : <ArrowRight className="h-3.5 w-3.5" />}
                Continue in my account
              </button>
            ) : (
              <Link
                href={`/login?next=${encodeURIComponent(`/share/${token}`)}`}
                className="inline-flex h-9 items-center justify-center gap-2 rounded-full bg-white px-5 text-xs font-medium text-zinc-950 transition-colors hover:bg-zinc-200"
              >
                <LogIn className="h-3.5 w-3.5" />
                Sign in to continue
              </Link>
            )}
          </IntegrationDialogFooter>
        </IntegrationDialogContent>
      </Dialog>
    </>
  );
}

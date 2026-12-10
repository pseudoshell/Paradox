'use client';

import { useState } from 'react';
import Link from 'next/link';
import { ArrowRight, ListChecks, Lock, LogIn } from 'lucide-react';
import { Dialog } from '@/components/ui/dialog';
import {
  IntegrationDialogContent,
  IntegrationDialogFooter,
  IntegrationDialogHeader,
  integrationDialogPanelClass,
} from '@/components/chat/integrations/IntegrationDialogContent';
import { Spinner } from '@/components/ui/Spinner';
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
        className="mb-4 inline-flex items-center gap-2 rounded-full bg-black/[0.03] px-3 py-1.5 text-[12px] font-medium text-muted-foreground transition-colors hover:bg-black/[0.06] hover:text-foreground dark:bg-white/[0.03] dark:hover:bg-white/[0.06]"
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
          <IntegrationDialogHeader
            title="Task steps stay private"
            description="Continue it to see the steps it took."
            onClose={() => setOpen(false)}
            closeLabel="Close task steps dialog"
          />

          {error && (
            <p role="alert" className="px-5 pb-2 text-[13px] text-red-500 sm:px-7">
              {error}
            </p>
          )}

          <IntegrationDialogFooter className="px-5 pb-5 pt-2 sm:px-7 sm:pb-6 max-sm:flex-col-reverse max-sm:items-stretch max-sm:gap-2">
            <button
              type="button"
              onClick={() => setOpen(false)}
              className="h-9 whitespace-nowrap rounded-full px-4 text-xs font-medium text-zinc-500 transition-colors hover:text-zinc-900 dark:text-zinc-400 dark:hover:text-zinc-100 cursor-pointer max-sm:h-11 max-sm:w-full max-sm:text-[13px]"
            >
              Not now
            </button>
            {signedIn ? (
              <button
                type="button"
                onClick={continueInAccount}
                disabled={busy}
                className="inline-flex h-9 items-center justify-center gap-2 whitespace-nowrap rounded-full bg-zinc-900 px-5 text-xs font-medium text-white transition-colors hover:bg-zinc-800 disabled:opacity-70 dark:bg-white dark:text-zinc-950 dark:hover:bg-zinc-200 cursor-pointer max-sm:h-12 max-sm:w-full max-sm:text-[13px]"
              >
                {busy ? <Spinner className="!h-3.5 !w-3.5" /> : <ArrowRight className="h-3.5 w-3.5" />}
                Continue in my account
              </button>
            ) : (
              <Link
                href={`/login?next=${encodeURIComponent(`/share/${token}`)}`}
                className="inline-flex h-9 items-center justify-center gap-2 whitespace-nowrap rounded-full bg-zinc-900 px-5 text-xs font-medium text-white transition-colors hover:bg-zinc-800 dark:bg-white dark:text-zinc-950 dark:hover:bg-zinc-200 max-sm:h-12 max-sm:w-full max-sm:text-[13px]"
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

'use client';

import { KeyRound, Laptop, Trash2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Dialog } from '@/components/ui/dialog';
import {
  IntegrationDialogContent,
  IntegrationDialogFooter,
  IntegrationDialogHeader,
  integrationDialogPanelClass,
} from '@/components/chat/integrations/IntegrationDialogContent';
import { Spinner } from '@/components/ui/Spinner';

const destructiveButtonClass =
  'inline-flex h-9 items-center justify-center gap-2 whitespace-nowrap rounded-full bg-red-600 px-5 text-xs font-medium text-white shadow-none transition-colors hover:bg-red-500 cursor-pointer disabled:opacity-70 dark:bg-red-500 dark:hover:bg-red-400 max-sm:h-12 max-sm:w-full max-sm:text-[13px]';

const quietButtonClass =
  'inline-flex h-9 items-center justify-center whitespace-nowrap rounded-full px-4 text-xs font-medium text-zinc-600 transition-colors hover:bg-zinc-100 hover:text-zinc-900 dark:text-zinc-400 dark:hover:bg-white/[0.06] dark:hover:text-zinc-200 cursor-pointer max-sm:h-11 max-sm:w-full max-sm:text-[13px]';

const rowClass =
  'flex items-start justify-between gap-3 px-3.5 py-3 max-sm:flex-col max-sm:items-start max-sm:gap-1 sm:items-center sm:py-3.5';
const rowLabelClass = 'flex min-w-0 items-center gap-2 text-[13px] text-foreground';

interface RemoveComputerKeyDialogProps {
  busy: boolean;
  isOpen: boolean;
  onClose: () => void;
  onConfirm: () => void;
}

/**
 * Taking the workspace's own computer away is a two-part consequence: its chats
 * fall back to the computer Paradox provides, while the machine in the user's
 * Instabox account is theirs and keeps running. Both are said before the key
 * goes, because only the first one is obvious.
 */
export function RemoveComputerKeyDialog({
  busy,
  isOpen,
  onClose,
  onConfirm,
}: RemoveComputerKeyDialogProps) {
  return (
    <Dialog open={isOpen} onOpenChange={open => (!open && !busy ? onClose() : undefined)}>
      <IntegrationDialogContent className={integrationDialogPanelClass}>
        <IntegrationDialogHeader
          title="Remove this key?"
          description="Chats here stop using your own machine."
          leading={
            <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl bg-red-500/10 text-red-600 sm:h-12 sm:w-12 dark:text-red-300">
              <Trash2 className="h-4 w-4 sm:h-5 sm:w-5" strokeWidth={1.75} />
            </span>
          }
          onClose={onClose}
          closeLabel="Close remove key dialog"
        />

        <div className="mx-4 mb-3 divide-y sm:mx-7 divide-border/40 overflow-hidden rounded-xl bg-foreground/[0.03]">
          <div className={rowClass}>
            <span className={rowLabelClass}>
              <Laptop className="size-4 shrink-0 text-muted-foreground" strokeWidth={1.75} />
              This workspace
            </span>
            <span className="shrink-0 text-[12px] text-foreground/70 max-sm:text-left">
              Uses the Paradox computer
            </span>
          </div>
          <div className={rowClass}>
            <span className={rowLabelClass}>
              <KeyRound className="size-4 shrink-0 text-muted-foreground" strokeWidth={1.75} />
              Machine on your Instabox account
            </span>
            <span className="shrink-0 text-[12px] font-medium text-emerald-600 max-sm:text-left dark:text-emerald-400">
              Stays as it is
            </span>
          </div>
        </div>

        <p className="mx-4 mb-4 text-[12px] leading-[18px] text-foreground/50 sm:mx-7">
          The saved key cannot be shown again. You can paste it back at any time.
        </p>

        <IntegrationDialogFooter className="px-4 pb-6 sm:px-7 sm:pb-7 max-sm:flex-col max-sm:items-stretch max-sm:gap-2">
          <Button
            type="button"
            variant="ghost"
            onClick={onClose}
            disabled={busy}
            className={quietButtonClass}
          >
            Keep the key
          </Button>
          <Button type="button" onClick={onConfirm} disabled={busy} className={destructiveButtonClass}>
            {busy ? <Spinner className="!h-3.5 !w-3.5" /> : null}
            Remove key
          </Button>
        </IntegrationDialogFooter>
      </IntegrationDialogContent>
    </Dialog>
  );
}

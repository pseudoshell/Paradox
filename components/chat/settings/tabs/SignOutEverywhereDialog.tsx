'use client';

import { useCallback, useState } from 'react';
import { LogOut, MonitorSmartphone, ShieldCheck } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Dialog } from '@/components/ui/dialog';
import {
  IntegrationDialogContent,
  IntegrationDialogFooter,
  IntegrationDialogHeader,
  integrationDialogPanelClass,
} from '@/components/chat/integrations/IntegrationDialogContent';
import { Spinner } from '@/components/ui/Spinner';
import { useCustomToast } from '@/components/ui/custom-toast';
import { revokeOtherSessions } from '@/lib/account/client';

const destructiveButtonClass =
  'inline-flex h-9 items-center justify-center gap-2 whitespace-nowrap rounded-full bg-red-600 px-5 text-xs font-medium text-white shadow-none transition-colors hover:bg-red-500 cursor-pointer disabled:opacity-70 dark:bg-red-500 dark:hover:bg-red-400 max-sm:h-12 max-sm:w-full max-sm:text-[13px]';

const quietButtonClass =
  'inline-flex h-9 items-center justify-center whitespace-nowrap rounded-full px-4 text-xs font-medium text-zinc-600 transition-colors hover:bg-zinc-100 hover:text-zinc-900 dark:text-zinc-400 dark:hover:bg-white/[0.06] dark:hover:text-zinc-200 cursor-pointer max-sm:h-11 max-sm:w-full max-sm:text-[13px]';

const rowClass =
  'flex items-start justify-between gap-3 px-3.5 py-3 max-sm:flex-col max-sm:items-start max-sm:gap-1 sm:items-center sm:py-3.5';
const rowLabelClass = 'flex min-w-0 items-center gap-2 text-[13px] text-foreground';

interface SignOutEverywhereDialogProps {
  isOpen: boolean;
  onClose: () => void;
}

export function SignOutEverywhereDialog({ isOpen, onClose }: SignOutEverywhereDialogProps) {
  const { showToast } = useCustomToast();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const close = useCallback(() => {
    if (busy) return;
    setError(null);
    onClose();
  }, [busy, onClose]);

  const confirm = useCallback(async () => {
    setBusy(true);
    setError(null);
    try {
      await revokeOtherSessions();
      showToast({ message: 'Signed out on every other device.', type: 'success' });
      setBusy(false);
      onClose();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Other sessions could not be ended.');
      setBusy(false);
    }
  }, [onClose, showToast]);

  return (
    <Dialog open={isOpen} onOpenChange={open => (!open ? close() : undefined)}>
      <IntegrationDialogContent className={integrationDialogPanelClass}>
        <IntegrationDialogHeader
          title="Sign out everywhere"
          description="Ends every other signed-in browser and device."
          leading={
            <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-red-500/10 text-red-600 sm:h-12 sm:w-12 dark:text-red-300">
              <LogOut className="h-4 w-4 sm:h-5 sm:w-5" strokeWidth={1.75} />
            </span>
          }
          onClose={close}
          closeLabel="Close sign out dialog"
        />

        <div className="mx-4 mb-3 divide-y sm:mx-7 divide-border/40 overflow-hidden rounded-xl bg-foreground/[0.03]">
          <div className={rowClass}>
            <span className={rowLabelClass}>
              <MonitorSmartphone className="size-4 shrink-0 text-muted-foreground" strokeWidth={1.75} />
              This browser
            </span>
            <span className="shrink-0 text-[12px] font-medium text-emerald-600 max-sm:text-left dark:text-emerald-400">
              Stays signed in
            </span>
          </div>
          <div className={rowClass}>
            <span className={rowLabelClass}>
              <ShieldCheck className="size-4 shrink-0 text-muted-foreground" strokeWidth={1.75} />
              Other browsers and devices
            </span>
            <span className="shrink-0 text-[12px] text-foreground/60 max-sm:text-left">
              Sign in again
            </span>
          </div>
        </div>

        <p className="mx-4 mb-4 text-[12px] leading-[18px] text-foreground/50 sm:mx-7">
          Your password does not change, and you can sign back in on any device with it.
        </p>

        {error ? (
          <p
            role="alert"
            className="mx-4 mb-4 rounded-xl bg-red-500/[0.08] sm:mx-7 px-3.5 py-2.5 text-[12px] leading-[18px] text-red-700 dark:text-red-300"
          >
            {error}
          </p>
        ) : null}

        <IntegrationDialogFooter className="px-4 pb-6 sm:px-7 sm:pb-7 max-sm:flex-col max-sm:items-stretch max-sm:gap-2">
          <Button
            type="button"
            variant="ghost"
            onClick={close}
            disabled={busy}
            className={quietButtonClass}
          >
            Keep them signed in
          </Button>
          <Button type="button" onClick={confirm} disabled={busy} className={destructiveButtonClass}>
            {busy ? <Spinner className="!h-3.5 !w-3.5" /> : null}
            Sign out everywhere
          </Button>
        </IntegrationDialogFooter>
      </IntegrationDialogContent>
    </Dialog>
  );
}

'use client';

import { useCallback, useState } from 'react';
import { ArrowLeft } from 'lucide-react';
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
import { AccountApiError, changePassword, verifyCurrentPassword } from '@/lib/account/client';
import { cn } from '@/lib/utils';

const fieldClass =
  'h-12 w-full rounded-full border border-transparent bg-foreground/[0.04] px-5 text-[13px] text-foreground outline-none transition-[background-color] duration-fast placeholder:text-foreground/40 hover:bg-foreground/[0.06] focus:bg-foreground/[0.07]';

const errorFieldClass = 'bg-red-500/[0.06]';

const primaryButtonClass =
  'inline-flex h-9 items-center justify-center gap-2 whitespace-nowrap rounded-full bg-zinc-900 px-5 text-xs font-medium text-white shadow-none hover:bg-zinc-800 dark:bg-white dark:text-zinc-950 dark:hover:bg-zinc-200 cursor-pointer disabled:opacity-70 max-sm:h-12 max-sm:text-[13px] max-sm:w-full';

const quietButtonClass =
  'inline-flex h-9 items-center justify-center gap-1.5 whitespace-nowrap rounded-full px-4 text-xs font-medium text-zinc-600 hover:bg-zinc-100 hover:text-zinc-900 dark:text-zinc-400 dark:hover:bg-white/[0.06] dark:hover:text-zinc-200 cursor-pointer max-sm:h-11 max-sm:text-[13px] max-sm:w-full';

interface ChangePasswordDialogProps {
  isOpen: boolean;
  onClose: () => void;
}

export function ChangePasswordDialog({ isOpen, onClose }: ChangePasswordDialogProps) {
  const { showToast } = useCustomToast();
  const [step, setStep] = useState<'verify' | 'update'>('verify');
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmation, setConfirmation] = useState('');
  const [busy, setBusy] = useState(false);
  const [fieldError, setFieldError] = useState<string | null>(null);
  const [formError, setFormError] = useState<string | null>(null);

  const reset = useCallback(() => {
    setStep('verify');
    setCurrentPassword('');
    setNewPassword('');
    setConfirmation('');
    setBusy(false);
    setFieldError(null);
    setFormError(null);
  }, []);

  const close = useCallback(() => {
    if (busy) return;
    reset();
    onClose();
  }, [busy, onClose, reset]);

  const verify = useCallback(async () => {
    setFieldError(null);
    setFormError(null);
    if (!currentPassword) {
      setFieldError('Enter your current password.');
      return;
    }
    setBusy(true);
    try {
      await verifyCurrentPassword(currentPassword);
      setStep('update');
      setBusy(false);
    } catch (error) {
      if (error instanceof AccountApiError && error.code === 'INVALID_CURRENT_PASSWORD') {
        setFieldError(error.message);
      } else {
        setFormError(error instanceof Error ? error.message : 'The password could not be checked.');
      }
      setBusy(false);
    }
  }, [currentPassword]);

  const save = useCallback(async () => {
    setFieldError(null);
    setFormError(null);
    if (newPassword.length < 8) {
      setFieldError('Your new password needs at least 8 characters.');
      return;
    }
    if (newPassword !== confirmation) {
      setFormError('The new passwords do not match.');
      return;
    }
    if (newPassword === currentPassword) {
      setFieldError('Choose a password different from the current one.');
      return;
    }

    setBusy(true);
    try {
      const result = await changePassword({
        currentPassword,
        newPassword,
        newPasswordConfirmation: confirmation,
      });
      showToast({
        message: result.otherSessionsRevoked
          ? 'Password updated. Other devices are signed out.'
          : 'Password updated.',
        type: 'success',
      });
      reset();
      onClose();
    } catch (error) {
      if (error instanceof AccountApiError && error.code === 'INVALID_CURRENT_PASSWORD') {
        setStep('verify');
        setCurrentPassword('');
        setFieldError(error.message);
      } else {
        setFormError(
          error instanceof Error ? error.message : 'The password could not be changed.',
        );
      }
      setBusy(false);
    }
  }, [confirmation, currentPassword, newPassword, onClose, reset, showToast]);

  const verifying = step === 'verify';

  return (
    <Dialog
      open={isOpen}
      onOpenChange={open => (!open ? close() : undefined)}
    >
      <IntegrationDialogContent className={integrationDialogPanelClass}>
        <IntegrationDialogHeader
          title={verifying ? 'Confirm your password' : 'Choose a new password'}
          description={
            verifying
              ? 'Enter your current password to continue.'
              : 'Use at least 8 characters.'
          }
          onClose={close}
          closeLabel="Close change password dialog"
        />

        <form
          className="space-y-2.5 px-5 pb-2 sm:px-7"
          onSubmit={event => {
            event.preventDefault();
            void (verifying ? verify() : save());
          }}
        >
          {verifying ? (
            <div className="space-y-1.5">
              <input
                type="password"
                value={currentPassword}
                onChange={event => setCurrentPassword(event.target.value)}
                placeholder="Current password"
                aria-label="Current password"
                autoComplete="current-password"
                autoFocus
                disabled={busy}
                className={cn(fieldClass, fieldError && errorFieldClass)}
              />
              {fieldError ? (
                <p role="alert" className="px-4 text-[12px] text-red-600 dark:text-red-400">
                  {fieldError}
                </p>
              ) : null}
            </div>
          ) : (
            <>
              <div className="space-y-1.5">
                <input
                  type="password"
                  value={newPassword}
                  onChange={event => setNewPassword(event.target.value)}
                  placeholder="New password"
                  aria-label="New password"
                  autoComplete="new-password"
                  autoFocus
                  disabled={busy}
                  className={cn(fieldClass, fieldError && errorFieldClass)}
                />
                {fieldError ? (
                  <p role="alert" className="px-4 text-[12px] text-red-600 dark:text-red-400">
                    {fieldError}
                  </p>
                ) : null}
              </div>
              <input
                type="password"
                value={confirmation}
                onChange={event => setConfirmation(event.target.value)}
                placeholder="Confirm new password"
                aria-label="Confirm new password"
                autoComplete="new-password"
                disabled={busy}
                className={fieldClass}
              />
            </>
          )}

          {formError ? (
            <p role="alert" className="px-4 text-[12px] text-red-600 dark:text-red-400">
              {formError}
            </p>
          ) : (
            <p className="px-4 text-[12px] leading-4 text-foreground/50">
              {verifying
                ? 'We check this before letting you set a new one.'
                : 'Changing it signs out every other device.'}
            </p>
          )}
        </form>

        <IntegrationDialogFooter className="px-5 pb-5 pt-2 sm:px-7 sm:pb-6 max-sm:flex-col-reverse max-sm:items-stretch max-sm:gap-2">
          {verifying ? (
            <>
              <Button
                type="button"
                variant="ghost"
                onClick={close}
                disabled={busy}
                className={quietButtonClass}
              >
                Cancel
              </Button>
              <Button type="button" onClick={verify} disabled={busy} className={primaryButtonClass}>
                {busy ? <Spinner className="!h-3.5 !w-3.5" /> : null}
                Continue
              </Button>
            </>
          ) : (
            <>
              <Button
                type="button"
                variant="ghost"
                onClick={() => {
                  setStep('verify');
                  setNewPassword('');
                  setConfirmation('');
                  setFieldError(null);
                  setFormError(null);
                }}
                disabled={busy}
                className={quietButtonClass}
              >
                <ArrowLeft className="h-3.5 w-3.5" />
                Back
              </Button>
              <Button type="button" onClick={save} disabled={busy} className={primaryButtonClass}>
                {busy ? <Spinner className="!h-3.5 !w-3.5" /> : null}
                Update password
              </Button>
            </>
          )}
        </IntegrationDialogFooter>
      </IntegrationDialogContent>
    </Dialog>
  );
}

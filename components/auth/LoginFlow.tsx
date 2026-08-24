"use client";

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { AnimatePresence, motion } from 'framer-motion';
import { AlertCircle } from 'lucide-react';

import { EmailField, PasswordField } from '@/components/auth/AuthFields';
import { AuthNotice } from '@/components/auth/AuthNotice';
import { AuthShell } from '@/components/auth/AuthShell';
import { AuthSubmitButton } from '@/components/auth/AuthSubmitButton';
import { Button } from '@/components/ui/button';
import { OrDivider, SocialAuthButtons } from '@/components/auth/SocialButtons';
import { AUTH_SECONDARY_BUTTON_CLASS } from '@/components/auth/auth-button-styles';
import { signInAction } from '@/lib/auth/actions';

interface LoginFlowProps {
  error?: string;
  next: string;
  status?: string;
  email?: string;
}

type LoginStep = 'email' | 'password';

export function LoginFlow({ error, next, status, email }: LoginFlowProps) {
  // A wrong-password redirect re-opens the password step with the email
  // prefilled so the user can retry without starting over.
  const [step, setStep] = useState<LoginStep>(
    error === 'invalid_credentials' && email ? 'password' : 'email',
  );
  const [enteredEmail, setEnteredEmail] = useState(email ?? '');
  // The wrong-password error belongs to the password step only; navigating
  // back to the email step dismisses it.
  const [errorDismissed, setErrorDismissed] = useState(false);
  const showCredentialsError = error === 'invalid_credentials' && !errorDismissed;

  const backToEmailStep = () => {
    setErrorDismissed(true);
    setStep('email');
  };

  // Auth errors/status arrive as URL params from server-action redirects.
  // Strip them once displayed so refreshing no longer re-shows the banner.
  useEffect(() => {
    if (!error && !status) return;
    const url = new URL(window.location.href);
    url.searchParams.delete('error');
    url.searchParams.delete('status');
    url.searchParams.delete('email');
    window.history.replaceState(window.history.state, '', url);
  }, [error, status]);

  const handleEmailContinue = (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const form = event.currentTarget;
    const email = new FormData(form).get('email')?.toString().trim() ?? '';
    if (!email || email.length < 3 || !email.includes('@') || !form.checkValidity()) {
      form.reportValidity();
      return;
    }
    setEnteredEmail(email);
    setErrorDismissed(false);
    setStep('password');
  };

  if (step === 'password') {
    return (
      <AuthShell title="Enter your password" description={undefined}>
        <AuthNotice error={error === 'invalid_credentials' ? undefined : error} status={status} />

        <p className="text-[13px] text-muted-foreground">
          {enteredEmail}
          {' · '}
          <button
            type="button"
            onClick={backToEmailStep}
            className="font-medium text-foreground underline underline-offset-2 hover:no-underline"
          >
            Edit
          </button>
        </p>

        <form action={signInAction} className="mt-7 space-y-2.5">
          <input type="hidden" name="next" value={next} />
          {/* Visible to password managers (not display:none) so Chrome
              associates the username+password pair and autofills. */}
          <input
            type="email"
            name="email"
            value={enteredEmail}
            autoComplete="email"
            readOnly
            tabIndex={-1}
            aria-hidden="true"
            className="sr-only"
          />
          <div>
            <div className="mb-1.5 flex items-center justify-between">
              <span className="text-[13px] font-medium text-foreground">Password</span>
              <Link
                href={`/forgot-password?email=${encodeURIComponent(enteredEmail)}`}
                className="text-xs text-muted-foreground hover:text-foreground"
              >
                Forgot?
              </Link>
            </div>
            {/* masked-dots placeholder, per reference */}
            <PasswordField autoComplete="current-password" placeholder="••••••••••" />
            <AnimatePresence initial={false}>
              {showCredentialsError && (
                <motion.div
                  initial={{ opacity: 0, height: 0 }}
                  animate={{ opacity: 1, height: 'auto' }}
                  exit={{ opacity: 0, height: 0 }}
                  transition={{ duration: 0.3, ease: [0.16, 1, 0.3, 1] }}
                  className="overflow-hidden"
                >
                  {/* padding lives on the inner node so height:0 clips everything,
                      making the reveal start cleanly from behind the field */}
                  <p className="flex items-center gap-2 pt-2 text-[12.5px] leading-5 text-red-400">
                    <AlertCircle className="h-3.5 w-3.5 shrink-0" strokeWidth={2} />
                    <span>The email or password is incorrect.</span>
                  </p>
                </motion.div>
              )}
            </AnimatePresence>
          </div>
          <AuthSubmitButton>Continue</AuthSubmitButton>
          <Button
            type="button"
            onClick={backToEmailStep}
            className={AUTH_SECONDARY_BUTTON_CLASS}
          >
            Use another method
          </Button>
        </form>

        <div className="mt-6 text-center text-[13px] text-muted-foreground">
          Don&apos;t have an account yet?{' · '}
          <Link href="/signup" className="font-medium text-foreground hover:underline">
            Create account
          </Link>
        </div>
      </AuthShell>
    );
  }

  return (
      <AuthShell title="Welcome back" description="Sign in to continue to your chats, research, and artifacts."
      footer={
        <>
          New to Paradox?{' '}
          <Link href="/signup" className="font-medium text-foreground hover:underline">
            Create an account
          </Link>
        </>
      }
    >
      <AuthNotice error={!errorDismissed && error !== 'invalid_credentials' ? error : undefined} status={status} />

      <SocialAuthButtons />

      <div className="mt-5">
        <OrDivider label="Or continue with" />
      </div>

      <form onSubmit={handleEmailContinue} className="mt-5 space-y-2.5">
        <input type="hidden" name="next" value={next} />
        <EmailField />
        <AuthSubmitButton>Continue</AuthSubmitButton>
      </form>
    </AuthShell>
  );
}

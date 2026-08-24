import Link from 'next/link';
import { ArrowRight } from 'lucide-react';
import { EmailField, PasswordField } from '@/components/auth/AuthFields';
import { AuthNotice } from '@/components/auth/AuthNotice';
import { AuthShell } from '@/components/auth/AuthShell';
import { AuthSubmitButton } from '@/components/auth/AuthSubmitButton';
import { OrDivider, SocialAuthButtons } from '@/components/auth/SocialButtons';
import { signInAction } from '@/lib/auth/actions';
import { resolveSafeReturnPath } from '@/lib/auth/http';

interface LoginPageProps {
  searchParams: Promise<{
    error?: string;
    next?: string;
    status?: string;
  }>;
}

export default async function LoginPage({ searchParams }: LoginPageProps) {
  const params = await searchParams;
  const next = resolveSafeReturnPath(params.next ?? null);

  return (
    <AuthShell
      title="Welcome back"
      description="Sign in to continue to your chats, research, and artifacts."
      footer={
        <>
          New to Paradox?{' '}
          <Link href="/signup" className="font-medium text-foreground hover:underline">
            Create an account
          </Link>
        </>
      }
    >
      <AuthNotice error={params.error} status={params.status} />
      <SocialAuthButtons />
      <div className="mt-4">
        <OrDivider label="Or continue with" />
      </div>
      <form action={signInAction} className="mt-4 space-y-2.5">
        <input type="hidden" name="next" value={next} />
        <EmailField />
        <PasswordField autoComplete="current-password" />
        <div className="text-right">
          <Link
            href="/forgot-password"
            className="text-xs font-medium text-muted-foreground hover:text-foreground"
          >
            Forgot password?
          </Link>
        </div>
        <AuthSubmitButton>
          Sign in
          <ArrowRight className="h-3.5 w-3.5" />
        </AuthSubmitButton>
      </form>
    </AuthShell>
  );
}

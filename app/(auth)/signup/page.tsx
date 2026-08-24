import Link from 'next/link';
import { ArrowRight } from 'lucide-react';
import { EmailField, PasswordField } from '@/components/auth/AuthFields';
import { AuthNotice } from '@/components/auth/AuthNotice';
import { AuthShell } from '@/components/auth/AuthShell';
import { AuthSubmitButton } from '@/components/auth/AuthSubmitButton';
import { OrDivider, SocialAuthButtons } from '@/components/auth/SocialButtons';
import { signUpAction } from '@/lib/auth/actions';

interface SignupPageProps {
  searchParams: Promise<{ error?: string }>;
}

export default async function SignupPage({ searchParams }: SignupPageProps) {
  const params = await searchParams;

  return (
    <AuthShell
      title="Create your account"
      description="Start with email today. Your workspace is created after confirmation."
      footer={
        <>
          Already have an account?{' '}
          <Link href="/login" className="font-medium text-foreground hover:underline">
            Sign in
          </Link>
        </>
      }
    >
      <AuthNotice error={params.error} />
      <SocialAuthButtons />
      <div className="mt-5">
        <OrDivider label="Or continue with" />
      </div>
      <form action={signUpAction} className="mt-5 space-y-2.5">
        <EmailField />
        <PasswordField autoComplete="new-password" />
        <PasswordField
          autoComplete="new-password"
          label="Confirm password"
          name="password_confirmation"
        />
        <AuthSubmitButton>
          Create account
          <ArrowRight className="h-3.5 w-3.5" />
        </AuthSubmitButton>
      </form>
      <p className="mt-4 text-left text-[11px] leading-5 text-muted-foreground">
        By continuing, you agree to use Paradox responsibly during the private alpha.
      </p>
    </AuthShell>
  );
}

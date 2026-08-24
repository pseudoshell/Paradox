import Link from 'next/link';
import { EmailField } from '@/components/auth/AuthFields';
import { AuthNotice } from '@/components/auth/AuthNotice';
import { AuthShell } from '@/components/auth/AuthShell';
import { AuthSubmitButton } from '@/components/auth/AuthSubmitButton';
import { requestPasswordResetAction } from '@/lib/auth/actions';

interface ForgotPasswordPageProps {
  searchParams: Promise<{ error?: string; email?: string }>;
}

export default async function ForgotPasswordPage({
  searchParams,
}: ForgotPasswordPageProps) {
  const params = await searchParams;

  return (
    <AuthShell
      title="Reset your password"
      description="Enter your account email and we’ll send a secure recovery link."
      footer={
        <Link href="/login" className="font-medium text-foreground hover:underline">
          Back to sign in
        </Link>
      }
    >
      <AuthNotice error={params.error} />
      <form action={requestPasswordResetAction} className="space-y-4">
        <EmailField defaultValue={params.email} />
        <AuthSubmitButton>
          Send recovery link
        </AuthSubmitButton>
      </form>
    </AuthShell>
  );
}

import { LoginFlow } from '@/components/auth/LoginFlow';
import { resolveSafeReturnPath } from '@/lib/auth/http';

interface LoginPageProps {
  searchParams: Promise<{
    error?: string;
    next?: string;
    status?: string;
    email?: string;
  }>;
}

export default async function LoginPage({ searchParams }: LoginPageProps) {
  const params = await searchParams;
  const next = resolveSafeReturnPath(params.next ?? null);

  return <LoginFlow error={params.error} next={next} status={params.status} email={params.email} />;
}

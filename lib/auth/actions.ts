'use server';

import { resolvePublicOrigin } from '@/lib/platform/public-origin.server';
import { headers } from 'next/headers';
import { redirect } from 'next/navigation';
import { completeProductAuthSession } from './callback.server';
import {
  passwordUpdateSchema,
  readStringField,
  recoveryRequestSchema,
  signInSchema,
  signUpSchema,
} from './form-validation';
import { resolveSafeReturnPath } from './http';
import { requireVerifiedIdentity } from './identity';
import { createSupabaseServerClient } from '@/lib/supabase/server';

function authPath(path: string, key: string, value: string): string {
  const search = new URLSearchParams({ [key]: value });
  return `${path}?${search.toString()}`;
}

/**
 * Links in verification and reset emails have to point at the deployed app, not
 * at whatever host handled the request — and not at the Supabase project's own
 * Site URL, which is only a fallback when this origin is absent from the
 * project's redirect allowlist.
 */
async function getRequestOrigin(): Promise<string> {
  const requestHeaders = await headers();
  const origin = requestHeaders.get('origin');
  const host = requestHeaders.get('x-forwarded-host') ?? requestHeaders.get('host');

  if (origin && host) {
    try {
      const parsed = new URL(origin);
      if (parsed.host === host && (parsed.protocol === 'https:' || parsed.hostname === 'localhost')) {
        return resolvePublicOrigin(parsed.origin);
      }
    } catch {
      // Fall through to the configured origin.
    }
  }

  const resolved = resolvePublicOrigin();
  if (!resolved) throw new Error('Unable to establish the request origin.');
  return resolved;
}

export async function signInAction(formData: FormData): Promise<never> {
  const parsed = signInSchema.safeParse({
    email: readStringField(formData, 'email'),
    password: readStringField(formData, 'password'),
  });

  if (!parsed.success) {
    redirect(authPath('/login', 'error', 'invalid_input'));
  }

  const supabase = await createSupabaseServerClient();
  const { error } = await supabase.auth.signInWithPassword(parsed.data);

  if (error) {
    // Carry the email back so the password step re-opens with it prefilled.
    redirect(authPath('/login', 'error', 'invalid_credentials') +
      `&email=${encodeURIComponent(parsed.data.email)}`);
  }

  try {
    await completeProductAuthSession(supabase);
  } catch (error) {
    // Never swallow a Next.js redirect thrown by downstream code.
    if (
      error &&
      typeof error === 'object' &&
      'digest' in error &&
      String((error as { digest?: unknown }).digest).startsWith('NEXT_REDIRECT')
    ) {
      throw error;
    }
    await supabase.auth.signOut({ scope: 'local' });
    redirect(authPath('/login', 'error', 'workspace_unavailable'));
  }

  redirect(resolveSafeReturnPath(readStringField(formData, 'next')));
}

export async function signUpAction(formData: FormData): Promise<never> {
  const parsed = signUpSchema.safeParse({
    email: readStringField(formData, 'email'),
    password: readStringField(formData, 'password'),
    passwordConfirmation: readStringField(formData, 'password_confirmation'),
  });

  if (!parsed.success) {
    redirect(authPath('/signup', 'error', 'invalid_input'));
  }

  let origin: string;
  try {
    origin = await getRequestOrigin();
  } catch {
    redirect(authPath('/signup', 'error', 'temporarily_unavailable'));
  }

  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase.auth.signUp({
    email: parsed.data.email,
    password: parsed.data.password,
    options: {
      emailRedirectTo: `${origin}/auth/product/callback?next=/chat`,
    },
  });

  if (error) {
    redirect(authPath('/signup', 'error', 'temporarily_unavailable'));
  }

  if (data.session) {
    let workspaceReady = false;
    try {
      await completeProductAuthSession(supabase);
      workspaceReady = true;
    } catch {
      await supabase.auth.signOut({ scope: 'local' });
      redirect(authPath('/signup', 'error', 'workspace_unavailable'));
    }
    if (workspaceReady) {
      // redirect() must run outside try/catch — it throws internally.
      redirect('/chat');
    }
  }

  redirect('/signup/check-email');
}

export async function requestPasswordResetAction(
  formData: FormData,
): Promise<never> {
  const parsed = recoveryRequestSchema.safeParse({
    email: readStringField(formData, 'email'),
  });

  if (!parsed.success) {
    redirect(authPath('/forgot-password', 'error', 'invalid_input'));
  }

  let origin: string;
  try {
    origin = await getRequestOrigin();
  } catch {
    redirect(authPath('/forgot-password', 'error', 'temporarily_unavailable'));
  }

  const supabase = await createSupabaseServerClient();
  await supabase.auth.resetPasswordForEmail(parsed.data.email, {
    redirectTo: `${origin}/auth/product/callback?next=/reset-password`,
  });

  // Deliberately identical for existing and unknown accounts.
  redirect('/forgot-password/check-email');
}

export async function updatePasswordAction(formData: FormData): Promise<never> {
  const parsed = passwordUpdateSchema.safeParse({
    password: readStringField(formData, 'password'),
    passwordConfirmation: readStringField(formData, 'password_confirmation'),
  });

  if (!parsed.success) {
    redirect(authPath('/reset-password', 'error', 'invalid_input'));
  }

  const supabase = await createSupabaseServerClient();

  try {
    await requireVerifiedIdentity(supabase.auth);
  } catch {
    redirect(authPath('/forgot-password', 'error', 'session_expired'));
  }

  const { error } = await supabase.auth.updateUser({
    password: parsed.data.password,
  });

  if (error) {
    redirect(authPath('/reset-password', 'error', 'temporarily_unavailable'));
  }

  await supabase.auth.signOut();
  redirect(authPath('/login', 'status', 'password_updated'));
}

export async function logoutAction(): Promise<never> {
  const supabase = await createSupabaseServerClient();
  await supabase.auth.signOut({ scope: 'local' });
  redirect('/login');
}

export async function getCurrentUserEmail(): Promise<string | null> {
  try {
    const supabase = await createSupabaseServerClient();
    const { data } = await supabase.auth.getClaims();
    const claims = data?.claims;
    if (typeof claims === 'object' && claims !== null) {
      if ('email' in claims && typeof claims.email === 'string' && claims.email.length > 0) {
        return claims.email;
      }
      if (
        'user_metadata' in claims &&
        typeof claims.user_metadata === 'object' &&
        claims.user_metadata !== null &&
        'email' in claims.user_metadata &&
        typeof (claims.user_metadata as Record<string, unknown>).email === 'string'
      ) {
        return (claims.user_metadata as Record<string, unknown>).email as string;
      }
    }
    const { data: userData } = await supabase.auth.getUser();
    if (userData.user?.email) {
      return userData.user.email;
    }
    if (typeof userData.user?.user_metadata?.email === 'string') {
      return userData.user.user_metadata.email;
    }
    return null;
  } catch {
    return null;
  }
}


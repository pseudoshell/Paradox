"use client";

import { useEffect, useState } from 'react';
import { Eye, EyeOff, Mail } from 'lucide-react';
import { createSupabaseBrowserClient } from '@/lib/supabase/client';
import { getCurrentUserEmail } from '@/lib/auth/actions';
import { getAuthGeneration, isCurrentAuthGeneration } from '@/lib/auth/client-storage';
import { cn } from '@/lib/utils';

export function ProfileTab() {
  const [email, setEmail] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [isBlurred, setIsBlurred] = useState(() => {
    if (typeof window !== 'undefined') {
      try {
        return localStorage.getItem('paradox:blur-profile-email') === 'true';
      } catch {
        return false;
      }
    }
    return false;
  });

  const toggleBlur = () => {
    setIsBlurred((prev) => {
      const next = !prev;
      if (typeof window !== 'undefined') {
        try {
          localStorage.setItem('paradox:blur-profile-email', String(next));
        } catch {
          // Ignore storage access issues
        }
      }
      return next;
    });
  };

  useEffect(() => {
    let isMounted = true;
    const requestGen = getAuthGeneration();
    const supabase = createSupabaseBrowserClient();

    // 1. Check local client session (instant if GoTrueClient has session in memory)
    supabase.auth.getSession().then(({ data: { session } }) => {
      if (!isMounted || !isCurrentAuthGeneration(requestGen)) return;
      if (session?.user?.email) {
        setEmail(session.user.email);
        setLoading(false);
      } else {
        // Fallback to verified server identity
        getCurrentUserEmail()
          .then((serverEmail) => {
            if (!isMounted || !isCurrentAuthGeneration(requestGen)) return;
            setEmail(serverEmail);
            setLoading(false);
          })
          .catch(() => {
            if (isMounted && isCurrentAuthGeneration(requestGen)) setLoading(false);
          });
      }
    }).catch(() => {
      if (isMounted && isCurrentAuthGeneration(requestGen)) setLoading(false);
    });

    // 2. React to dynamic auth changes (e.g. sign-out, token refresh, or account switch)
    const { data: { subscription } } = supabase.auth.onAuthStateChange((event, session) => {
      if (!isMounted) return;
      if (event === 'SIGNED_OUT' || !session) {
        setEmail(null);
        setLoading(false);
      } else if (session?.user?.email) {
        setEmail(session.user.email);
        setLoading(false);
      }
    });

    return () => {
      isMounted = false;
      subscription.unsubscribe();
    };
  }, []);

  return (
    <section className="space-y-7">
      <div>
        <div className="mb-4">
          <h3 className="text-[13px] font-semibold text-zinc-800 dark:text-zinc-200">
            Account
          </h3>
          <p className="mt-1 text-[11px] leading-4 text-zinc-400 dark:text-zinc-600">
            Your personal account credentials.
          </p>
        </div>

        <div className="overflow-hidden rounded-[14px] border border-zinc-200/70 bg-zinc-50/40 dark:border-white/[0.08] dark:bg-white/[0.025]">
          <div className="flex min-h-[72px] items-center justify-between gap-4 px-4 py-3.5">
            <div className="flex items-center gap-3 min-w-0">
              <div className="flex h-9 w-9 flex-shrink-0 items-center justify-center rounded-[10px] bg-white text-zinc-500 shadow-sm ring-1 ring-zinc-950/[0.05] dark:bg-white/[0.06] dark:text-zinc-400 dark:shadow-none dark:ring-white/[0.05]">
                <Mail className="h-4 w-4" strokeWidth={1.9} />
              </div>
              <div className="min-w-0">
                <span className="block text-[13px] font-semibold leading-5 text-zinc-900 dark:text-zinc-100">
                  Email address
                </span>
                <span className="mt-0.5 block text-[11px] leading-4 text-zinc-400 dark:text-zinc-600">
                  Your primary login email address
                </span>
              </div>
            </div>

            <div className="flex items-center gap-2">
              {loading && !email ? (
                <div className="h-4 w-36 animate-pulse rounded bg-zinc-200 dark:bg-white/[0.08]" />
              ) : (
                <>
                  <span
                    className={cn(
                      'text-[13px] font-normal text-zinc-600 transition-[filter,opacity] duration-200 dark:text-zinc-300',
                      email && isBlurred
                        ? 'select-none blur-[6px] opacity-70'
                        : 'select-all blur-none opacity-100'
                    )}
                  >
                    {email ?? 'Not available'}
                  </span>
                  {email && (
                    <button
                      type="button"
                      onClick={toggleBlur}
                      className="inline-flex h-7 w-7 cursor-pointer items-center justify-center rounded-md text-zinc-400 transition-colors hover:bg-zinc-200/60 hover:text-zinc-700 dark:text-zinc-500 dark:hover:bg-white/[0.08] dark:hover:text-zinc-200"
                      title={isBlurred ? 'Reveal email' : 'Blur email'}
                      aria-label={isBlurred ? 'Reveal email' : 'Blur email'}
                    >
                      {isBlurred ? (
                        <EyeOff className="h-3.5 w-3.5" />
                      ) : (
                        <Eye className="h-3.5 w-3.5" />
                      )}
                    </button>
                  )}
                </>
              )}
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}


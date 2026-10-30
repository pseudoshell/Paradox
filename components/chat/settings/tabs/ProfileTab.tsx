"use client";

import { useEffect, useState } from 'react';
import { Mail } from 'lucide-react';
import { createSupabaseBrowserClient } from '@/lib/supabase/client';
import { getCurrentUserEmail } from '@/lib/auth/actions';
import { getAuthGeneration, isCurrentAuthGeneration } from '@/lib/auth/client-storage';
import { Switch } from '@/components/ui/switch';
import { cn } from '@/lib/utils';
import {
  SettingsCard,
  SettingsRow,
  SettingsSection,
  SettingsStack,
} from '../modal/settings-primitives';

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
    <SettingsStack>
      <SettingsSection
        title="Account"
        description="The identity this workspace signs in with."
      >
        <SettingsCard>
          <SettingsRow icon={Mail} label="Email address" hint="Used to sign in and recover access">
            {loading && !email ? (
              <div className="h-4 w-40 animate-pulse rounded bg-foreground/[0.08]" />
            ) : (
              <span
                className={cn(
                  'max-w-[220px] truncate text-[13px] text-muted-foreground transition-[filter,opacity] duration-200',
                  email && isBlurred ? 'select-none blur-[6px] opacity-70' : 'select-all',
                )}
              >
                {email ?? 'Not available'}
              </span>
            )}
          </SettingsRow>
        </SettingsCard>
      </SettingsSection>

      <SettingsSection
        title="Privacy"
        description="Only affects this browser."
      >
        <SettingsCard>
          <SettingsRow
            label="Hide email address"
            hint="Blur it whenever this pane opens"
          >
            <Switch
              checked={isBlurred}
              onCheckedChange={toggleBlur}
              aria-label="Hide email address"
            />
          </SettingsRow>
        </SettingsCard>
      </SettingsSection>
    </SettingsStack>
  );
}

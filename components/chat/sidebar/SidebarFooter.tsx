"use client";

import { LogOut, Moon, Settings, Sun } from 'lucide-react';
import { useTheme } from 'next-themes';
import { cn } from '@/lib/utils';
import { logoutAction } from '@/lib/auth/actions';
import { clearClientStorage } from '@/lib/auth/client-storage';
import { createSupabaseBrowserClient } from '@/lib/supabase/client';
import { IncognitoIcon } from '@/components/chat/icons/IncognitoIcon';

interface SidebarFooterProps {
  isSettingsActive: boolean;
  onSettingsClick?: () => void;
  isIncognito?: boolean;
  onToggleIncognito?: () => void;
}

export function SidebarFooter({
  isSettingsActive,
  onSettingsClick,
  isIncognito = false,
  onToggleIncognito,
}: SidebarFooterProps) {
  const { resolvedTheme, setTheme } = useTheme();

  return (
    <div className="progressive-blur-sidebar-surface absolute bottom-0 left-0 right-0 h-28 pointer-events-none flex items-end justify-center gap-2 pb-4 z-20">
      <div className="absolute inset-0 progressive-blur pointer-events-none" />
      <button
        onClick={onSettingsClick}
        className={cn(
          "pointer-events-auto h-[34px] px-3.5 rounded-full liquid-glass-dock flex items-center gap-1.5 text-[12.5px] font-medium cursor-pointer relative z-10 active:scale-[0.96] motion-reduce:transform-none text-muted-foreground hover:text-foreground",
          isSettingsActive && "text-foreground ring-1 ring-foreground/10"
        )}
      >
        <Settings className="w-3.5 h-3.5 text-muted-foreground flex-shrink-0" strokeWidth={2.2} />
        <span>Settings</span>
      </button>

      {onToggleIncognito && (
        <button
          type="button"
          onClick={onToggleIncognito}
          className={cn(
            "md:hidden pointer-events-auto w-[34px] h-[34px] rounded-full liquid-glass-dock flex items-center justify-center cursor-pointer relative z-10 active:scale-[0.96] motion-reduce:transform-none transition-[background-color,color,border-color,box-shadow]",
            isIncognito
              ? "bg-foreground text-background dark:bg-white dark:text-zinc-950 shadow-sm ring-1 ring-foreground/20 hover:opacity-90"
              : "text-muted-foreground hover:text-foreground"
          )}
          title={isIncognito ? "Temporary chat is ON (Click to exit)" : "Start temporary chat"}
          aria-label={isIncognito ? "Exit temporary chat" : "Start temporary chat"}
        >
          <IncognitoIcon className="h-4 w-4" />
        </button>
      )}

      <button
        onClick={() => setTheme(resolvedTheme === 'dark' ? 'light' : 'dark')}
        className="pointer-events-auto w-[34px] h-[34px] rounded-full liquid-glass-dock flex items-center justify-center cursor-pointer relative z-10 active:scale-[0.96] motion-reduce:transform-none text-muted-foreground hover:text-foreground"
        title="Toggle theme"
      >
        <Sun className="sidebar-theme-icon h-[14px] w-[14px] flex-shrink-0 opacity-100 dark:opacity-0" strokeWidth={2.2} />
        <Moon className="sidebar-theme-icon absolute h-[14px] w-[14px] flex-shrink-0 opacity-0 dark:opacity-100" strokeWidth={2.2} />
        <span className="sr-only">Toggle theme</span>
      </button>

      <form
        onSubmit={async (e) => {
          e.preventDefault();
          try {
            const supabase = createSupabaseBrowserClient();
            await supabase.auth.signOut({ scope: 'local' });
          } catch (error) {
            console.warn('Browser signOut error:', error);
          } finally {
            await clearClientStorage(true);
            try {
              await logoutAction();
            } catch {
              // Ignore server action redirect exception
            }
            window.location.href = '/login';
          }
        }}
        className="pointer-events-auto relative z-10"
      >
        <button
          type="submit"
          className="flex h-[34px] w-[34px] cursor-pointer items-center justify-center rounded-full text-muted-foreground liquid-glass-dock active:scale-[0.96] motion-reduce:transform-none hover:text-foreground"
          title="Sign out"
        >
          <LogOut className="h-[14px] w-[14px]" strokeWidth={2.2} />
          <span className="sr-only">Sign out</span>
        </button>
      </form>
    </div>
  );
}

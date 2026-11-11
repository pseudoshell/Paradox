"use client";

import { useState, useEffect, useMemo, useCallback, useRef } from 'react';
import { Sidebar } from '@/components/chat/sidebar';
import { useRouter, useParams, usePathname } from 'next/navigation';
import { SidebarContext } from '@/components/chat/SidebarContext';
import { cn } from '@/lib/utils';
import { LayoutGroup, AnimatePresence } from 'framer-motion';
import { CommandPalette } from '@/components/chat/CommandPalette';
import { SettingsModal } from '@/components/chat/settings/SettingsModal';
import type { AnswerSource } from '@/components/chat/SourceList';
import { DesktopRightWorkspace } from '@/components/workspace/DesktopRightWorkspace';
import { MobileArtifactWorkspace } from '@/components/workspace/MobileArtifactWorkspace';
import { MobileArtifactLibrary } from '@/components/artifacts/MobileArtifactLibrary';
import { useIsMobile } from '@/hooks/use-mobile';
import { ChatModesProvider } from '@/components/chat/ChatModesContext';
import { createSupabaseBrowserClient } from '@/lib/supabase/client';
import { clearClientStorage, enforceUserStorageIsolation } from '@/lib/auth/client-storage';
import {
  fetchAndSyncCloudPreferences,
  syncPreferencesFromUserMetadata,
} from '@/lib/credentials/model-credential-preferences';
import {
  getRightWorkspaceWidth,
  RightWorkspaceActionsProvider,
  RightWorkspaceProvider,
  type RightWorkspaceState,
} from '@/components/workspace/RightWorkspaceContext';

export default function MainLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const router = useRouter();
  const params = useParams();
  const pathname = usePathname();
  const isMobile = useIsMobile();

  const [isSidebarCollapsed, setIsSidebarCollapsed] = useState(true);
  const [mounted, setMounted] = useState(false);
  const [isMobileSidebarOpen, setIsMobileSidebarOpen] = useState(false);
  const [isSearchActive, setIsSearchActive] = useState(false);
  const [isSettingsActive, setIsSettingsActive] = useState(false);
  const [isCommandPaletteOpen, setIsCommandPaletteOpen] = useState(false);
  const [rightWorkspace, setRightWorkspace] = useState<RightWorkspaceState>({ type: 'closed' });

  useEffect(() => {
    const saved = localStorage.getItem('sidebar-collapsed');
    if (saved !== null) {
      setIsSidebarCollapsed(saved === 'true');
    }

    const frame = requestAnimationFrame(() => {
      setMounted(true);
    });

    // Register service worker for PWA support in production mode only.
    // In development mode, unregister SWs to prevent Turbopack HMR chunk loading loops.
    if (process.env.NODE_ENV === 'production' && 'serviceWorker' in navigator) {
      navigator.serviceWorker.register('/sw.js')
        .then((reg) => {
          console.log('Service Worker registered:', reg.scope);
        })
        .catch((err) => console.error('Service Worker registration failed:', err));
    } else if (process.env.NODE_ENV === 'development' && 'serviceWorker' in navigator) {
      navigator.serviceWorker.getRegistrations().then((registrations) => {
        for (const registration of registrations) {
          registration.unregister();
        }
      }).catch(() => {});
    }

    return () => cancelAnimationFrame(frame);
  }, []);

  const [activeAuthUserId, setActiveAuthUserId] = useState<string | null>(null);
  const [isIdentityReady, setIsIdentityReady] = useState(false);
  const activeUserIdRef = useRef<string | null>(null);
  const isReadyRef = useRef(false);

  // Enforce cross-account cache isolation and subscribe to auth lifecycle events
  useEffect(() => {
    let isMounted = true;
    const supabase = createSupabaseBrowserClient();

    let inflightTargetUserId: string | null = null;
    let inflightIsolationPromise: Promise<void> | null = null;

    const handleUserSession = async (session: { user?: { id?: string; user_metadata?: unknown } } | null) => {
      const newUserId = session?.user?.id ?? null;

      // If already verified for this exact user and ready, avoid re-running isolation
      if (newUserId && newUserId === activeUserIdRef.current && isReadyRef.current) {
        return;
      }

      // If an isolation transition for this exact user is already in flight, reuse it
      if (newUserId && newUserId === inflightTargetUserId && inflightIsolationPromise) {
        return inflightIsolationPromise;
      }

      if (!newUserId) {
        activeUserIdRef.current = null;
        isReadyRef.current = false;
        if (!isMounted) return;
        setIsIdentityReady(false);
        setActiveAuthUserId(null);
        setRightWorkspace({ type: 'closed' });
        setIsSettingsActive(false);
        setIsSearchActive(false);
        setIsCommandPaletteOpen(false);
        setIsMobileSidebarOpen(false);
        await clearClientStorage(true);
        if (typeof window !== 'undefined') {
          window.dispatchEvent(new CustomEvent('paradox:auth-changed'));
          const pathname = window.location.pathname;
          if (
            !pathname.startsWith('/login') &&
            !pathname.startsWith('/signup') &&
            !pathname.startsWith('/forgot-password') &&
            !pathname.startsWith('/reset-password')
          ) {
            window.location.href = '/login';
          }
        }
        return;
      }

      const isAccountSwitch = activeUserIdRef.current !== null && activeUserIdRef.current !== newUserId;
      if (isAccountSwitch && isMounted) {
        isReadyRef.current = false;
        setIsIdentityReady(false);
        setRightWorkspace({ type: 'closed' });
        setIsSettingsActive(false);
        setIsSearchActive(false);
        setIsCommandPaletteOpen(false);
        setIsMobileSidebarOpen(false);
      }
      activeUserIdRef.current = newUserId;
      inflightTargetUserId = newUserId;

      inflightIsolationPromise = (async () => {
        try {
          const switched = await enforceUserStorageIsolation(newUserId);
          syncPreferencesFromUserMetadata(session?.user?.user_metadata, newUserId);
          await fetchAndSyncCloudPreferences(newUserId);
          if (switched) {
            if (isMounted) {
              setRightWorkspace({ type: 'closed' });
              setIsSettingsActive(false);
              setIsSearchActive(false);
              setIsCommandPaletteOpen(false);
              setIsMobileSidebarOpen(false);
            }
            if (typeof window !== 'undefined') {
              window.dispatchEvent(new CustomEvent('paradox:auth-changed'));
            }
          }
          if (isMounted) {
            setActiveAuthUserId(newUserId);
            isReadyRef.current = true;
            setIsIdentityReady(true);
          }
        } catch (err) {
          console.warn('Failed to verify session identity isolation:', err);
          if (isMounted) {
            isReadyRef.current = false;
            setIsIdentityReady(false);
            setActiveAuthUserId(null);
          }
        }
      })().finally(() => {
        inflightIsolationPromise = null;
        inflightTargetUserId = null;
      });

      return inflightIsolationPromise;
    };

    void supabase.auth.getSession().then(({ data: { session } }) => {
      void handleUserSession(session);
    });

    const { data: { subscription } } = supabase.auth.onAuthStateChange((event, session) => {
      if (event === 'SIGNED_OUT' || !session?.user?.id) {
        void handleUserSession(null);
      } else {
        // If already verified for this user and ready, avoid re-running isolation
        if (session.user.id === activeUserIdRef.current && isReadyRef.current) {
          return;
        }
        void handleUserSession(session);
      }
    });

    return () => {
      isMounted = false;
      subscription.unsubscribe();
    };
  }, []);

  // Dismiss search and settings when leaving the chat surface.
  useEffect(() => {
    const isChatSurface = pathname === '/chat' || pathname.startsWith('/chat/');
    
    if (!isChatSurface) {
      // Navigated away from the chat surface — close search and settings
      setIsSearchActive(false);
      setIsSettingsActive(false);
    }
  }, [pathname]);

  // Pre-warm top-level route chunks for instantaneous navigation
  useEffect(() => {
    router.prefetch('/library');
    router.prefetch('/apps');
    router.prefetch('/chat');
  }, [router]);

  // Keyboard shortcut Ctrl+B or Cmd+B to toggle sidebar
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'b') {
        e.preventDefault();
        setIsSidebarCollapsed((prev) => {
          const next = !prev;
          localStorage.setItem('sidebar-collapsed', String(next));
          return next;
        });
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, []);

  // Keyboard shortcut Ctrl+K or Cmd+K to toggle search command palette (desktop only)
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (window.innerWidth < 768) return;

      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();

        // A held shortcut emits repeated keydown events. Treat one physical
        // press as one toggle so the dialog is not rapidly mounted/unmounted.
        if (e.repeat || e.isComposing) return;

        setIsCommandPaletteOpen((prev) => !prev);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, []);

  const routeChatId = useMemo(() => {
    if (!params?.chatId) return null;
    return Array.isArray(params.chatId) ? params.chatId[0] : params.chatId;
  }, [params?.chatId]);

  const [activeChatIdState, setActiveChatIdState] = useState<string | null | undefined>(undefined);

  useEffect(() => {
    setActiveChatIdState(undefined);
  }, [routeChatId]);

  const activeChatId = activeChatIdState !== undefined ? activeChatIdState : routeChatId;

  const handleNewChat = useCallback(() => {
    setIsSearchActive(false);
    setIsSettingsActive(false);
    const path = typeof window !== 'undefined' ? window.location.pathname : pathname;
    if (path === '/chat' || path?.startsWith('/chat/')) {
      window.dispatchEvent(new CustomEvent('paradox:new-chat'));
      return;
    }
    router.push('/chat');
  }, [pathname, router]);

  const handleSelectChat = useCallback((id: string) => {
    setIsSearchActive(false);
    setIsSettingsActive(false);
    const path = typeof window !== 'undefined' ? window.location.pathname : pathname;
    if (path === '/chat' || path?.startsWith('/chat/')) {
      window.dispatchEvent(new CustomEvent('paradox:select-chat', { detail: { chatId: id } }));
      return;
    }
    router.push(`/chat/${id}`);
  }, [pathname, router]);

  const handleActiveChatDeleted = useCallback(() => {
    setIsSearchActive(false);
    setIsSettingsActive(false);
    const path = typeof window !== 'undefined' ? window.location.pathname : pathname;
    if (path === '/chat' || path?.startsWith('/chat/')) {
      window.dispatchEvent(new CustomEvent('paradox:new-chat'));
      return;
    }
    router.replace('/chat');
  }, [pathname, router]);

  const handleCollapseSidebar = useCallback(() => {
    setIsSidebarCollapsed(true);
    localStorage.setItem('sidebar-collapsed', 'true');
  }, []);

  const handleSearchClick = useCallback(() => {
    if (pathname !== '/chat' && !pathname.startsWith('/chat/')) {
      router.push('/chat');
    }
    setIsSearchActive(prev => !prev);
    setIsSettingsActive(false);
  }, [pathname, router]);

  const handleLibraryClick = useCallback(() => {
    setIsSettingsActive(false);
    router.push('/library');
  }, [router]);

  const handleSettingsClick = useCallback(() => {
    setIsSettingsActive(prev => !prev);
  }, []);

  const handleIntegrationsClick = useCallback(() => {
    setIsSettingsActive(false);
    router.push('/apps');
  }, [router]);

  const closeWorkspace = useCallback(() => {
    setRightWorkspace({ type: 'closed' });
  }, []);

  const openArtifactLibrary = useCallback((chatId: string) => {
    setRightWorkspace({ type: 'artifact-library', chatId });
  }, []);

  const toggleArtifactLibrary = useCallback((chatId: string) => {
    setRightWorkspace(current => (
      current.type === 'artifact-library' && current.chatId === chatId
        ? { type: 'closed' }
        : { type: 'artifact-library', chatId }
    ));
  }, []);

  const openArtifact = useCallback((
    artifactId: string,
    options?: { returnLibraryChatId?: string },
  ) => {
    setRightWorkspace({
      type: 'artifact',
      artifactId,
      returnLibraryChatId: options?.returnLibraryChatId,
    });
  }, []);

  const openSources = useCallback((
    sources: AnswerSource[],
    options?: {
      context?: 'answer' | 'search';
      returnArtifactId?: string;
      returnArtifactLibraryChatId?: string;
    },
  ) => {
    setRightWorkspace({
      type: 'sources',
      sources,
      context: options?.context,
      returnArtifactId: options?.returnArtifactId,
      returnArtifactLibraryChatId: options?.returnArtifactLibraryChatId,
    });
  }, []);

  const toggleSources = useCallback((
    sources: AnswerSource[],
    context: 'answer' | 'search' = 'answer',
  ) => {
    setRightWorkspace(current => {
      const isSameSet = current.type === 'sources'
        && (current.context ?? 'answer') === context
        && current.sources.length === sources.length
        && current.sources.every((source, index) => source.url === sources[index]?.url);
      return isSameSet ? { type: 'closed' } : { type: 'sources', sources, context };
    });
  }, []);

  const closeSources = useCallback(() => {
    setRightWorkspace(current => {
      if (current.type === 'sources' && current.returnArtifactId) {
        return {
          type: 'artifact',
          artifactId: current.returnArtifactId,
          returnLibraryChatId: current.returnArtifactLibraryChatId,
        };
      }
      return { type: 'closed' };
    });
  }, []);

  useEffect(() => {
    setRightWorkspace({ type: 'closed' });
  }, [pathname]);

  useEffect(() => {
    const handleActiveChatChanged = (e: Event) => {
      const detail = (e as CustomEvent<{ chatId?: string | null }>).detail;
      setActiveChatIdState(detail?.chatId ?? null);
      setRightWorkspace({ type: 'closed' });
    };
    window.addEventListener('paradox:active-chat-changed', handleActiveChatChanged);
    return () => {
      window.removeEventListener('paradox:active-chat-changed', handleActiveChatChanged);
    };
  }, []);

  const handleOpenSettingsFromCommandPalette = useCallback(() => {
    setIsMobileSidebarOpen(false);
    setIsSettingsActive(true);
  }, []);

  const handleNavigateFromCommandPalette = useCallback((href: string) => {
    setIsSettingsActive(false);
    setIsMobileSidebarOpen(false);
    if (href === '/chat' || href.startsWith('/chat/')) {
      setIsSearchActive(false);
    }
    router.push(href);
  }, [router]);

  const sidebarContextValue = useMemo(() => ({
    isSidebarCollapsed,
    setIsSidebarCollapsed,
    isMobileSidebarOpen,
    setIsMobileSidebarOpen,
    isSearchActive,
    setIsSearchActive,
    isSettingsActive,
    setIsSettingsActive,
  }), [
    isSidebarCollapsed,
    isMobileSidebarOpen,
    isSearchActive,
    isSettingsActive,
  ]);

  const isLibraryActive = pathname === '/library';
  const rightWorkspaceContextValue = useMemo(() => ({
    state: rightWorkspace,
    openArtifactLibrary,
    toggleArtifactLibrary,
    openArtifact,
    openSources,
    toggleSources,
    closeWorkspace,
    closeSources,
  }), [
    rightWorkspace,
    openArtifactLibrary,
    toggleArtifactLibrary,
    openArtifact,
    openSources,
    toggleSources,
    closeWorkspace,
    closeSources,
  ]);
  const rightWorkspaceActionsValue = useMemo(() => ({
    openArtifactLibrary,
    toggleArtifactLibrary,
    openArtifact,
    openSources,
    toggleSources,
    closeWorkspace,
    closeSources,
  }), [
    openArtifactLibrary,
    toggleArtifactLibrary,
    openArtifact,
    openSources,
    toggleSources,
    closeWorkspace,
    closeSources,
  ]);
  const rightWorkspaceWidth = isMobile ? '0px' : getRightWorkspaceWidth(rightWorkspace);

  if (!isIdentityReady || !activeAuthUserId) {
    return (
      <div className="flex h-dvh w-screen overflow-hidden bg-background" />
    );
  }

  return (
    <div key={activeAuthUserId} className="contents">
      <ChatModesProvider>
      <SidebarContext.Provider value={sidebarContextValue}>
        <RightWorkspaceProvider value={rightWorkspaceContextValue}>
        <RightWorkspaceActionsProvider value={rightWorkspaceActionsValue}>
        <div className="flex h-dvh w-screen overflow-hidden bg-background">
          <Sidebar
            activeChatId={activeChatId}
            onSelectChat={handleSelectChat}
            onNewChat={handleNewChat}
            onActiveChatDeleted={handleActiveChatDeleted}
            onCollapse={handleCollapseSidebar}
            isSearchActive={isSearchActive}
            onSearchClick={handleSearchClick}
            isLibraryActive={isLibraryActive}
            onLibraryClick={handleLibraryClick}
            isSettingsActive={isSettingsActive}
            onSettingsClick={handleSettingsClick}
            isIntegrationsActive={pathname === '/apps'}
            onIntegrationsClick={handleIntegrationsClick}
            className={cn(
              "fixed top-0 bottom-0 left-0 z-50 h-dvh hidden md:flex",
              mounted && "transition-[transform,box-shadow] motion-layout-transition motion-reduce:transition-none",
              isSidebarCollapsed ? "-translate-x-full shadow-none" : "translate-x-0 shadow-2xl shadow-black/5 dark:shadow-black/20"
            )}
          />
          <div
            className={cn(
              "min-w-0 flex-1 flex flex-col h-full relative overflow-hidden",
              mounted && "transition-[padding-left] motion-layout-transition motion-reduce:transition-none",
              isSidebarCollapsed ? "md:pl-0" : "md:pl-[270px]"
            )}
            style={{
              "--sources-panel-width": rightWorkspaceWidth,
            } as React.CSSProperties}
            data-chat-viewport
          >
            <main className="flex flex-col h-full bg-background relative overflow-hidden">
              <LayoutGroup id="chat-layout-group">
                {children}
              </LayoutGroup>
            </main>
          </div>
          <DesktopRightWorkspace />
        </div>
        <CommandPalette
          isOpen={isCommandPaletteOpen}
          onClose={() => setIsCommandPaletteOpen(false)}
          onOpenSettings={handleOpenSettingsFromCommandPalette}
          onNavigate={handleNavigateFromCommandPalette}
        />
        {!(isMobileSidebarOpen && isSettingsActive) && (
          <SettingsModal
            isOpen={isSettingsActive}
            onClose={() => setIsSettingsActive(false)}
          />
        )}
        <MobileArtifactWorkspace />
        <MobileArtifactLibrary activeChatId={activeChatId} />
        </RightWorkspaceActionsProvider>
        </RightWorkspaceProvider>
      </SidebarContext.Provider>
      </ChatModesProvider>
    </div>
  );
}

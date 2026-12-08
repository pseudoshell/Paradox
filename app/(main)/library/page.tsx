"use client";

import { useEffect, useState } from 'react';
import { DEFAULT_MODEL_ID } from '@/lib/models';
import { ChatHeader } from '@/components/chat/ChatHeader';
import { LibraryPageContent } from '@/components/chat/LibraryPageContent';
import { useRouter } from 'next/navigation';
import { useSidebarContext } from '@/components/chat/SidebarContext';

export default function LibraryPage() {
  const router = useRouter();
  const {
    isSidebarCollapsed,
    setIsSidebarCollapsed,
    isMobileSidebarOpen,
    setIsMobileSidebarOpen,
  } = useSidebarContext();
  const [mounted, setMounted] = useState(false);

  useEffect(() => {
    setMounted(true);
  }, []);

  const handleNewChat = () => {
    router.push('/chat');
  };

  return (
    <>
      <ChatHeader
        isSidebarCollapsed={isSidebarCollapsed}
        setIsSidebarCollapsed={setIsSidebarCollapsed}
        isMobileSidebarOpen={isMobileSidebarOpen}
        setIsMobileSidebarOpen={setIsMobileSidebarOpen}
        activeChatId={null}
        onSelectChat={(id) => {
          router.push(`/chat/${id}`);
        }}
        onNewChat={handleNewChat}
        isLibraryPageActive={true}
        setIsLibraryPageActive={() => {}}
        selectedModelId={DEFAULT_MODEL_ID}
        setSelectedModelId={() => {}}
        isLoading={false}
        mounted={mounted}
        hideModelSelector={true}
      />

      <div
        tabIndex={-1}
        className="chat-scrollbar flex h-full min-h-0 w-full flex-1 flex-col overflow-y-auto pb-24 pt-24 outline-none"
      >
        <div className="mx-auto w-full max-w-4xl px-6 md:px-8">
          <div className="mb-8">
            <h1 className="mb-1.5 text-[22px] font-semibold text-zinc-900 dark:text-zinc-100">
              Library
            </h1>
            <p className="max-w-2xl text-sm font-normal leading-normal text-zinc-500 dark:text-zinc-400">
              Browse and download files uploaded across all your conversation histories.
            </p>
          </div>
          <LibraryPageContent
            onSelectChat={(id) => {
              router.push(`/chat/${id}`);
            }}
          />
        </div>
      </div>
    </>
  );
}

"use client";

import { useMemo, useState } from 'react';
import { useCustomToast } from '@/components/ui/custom-toast';
import { deleteCloudChat, renameCloudChat } from '@/lib/chats/client';
import { cleanChatTitle } from '@/lib/chats/title-utils';
import type { SidebarChatSession } from './types';

export function useSidebarChatManagement({
  activeChatId,
  chats,
  onActiveChatDeleted,
  onLocalDelete,
  onLocalRename,
}: {
  activeChatId: string | null;
  chats: SidebarChatSession[] | undefined;
  onActiveChatDeleted: () => void;
  onLocalDelete?: (id: string) => void;
  onLocalRename?: (id: string, title: string) => void;
}) {
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editTitle, setEditTitle] = useState('');
  const [deleteTargetId, setDeleteTargetId] = useState<string | null>(null);
  const [shareTargetId, setShareTargetId] = useState<string | null>(null);
  const { showToast } = useCustomToast();

  const deleteTargetTitle = useMemo(() => {
    if (!deleteTargetId || !chats) return '';
    const raw = chats.find((chat) => chat.id === deleteTargetId)?.title ?? '';
    return cleanChatTitle(raw, raw);
  }, [deleteTargetId, chats]);

  const startRename = (id: string, currentTitle: string) => {
    setEditingId(id);
    setEditTitle(currentTitle);
  };

  const requestDelete = (id: string) => {
    setDeleteTargetId(id);
  };

  const startShare = (id: string) => {
    setShareTargetId(id);
  };

  const confirmDelete = async () => {
    if (!deleteTargetId) return;
    const targetId = deleteTargetId;
    setDeleteTargetId(null);

    // Optimistic removal
    onLocalDelete?.(targetId);

    try {
      await deleteCloudChat(targetId);
      showToast({
        message: 'Conversation deleted',
        mode: 'capsule',
        type: 'success',
      });
      if (activeChatId === targetId) {
        onActiveChatDeleted();
      }
    } catch {
      showToast({
        message: 'Failed to delete conversation',
        mode: 'capsule',
        type: 'error',
      });
    }
  };

  const confirmRename = async (newTitle: string) => {
    if (!editingId || !newTitle.trim()) return;
    const targetId = editingId;
    const trimmedTitle = newTitle.trim();
    setEditingId(null);

    // Optimistic rename
    onLocalRename?.(targetId, trimmedTitle);

    try {
      await renameCloudChat(targetId, trimmedTitle);
      showToast({
        message: 'Conversation renamed',
        mode: 'capsule',
        type: 'success',
      });
    } catch {
      showToast({
        message: 'Failed to rename conversation',
        mode: 'capsule',
        type: 'error',
      });
    }
  };

  return {
    closeDelete: () => setDeleteTargetId(null),
    closeRename: () => setEditingId(null),
    closeShare: () => setShareTargetId(null),
    confirmDelete,
    confirmRename,
    deleteTargetId,
    deleteTargetTitle,
    editingId,
    editTitle,
    requestDelete,
    shareTargetId,
    startRename,
    startShare,
  };
}

export type SidebarChatManagementController = ReturnType<
  typeof useSidebarChatManagement
>;

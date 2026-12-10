"use client";

import { DeleteConfirmModal } from '@/components/chat/DeleteConfirmModal';
import { RenameConfirmModal } from '@/components/chat/RenameConfirmModal';
import { ShareChatDialog } from '@/components/chat/share/ShareChatDialog';
import type { SidebarChatManagementController } from './use-sidebar-chat-management';

export function SidebarChatDialogs({
  management,
}: {
  management: SidebarChatManagementController;
}) {
  return (
    <>
      <DeleteConfirmModal
        isOpen={management.deleteTargetId !== null}
        onClose={management.closeDelete}
        onConfirm={management.confirmDelete}
        entryTitle={management.deleteTargetTitle}
      />

      <RenameConfirmModal
        isOpen={management.editingId !== null}
        onClose={management.closeRename}
        onConfirm={management.confirmRename}
        currentTitle={management.editTitle}
      />

      <ShareChatDialog
        key={management.shareTargetId ?? 'none'}
        chatId={management.shareTargetId}
        isOpen={management.shareTargetId !== null}
        onClose={management.closeShare}
      />
    </>
  );
}

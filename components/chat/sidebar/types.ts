export interface SidebarChatSession {
  createdAt: string | number;
  id: string;
  mode?: string;
  modelId?: string;
  parentChatId?: string | null;
  title: string;
  updatedAt?: string | number;
}

export interface SidebarProps {
  activeChatId: string | null;
  className?: string;
  isIntegrationsActive?: boolean;
  isLibraryActive?: boolean;
  isSearchActive?: boolean;
  isSettingsActive?: boolean;
  isIncognito?: boolean;
  onActiveChatDeleted?: () => void;
  onCollapse?: () => void;
  onIntegrationsClick?: () => void;
  onLibraryClick?: () => void;
  onNewChat: () => void;
  onSearchClick?: () => void;
  onSelectChat: (chatId: string) => void;
  onSettingsClick?: () => void;
  onToggleIncognito?: () => void;
}

export interface GroupedChats {
  Earlier: SidebarChatSession[];
  Today: SidebarChatSession[];
  Yesterday: SidebarChatSession[];
}

'use client';

import { useState } from 'react';
import { ConnectorsGrid } from './ConnectorsGrid';
import { CustomConnectorDialog } from './CustomConnectorDialog';
import { IntegrationsToolbar } from './IntegrationsToolbar';
import { SkillDetailDialog } from './SkillDetailDialog';
import { SkillsGrid } from './SkillsGrid';
import { TemplateConnectorDialog } from './TemplateConnectorDialog';
import { useIntegrationActions } from './use-integration-actions';
import { useIntegrationsViewModel } from './use-integrations-view-model';

export { PROVIDER_LOGOS } from './provider-catalog';

export function IntegrationsTab() {
  const view = useIntegrationsViewModel();
  const actions = useIntegrationActions({ integrations: view.integrations });
  const [customDialogOpen, setCustomDialogOpen] = useState(false);
  const activeConnection = view.activeTemplate
    ? view.integrations.find(integration => integration.catalogId === view.activeTemplate?.id)
    : undefined;

  return (
    <div className="flex h-full min-h-0 flex-col space-y-5 font-sans text-foreground">
      <IntegrationsToolbar
        activeTab={view.activeSubTab}
        setActiveTab={view.setActiveSubTab}
        searchQuery={view.searchQuery}
        setSearchQuery={view.setSearchQuery}
        onNewConnector={view.activeSubTab === 'connectors'
          ? () => setCustomDialogOpen(true)
          : undefined}
      />
      <div className="no-scrollbar flex-1 overflow-y-auto pb-4 pr-0.5">
        {view.error ? (
          <div role="alert" className="rounded-xl border border-red-500/20 bg-red-500/[0.06] p-4 text-xs text-red-700 dark:text-red-300">
            <p>{view.error}</p>
            <button type="button" onClick={() => void view.reload()} className="mt-2 font-medium underline underline-offset-2">
              Try again
            </button>
          </div>
        ) : view.loading ? (
          <div className="grid grid-cols-1 gap-2 md:grid-cols-2" aria-label="Loading connectors">
            {Array.from({ length: 6 }, (_, index) => (
              <div key={index} className="h-[70px] animate-pulse rounded-2xl bg-zinc-100 dark:bg-white/[0.04]" />
            ))}
          </div>
        ) : view.activeSubTab === 'skills' ? (
          <SkillsGrid
            tools={view.filteredTools}
            onSelect={view.setSelectedSkill}
            isLoadingTools={view.isHydratingTools}
          />
        ) : (
          <ConnectorsGrid
            integrations={view.integrations}
            templates={view.filteredTemplates}
            customConnectors={view.customConnectors}
            onOpenTemplate={view.openTemplate}
            customTemplate={view.customTemplate}
          />
        )}
      </div>
      <TemplateConnectorDialog
        template={view.activeTemplate}
        connection={activeConnection}
        isSyncing={Boolean(activeConnection && actions.isSyncing[activeConnection.id])}
        isDisconnecting={Boolean(
          activeConnection && actions.isDisconnecting[activeConnection.id]
        )}
        isCheckingHealth={Boolean(
          activeConnection && actions.isCheckingHealth[activeConnection.id]
        )}
        showAllTools={view.showAllTools}
        setShowAllTools={view.setShowAllTools}
        onClose={() => view.setActiveTemplate(null)}
        onSync={actions.syncTools}
        onDisconnect={actions.disconnect}
        onHealthCheck={actions.checkHealth}
        onConnect={template => actions.handleConnectOAuth(template.id, template.type)}
      />
      <CustomConnectorDialog
        open={customDialogOpen}
        onClose={() => setCustomDialogOpen(false)}
        onRegister={actions.registerCustom}
      />
      <SkillDetailDialog skill={view.selectedSkill} onClose={() => view.setSelectedSkill(null)} />
    </div>
  );
}

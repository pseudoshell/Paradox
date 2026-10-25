'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { Puzzle } from 'lucide-react';
import type { MCPIntegration } from '@/lib/connectors/ui-types';

import {
  PROVIDER_CATEGORIES,
  PROVIDER_TEMPLATES,
  type ProviderTemplate,
} from './provider-catalog';
import { useCloudConnectors } from '@/hooks/use-cloud-connectors';

export interface IntegrationToolView {
  name: string;
  namespacedName: string;
  description: string;
  inputSchema: Record<string, any>;
  integrationName: string;
  integrationId: string;
}

export function useIntegrationsViewModel() {
  const cloud = useCloudConnectors();
  const { catalog, integrations, loadTools } = cloud;
  const [activeSubTab, setActiveSubTab] = useState<'skills' | 'connectors'>('connectors');
  const [searchQuery, setSearchQuery] = useState('');
  const [activeTemplate, setActiveTemplate] = useState<ProviderTemplate | null>(null);
  const [showAllTools, setShowAllTools] = useState(false);
  const [selectedSkill, setSelectedSkill] = useState<IntegrationToolView | null>(null);

  const enabledCatalog = useMemo(
    () => new Map(catalog.filter(item => item.enabled).map(item => [item.id, item])),
    [catalog],
  );
  const templates = useMemo(() => PROVIDER_TEMPLATES
    .filter(template => enabledCatalog.has(template.id))
    .map(template => {
      const catalogItem = enabledCatalog.get(template.id);
      const authType = catalogItem?.authType === 'api-key'
        ? 'apiKey'
        : (catalogItem?.authType ?? template.type);
      return {
        ...template,
        url: catalogItem?.defaultEndpointUrl ?? template.url,
        type: authType,
      };
    }), [enabledCatalog]);
  const customCatalog = useMemo(
    () => catalog.filter(item => item.enabled && item.category === 'custom'),
    [catalog],
  );
  const customTemplate = (
    integration: MCPIntegration & { catalogId: string },
  ): ProviderTemplate => {
    const catalog = customCatalog.find(item => item.id === integration.catalogId);
    return {
      category: 'custom',
      desc: catalog?.description ?? 'Workspace-owned custom MCP connector.',
      icon: Puzzle,
      id: integration.catalogId,
      name: catalog?.displayName ?? integration.name,
      type: catalog?.authType ?? integration.authType,
      url: integration.url,
    };
  };

  useEffect(() => {
    if (!activeTemplate) return;
    const installation = integrations.find(
      item => item.catalogId === activeTemplate.id,
    );
    if (
      !installation
      || installation.status !== 'connected'
      || installation.toolReadiness !== 'idle'
    ) return;
    void loadTools(installation.id).catch(() => {
      // Readiness handled by store
    });
  }, [activeTemplate, integrations, loadTools]);

  useEffect(() => {
    const restoreProvider = sessionStorage.getItem('settings-restore-provider');
    if (!restoreProvider) return;
    const template = templates.find(item => item.id === restoreProvider);
    if (template) setActiveTemplate(template);
    sessionStorage.removeItem('settings-restore-provider');
  }, [templates]);

  const filteredData = useMemo(() => {
    const query = searchQuery.toLowerCase();
    const filteredTemplates = templates.filter(template => {
      const category = PROVIDER_CATEGORIES.find(item => item.id === template.category)?.label ?? '';
      return template.name.toLowerCase().includes(query)
        || template.desc.toLowerCase().includes(query)
        || category.toLowerCase().includes(query);
    });
    const allTools: IntegrationToolView[] = integrations.flatMap(integration =>
      integration.cachedTools.map(tool => ({
        ...tool,
        integrationId: integration.id,
        integrationName: integration.name,
        namespacedName: tool.namespacedName ?? `${integration.id}_${tool.name}`,
      })));

    const filteredTools = allTools.filter(tool =>
      tool.name.toLowerCase().includes(query)
      || tool.description.toLowerCase().includes(query)
      || tool.integrationName.toLowerCase().includes(query));
    const customConnectors = integrations.filter(integration => {
      const catalog = customCatalog.find(item => item.id === integration.catalogId);
      return catalog?.displayName.toLowerCase().includes(query)
        || catalog?.description.toLowerCase().includes(query)
        || integration.url.toLowerCase().includes(query);
    });
    return { customConnectors, filteredTemplates, filteredTools };
  }, [customCatalog, integrations, searchQuery, templates]);

  const isHydratingTools = useMemo(() => {
    return integrations.some(
      item => item.isEnabled && (item.toolReadiness === 'loading' || item.toolReadiness === 'idle'),
    );
  }, [integrations]);

  return {
    ...cloud,
    activeSubTab,
    setActiveSubTab,
    searchQuery,
    setSearchQuery,
    activeTemplate,
    setActiveTemplate,
    showAllTools,
    setShowAllTools,
    selectedSkill,
    setSelectedSkill,
    isHydratingTools,
    openTemplate: (template: ProviderTemplate) => {
      setActiveTemplate(template);
      setShowAllTools(false);
    },
    customTemplate,
    ...filteredData,
  };
}

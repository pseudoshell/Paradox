"use client";

import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { useTheme } from 'next-themes';
import { MODELS_REGISTRY } from '@/lib/models';
import { useIsMobile } from '@/hooks/use-mobile';
import { useCustomToast } from '@/components/ui/custom-toast';
import { DISPLAY_BRANDS, getLogicalBrand } from './model-branding';
import { warmModelSelectorLogoCache } from './model-logo-cache';
import type { GroupedModels, ModelDropdownPosition, ModelSelectorAlign } from './types';

export function useModelSelectorController({
  selectedModelId,
  align,
}: {
  selectedModelId: string;
  align: ModelSelectorAlign;
}) {
  const [isOpen, setIsOpen] = useState(false);
  const [shouldRender, setShouldRender] = useState(false);
  const [desktopPosition, setDesktopPosition] = useState<ModelDropdownPosition | null>(null);
  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const [searchQuery, setSearchQuery] = useState('');
  const [hoveredModelId, setHoveredModelId] = useState<string | null>(selectedModelId);
  const [copied, setCopied] = useState(false);
  const [selectedBrand, setSelectedBrand] = useState<string | null>(null);
  const [mounted, setMounted] = useState(false);
  const { showToast } = useCustomToast();
  const { resolvedTheme } = useTheme();
  const isMobile = useIsMobile();

  const warmLogos = useCallback(() => {
    if (!resolvedTheme) return;
    void warmModelSelectorLogoCache(MODELS_REGISTRY, resolvedTheme === 'dark');
  }, [resolvedTheme]);

  const openDropdown = () => {
    warmLogos();
    setShouldRender(true);
    setIsOpen(true);
  };

  const closeDropdown = () => {
    setIsOpen(false);
  };

  const finishClose = () => setShouldRender(false);

  const toggleDropdown = () => {
    if (isOpen) {
      closeDropdown();
    } else {
      openDropdown();
    }
  };

  useEffect(() => {
    setMounted(true);
  }, []);

  useEffect(() => {
    if (!mounted || !resolvedTheme) return;

    let cancelled = false;
    const warm = () => {
      if (!cancelled) warmLogos();
    };
    const idleWindow = window as Window & {
      requestIdleCallback?: (
        callback: IdleRequestCallback,
        options?: IdleRequestOptions,
      ) => number;
      cancelIdleCallback?: (handle: number) => void;
    };

    if (idleWindow.requestIdleCallback) {
      const idleId = idleWindow.requestIdleCallback(warm, { timeout: 1000 });
      return () => {
        cancelled = true;
        idleWindow.cancelIdleCallback?.(idleId);
      };
    }

    const timeoutId = window.setTimeout(warm, 0);
    return () => {
      cancelled = true;
      window.clearTimeout(timeoutId);
    };
  }, [mounted, resolvedTheme, warmLogos]);

  useLayoutEffect(() => {
    if (!shouldRender || isMobile || !triggerRef.current) {
      setDesktopPosition(null);
      return;
    }

    // Preserve the last measured geometry while the exit animation runs.
    // The newly selected model can resize the trigger pill; re-centering the
    // still-mounted portal against that new width causes a one-frame jump.
    if (!isOpen) return;

    const trigger = triggerRef.current;
    const viewport = trigger.closest<HTMLElement>('[data-chat-viewport]');
    if (!viewport) return;

    const updatePosition = () => {
      const triggerRect = trigger.getBoundingClientRect();
      const viewportRect = viewport.getBoundingClientRect();
      const viewportStyles = window.getComputedStyle(viewport);
      const contentLeft = viewportRect.left + (Number.parseFloat(viewportStyles.paddingLeft) || 0);
      const contentRight = viewportRect.right - (Number.parseFloat(viewportStyles.paddingRight) || 0);
      const margin = 16;
      const availableWidth = Math.max(0, contentRight - contentLeft - margin * 2);
      const width = Math.min(680, availableWidth);
      const desiredLeft = triggerRect.left + triggerRect.width / 2 - width / 2;
      const left = Math.min(
        Math.max(desiredLeft, contentLeft + margin),
        contentRight - margin - width
      );

      setDesktopPosition({
        left,
        top: align === 'top' ? triggerRect.bottom + 8 : triggerRect.top - 458,
        width,
      });
    };

    updatePosition();
    const observer = new ResizeObserver(updatePosition);
    observer.observe(viewport);
    observer.observe(trigger);
    window.addEventListener('resize', updatePosition);

    return () => {
      observer.disconnect();
      window.removeEventListener('resize', updatePosition);
    };
  }, [align, isMobile, isOpen, shouldRender]);

  useEffect(() => {
    if (isOpen) {
      setHoveredModelId(selectedModelId);
      setSelectedBrand(null);
    }
  }, [isOpen, selectedModelId]);

  useEffect(() => {
    const handleOutsideClick = (event: MouseEvent) => {
      const target = event.target as HTMLElement;
      if (!target.isConnected) return;
      if (isOpen && !target.closest('.model-selector-container') && !target.closest('.model-dropdown-portal')) {
        closeDropdown();
      }
    };

    document.addEventListener('click', handleOutsideClick);
    return () => document.removeEventListener('click', handleOutsideClick);
  }, [isOpen]);

  const activeModel = useMemo(
    () => MODELS_REGISTRY.find(model => model.id === selectedModelId) || MODELS_REGISTRY[0],
    [selectedModelId]
  );
  const filteredModels = useMemo(() => {
    const query = searchQuery.toLowerCase();
    return MODELS_REGISTRY.filter(model => (
      model.name.toLowerCase().includes(query) || model.description.toLowerCase().includes(query)
    ));
  }, [searchQuery]);
  const groupedModels = useMemo(() => {
    return filteredModels.reduce<GroupedModels>((groups, model) => {
      const brand = getLogicalBrand(model.id, model.provider);
      (groups[brand] ||= []).push(model);
      return groups;
    }, {});
  }, [filteredModels]);
  // Which brands own a model at all. The search box must not deaden a chip:
  // a brand with models but none matching the query is still a choice.
  const brandsWithModels = useMemo(() => {
    const owned = new Set<string>();
    for (const model of MODELS_REGISTRY) owned.add(getLogicalBrand(model.id, model.provider));
    return owned;
  }, []);
  const activeBrands = useMemo(() => {
    // A brand only filters when it actually holds a model. Selecting one that
    // does not — a provider we dropped, a search that emptied the list — must
    // never strand the reader on "No models found".
    const available = DISPLAY_BRANDS.filter(brand => groupedModels[brand]?.length > 0);
    if (selectedBrand) {
      const selected = available.filter(brand => brand === selectedBrand);
      if (selected.length > 0) return selected;
    }
    return available;
  }, [selectedBrand, groupedModels]);
  const hoveredModel = useMemo(
    () => MODELS_REGISTRY.find(model => model.id === (hoveredModelId || selectedModelId)) || MODELS_REGISTRY[0],
    [hoveredModelId, selectedModelId]
  );

  const copyModelId = (event: React.MouseEvent, modelId: string) => {
    event.stopPropagation();
    navigator.clipboard.writeText(modelId);
    setCopied(true);
    showToast({
      message: 'Model ID copied to clipboard',
      type: 'success',
      mode: 'capsule',
    });
    setTimeout(() => setCopied(false), 2000);
  };

  return {
    isOpen,
    shouldRender,
    desktopPosition,
    triggerRef,
    searchQuery,
    setSearchQuery,
    hoveredModelId,
    setHoveredModelId,
    copied,
    selectedBrand,
    brandsWithModels,
    setSelectedBrand,
    mounted,
    isMobile,
    activeModel,
    groupedModels,
    activeBrands,
    hoveredModel,
    closeDropdown,
    finishClose,
    toggleDropdown,
    copyModelId,
  };
}

export type ModelSelectorController = ReturnType<typeof useModelSelectorController>;

"use client";

import { createPortal } from 'react-dom';
import { AnimatePresence } from 'framer-motion';
import { ModelSelectorDropdown } from './model-selector/ModelSelectorDropdown';
import { ModelSelectorTrigger } from './model-selector/ModelSelectorTrigger';
import { useModelSelectorController } from './model-selector/use-model-selector-controller';
import type { ModelSelectorAlign, ModelSelectorProps } from './model-selector/types';

export const ModelSelector = ({
  selectedModelId,
  onSelectModel,
  isLoading,
  minimal = false,
  align = 'bottom',
}: ModelSelectorProps) => {
  const controller = useModelSelectorController({ selectedModelId, align });
  const dropdown = (
    <AnimatePresence onExitComplete={controller.finishClose}>
      {controller.isOpen && (
        <ModelSelectorDropdown
          key="model-selector-dropdown"
          controller={controller}
          align={align}
          selectedModelId={selectedModelId}
          onSelectModel={onSelectModel}
        />
      )}
    </AnimatePresence>
  );

  return (
    <div className="relative model-selector-container animate-fade-in">
      <ModelSelectorTrigger
        triggerRef={controller.triggerRef}
        activeModel={controller.activeModel}
        isOpen={controller.isOpen}
        isLoading={isLoading}
        minimal={minimal}
        onToggle={controller.toggleDropdown}
      />
      {controller.shouldRender && (
        controller.mounted
          ? createPortal(dropdown, document.body)
          : dropdown
      )}
    </div>
  );
};

"use client";

import { useRef } from 'react';
import { Dialog, DialogDescription, DialogTitle } from '@/components/ui/dialog';
import { ModalCloseButton } from '@/components/ui/modal-close-button';
import { formatToolName } from './integration-utils';
import {
  IntegrationDialogContent,
  integrationDialogPanelClass,
} from './IntegrationDialogContent';
import type { IntegrationToolView } from './use-integrations-view-model';

export function SkillDetailDialog({ skill, onClose }: { skill: IntegrationToolView | null; onClose: () => void }) {
  const retainedSkill = useRef(skill);
  if (skill) retainedSkill.current = skill;
  const renderedSkill = skill ?? retainedSkill.current;

  return (
    <Dialog open={Boolean(skill)} onOpenChange={open => { if (!open) onClose(); }}>
      <IntegrationDialogContent className={integrationDialogPanelClass}>
        <div className="flex items-start justify-between gap-4 px-7 pb-5 pt-7 text-left">
          <div className="min-w-0 pt-0.5">
            <DialogTitle className="break-words pr-2 text-lg font-semibold leading-snug tracking-tight text-zinc-900 dark:text-zinc-100">
              {renderedSkill ? formatToolName(renderedSkill.name) : ''}
            </DialogTitle>
            <DialogDescription className="mt-0.5 text-xs text-zinc-500 dark:text-zinc-400">
              {renderedSkill?.integrationName}
            </DialogDescription>
          </div>
          <ModalCloseButton onClick={onClose} aria-label="Close tool details" iconSize={15} />
        </div>
        <div className="max-h-[58vh] overflow-y-auto px-7 pb-7 text-left no-scrollbar">
          <div className="space-y-2">
            <h3 className="text-xs font-medium leading-5 tracking-normal text-zinc-700 dark:text-zinc-300">What this tool does</h3>
            <p className="text-sm font-normal leading-6 tracking-normal text-zinc-600 dark:text-zinc-300">
              {renderedSkill?.description}
            </p>
          </div>
          {renderedSkill?.inputSchema && Object.keys(renderedSkill.inputSchema.properties || {}).length > 0 && (
            <div className="mt-5 space-y-2.5">
              <h3 className="text-xs font-medium leading-5 tracking-normal text-zinc-700 dark:text-zinc-300">Input parameters</h3>
              <div className="overflow-x-auto rounded-2xl bg-zinc-100/60 p-4 font-mono text-xs text-zinc-700 dark:bg-white/[0.025] dark:text-zinc-300">
                <pre className="whitespace-pre-wrap leading-relaxed font-mono">{JSON.stringify(renderedSkill.inputSchema.properties, null, 2)}</pre>
              </div>
            </div>
          )}
          <div className="mt-6 flex items-center gap-2.5">
            <span className="text-xs font-medium text-zinc-500 dark:text-zinc-400">Tool ID</span>
            <code className="min-w-0 truncate rounded-full bg-zinc-100 px-3 py-1 font-mono text-xs text-zinc-700 dark:bg-white/[0.06] dark:text-zinc-300">
              {renderedSkill?.name}
            </code>
          </div>
        </div>
      </IntegrationDialogContent>
    </Dialog>
  );
}

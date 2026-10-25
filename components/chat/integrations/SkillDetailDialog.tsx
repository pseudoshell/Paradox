"use client";

import { useRef } from 'react';
import { X } from 'lucide-react';
import { Dialog, DialogDescription, DialogTitle } from '@/components/ui/dialog';
import { FloatingIconButton } from '@/components/ui/floating-icon-button';
import { formatToolName } from './integration-utils';
import { IntegrationDialogContent } from './IntegrationDialogContent';
import type { IntegrationToolView } from './use-integrations-view-model';

export function SkillDetailDialog({ skill, onClose }: { skill: IntegrationToolView | null; onClose: () => void }) {
  const retainedSkill = useRef(skill);
  if (skill) retainedSkill.current = skill;
  const renderedSkill = skill ?? retainedSkill.current;

  return (
    <Dialog open={Boolean(skill)} onOpenChange={open => { if (!open) onClose(); }}>
      <IntegrationDialogContent className="w-[92%] max-w-lg overflow-hidden rounded-[26px] border border-zinc-200/80 bg-white p-0 text-foreground shadow-[0_24px_80px_rgba(0,0,0,0.22)] focus:outline-none focus-visible:outline-none dark:border-white/[0.09] dark:bg-[hsl(var(--surface-panel))] dark:shadow-[0_28px_90px_rgba(0,0,0,0.55)]">
        <div className="flex items-start justify-between gap-4 px-7 pb-5 pt-7 text-left">
          <div className="min-w-0 pt-0.5">
            <DialogTitle className="break-words pr-2 text-lg font-semibold leading-snug tracking-tight text-zinc-900 dark:text-zinc-100">
              {renderedSkill ? formatToolName(renderedSkill.name) : ''}
            </DialogTitle>
            <DialogDescription className="mt-0.5 text-xs text-zinc-500 dark:text-zinc-400">
              {renderedSkill?.integrationName}
            </DialogDescription>
          </div>
          <FloatingIconButton
            onClick={onClose}
            aria-label="Close tool details"
            className="h-8 w-8 outline-none focus-visible:ring-2 focus-visible:ring-foreground/15"
          >
            <X className="h-3.5 w-3.5" />
          </FloatingIconButton>
        </div>
        <div className="max-h-[58vh] overflow-y-auto px-7 pb-7 text-left no-scrollbar">
          <div className="space-y-2 border-t border-zinc-200/60 pt-5 dark:border-white/[0.07]">
            <h3 className="text-xs font-medium leading-5 tracking-normal text-zinc-700 dark:text-zinc-300">What this tool does</h3>
            <p className="text-sm font-normal leading-6 tracking-normal text-zinc-600 dark:text-zinc-300">
              {renderedSkill?.description}
            </p>
          </div>
          {renderedSkill?.inputSchema && Object.keys(renderedSkill.inputSchema.properties || {}).length > 0 && (
            <div className="mt-5 space-y-2.5">
              <h3 className="text-xs font-medium leading-5 tracking-normal text-zinc-700 dark:text-zinc-300">Input parameters</h3>
              <div className="overflow-x-auto rounded-2xl border border-zinc-200/80 bg-zinc-100/60 p-4 font-mono text-xs text-zinc-700 dark:border-white/[0.06] dark:bg-white/[0.025] dark:text-zinc-300">
                <pre className="whitespace-pre-wrap leading-relaxed font-mono">{JSON.stringify(renderedSkill.inputSchema.properties, null, 2)}</pre>
              </div>
            </div>
          )}
          <div className="mt-5 flex items-center gap-2.5 border-t border-zinc-200/60 pt-4 dark:border-white/[0.07]">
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

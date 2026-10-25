"use client";

import type { Ref } from 'react';
import { motion } from 'framer-motion';
import { cn } from '@/lib/utils';

interface Props {
  textareaRef: Ref<HTMLTextAreaElement>;
  value: string;
  expanded: boolean;
  isMobile: boolean;
  isLoading: boolean;
  isSendDisabled: boolean;
  isInputDisabled: boolean;
  searchEnabled: boolean;
  researchEnabled: boolean;
  commandMenuOpen: boolean;
  commandMenuListboxId: string;
  commandMenuActiveOptionId?: string;
  onChange: (value: string, caretPosition: number) => void;
  onSelectionChange: (caretPosition: number) => void;
  onCommandKeyDown: (event: React.KeyboardEvent<HTMLTextAreaElement>) => void;
  onFocus: () => void;
  onBlur: () => void;
  onPaste: (event: React.ClipboardEvent<HTMLTextAreaElement>) => void;
  onSubmit: () => void;
}

export function ComposerTextarea(props: Props) {
  return (
    <motion.div
      layout="position"
      transition={{ duration: 0.22, ease: [0.16, 1, 0.3, 1] }}
      className={cn('min-w-0 self-center', props.expanded ? 'w-full' : 'flex-1')}
    >
      <textarea
        ref={props.textareaRef}
        rows={1}
        value={props.value}
        onChange={event => props.onChange(event.target.value, event.target.selectionStart)}
        onSelect={event => props.onSelectionChange(event.currentTarget.selectionStart)}
        onFocus={props.onFocus}
        onBlur={props.onBlur}
        onKeyDown={event => {
          props.onCommandKeyDown(event);
          if (event.defaultPrevented) return;
          if (event.key !== 'Enter' || props.isMobile || event.shiftKey) return;
          event.preventDefault();
          if (!props.isLoading && !props.isSendDisabled) props.onSubmit();
        }}
        onPaste={props.onPaste}
        role="combobox"
        aria-autocomplete="list"
        aria-expanded={props.commandMenuOpen}
        aria-controls={props.commandMenuOpen ? props.commandMenuListboxId : undefined}
        aria-activedescendant={props.commandMenuOpen ? props.commandMenuActiveOptionId : undefined}
        aria-haspopup="listbox"
        placeholder={props.searchEnabled
          ? 'Search the web'
          : props.researchEnabled ? 'Run deep research...' : 'Ask anything...'}
        className={cn(
          'w-full placeholder:text-foreground/35 focus:outline-none focus:ring-0 resize-none border-0 bg-transparent text-foreground',
          'selection:bg-primary/20 selection:text-foreground scrollbar-none block text-base sm:text-[17px]',
          props.expanded
            ? 'py-0 leading-6 sm:leading-[26px] overflow-y-auto whitespace-pre-wrap px-0.5 min-h-[24px]'
            : 'py-0 leading-6 overflow-hidden whitespace-nowrap px-0 h-[24px]',
        )}
        style={{
          height: props.expanded ? (props.value ? undefined : 'auto') : '24px',
          fieldSizing: 'content',
        } as React.CSSProperties}
        disabled={props.isInputDisabled}
      />
    </motion.div>
  );
}

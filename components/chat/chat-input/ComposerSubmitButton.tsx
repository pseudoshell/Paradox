"use client";

import { motion } from 'framer-motion';
import { Square } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';
import { ArrowUpIcon } from './icons';

export function ComposerSubmitButton({
  expanded,
  isLoading,
  isSendDisabled,
  onStop,
  onSubmit,
}: {
  expanded: boolean;
  isLoading: boolean;
  isSendDisabled: boolean;
  onStop: () => void;
  onSubmit: () => void;
}) {
  return (
    <motion.div
      layout="position"
      transition={{ duration: 0.22, ease: [0.16, 1, 0.3, 1] }}
      className={cn(
        'flex items-center shrink-0',
        expanded ? 'absolute bottom-2 right-2 h-8' : 'self-center',
      )}
    >
      {isLoading ? (
        <Button
          onClick={onStop}
          onMouseDown={event => event.preventDefault()}
          size="icon"
          className="size-8 rounded-full p-0 bg-primary text-primary-foreground hover:bg-primary/85 shrink-0 shadow-none cursor-pointer"
          title="Stop streaming"
          aria-label="Stop streaming"
        >
          <Square className="size-2.5 fill-current" />
        </Button>
      ) : (
        <Button
          onClick={onSubmit}
          disabled={isSendDisabled}
          onMouseDown={event => event.preventDefault()}
          size="icon"
          className={cn(
            'size-8 rounded-full p-0 shrink-0 shadow-none disabled:opacity-100',
            isSendDisabled
              ? 'bg-foreground/[0.06] text-foreground cursor-not-allowed'
              : 'bg-primary text-primary-foreground hover:bg-primary/85 cursor-pointer',
          )}
          title="Send message"
          aria-label="Send message"
        >
          <ArrowUpIcon
            className={cn('size-4 transition-opacity', isSendDisabled ? 'opacity-30' : 'opacity-100')}
            strokeWidth={2}
          />
        </Button>
      )}
    </motion.div>
  );
}

'use client';

import { useState } from 'react';
import { Share2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';
import { ShareChatDialog } from './ShareChatDialog';

interface ShareChatButtonProps {
  chatId: string | null;
  className?: string;
  disabled?: boolean;
}

export function ShareChatButton({ chatId, className, disabled }: ShareChatButtonProps) {
  const [open, setOpen] = useState(false);
  if (!chatId || disabled) return null;

  return (
    <>
      <Button
        variant="ghost"
        size="icon"
        className={cn(
          'h-9 w-9 md:h-10 md:w-10 rounded-full flex items-center justify-center transition-[transform,background-color,color] duration-200 ease-out hover:scale-105 active:scale-[0.93] active:duration-75 motion-reduce:transform-none hover:bg-zinc-200/50 dark:hover:bg-white/5 text-muted-foreground hover:text-foreground',
          className,
        )}
        onClick={() => setOpen(true)}
        title="Share this chat"
        aria-label="Share this chat"
      >
        <Share2 className="h-4 w-4" />
      </Button>
      <ShareChatDialog
        key={open ? 'open' : 'closed'}
        chatId={chatId}
        isOpen={open}
        onClose={() => setOpen(false)}
      />
    </>
  );
}

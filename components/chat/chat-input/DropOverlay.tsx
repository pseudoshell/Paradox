import { Paperclip } from 'lucide-react';

export function DropOverlay() {
  return (
    <>
      <div className="absolute inset-0 z-20 cursor-copy" />
      <div className="relative z-10 flex w-full select-none flex-col items-center justify-center gap-2 animate-in fade-in zoom-in-95 duration-200">
        <span className="flex h-9 w-9 items-center justify-center rounded-full bg-foreground/[0.06] text-foreground/70">
          <Paperclip className="h-4 w-4" strokeWidth={1.75} />
        </span>
        <span className="flex flex-col items-center gap-0.5">
          <span className="text-sm font-medium text-foreground">Drop files here</span>
          <span className="text-xs text-muted-foreground">Images and PDFs supported</span>
        </span>
      </div>
    </>
  );
}

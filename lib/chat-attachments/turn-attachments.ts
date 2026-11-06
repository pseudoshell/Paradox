import type { SharedFileDescriptor } from '@/lib/sandbox/attachments';

/**
 * The files one turn shares, in the order the tools produced them.
 *
 * The tools push into it as they run, the stream reads from it to show a file
 * the moment it exists, and the message that ends the turn is saved with the
 * same list. One list, so what a reader saw mid-turn is what history shows
 * afterwards.
 */
export interface TurnAttachments {
  /** The files shared so far, oldest first. */
  readonly list: readonly SharedFileDescriptor[];
  /** Adds a file; the emitter (when the stream is up) shows it immediately. */
  add(descriptor: SharedFileDescriptor): void;
  /** The stream registers itself here so new files reach the reader mid-turn. */
  setEmitter(emitter: ((descriptor: SharedFileDescriptor) => void) | null): void;
}

export function createTurnAttachments(): TurnAttachments {
  const files: SharedFileDescriptor[] = [];
  let emitter: ((descriptor: SharedFileDescriptor) => void) | null = null;

  return {
    get list() {
      return files;
    },
    add(descriptor) {
      const alreadyShared = files.some((file) => file.fileId === descriptor.fileId);
      if (alreadyShared) return;
      files.push(descriptor);
      emitter?.(descriptor);
    },
    setEmitter(next) {
      emitter = next;
    },
  };
}

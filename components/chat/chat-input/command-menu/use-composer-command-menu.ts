'use client';

import {
  useCallback,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent,
  type RefObject,
} from 'react';
import {
  filterComposerCommands,
  findComposerCommandTrigger,
  type ComposerCommandDefinition,
} from './registry';

interface UseComposerCommandMenuOptions {
  value: string;
  caretPosition: number;
  disabled: boolean;
  availableCommands: readonly ComposerCommandDefinition[];
  textareaRef: RefObject<HTMLTextAreaElement | null>;
  onValueChange: (value: string, caretPosition: number) => void;
  onExecute: (command: ComposerCommandDefinition) => void;
}

export function useComposerCommandMenu({
  value,
  caretPosition,
  disabled,
  availableCommands,
  textareaRef,
  onValueChange,
  onExecute,
}: UseComposerCommandMenuOptions) {
  const listboxId = useId();
  const [activeCommandId, setActiveCommandId] = useState<string | null>(null);
  const [activeChangeSource, setActiveChangeSource] = useState<
    'keyboard' | 'pointer' | null
  >(null);
  const [dismissedTriggerKey, setDismissedTriggerKey] = useState<string | null>(null);
  // Toggling an app is a multi-step choice, so the menu outlives the `@` query
  // that opened it: it stays up until the reader types, picks a mode, or leaves.
  const [pinnedOpen, setPinnedOpen] = useState(false);
  const pinnedValueRef = useRef<string | null>(null);

  const trigger = useMemo(
    () => findComposerCommandTrigger(value, caretPosition),
    [caretPosition, value],
  );
  const commands = useMemo(() => {
    if (trigger) return filterComposerCommands(trigger.query, availableCommands);
    // Pinned open with the query consumed: the full list is what follows.
    return pinnedOpen ? [...availableCommands] : [];
  }, [availableCommands, pinnedOpen, trigger]);
  const isOpen = Boolean(
    !disabled && (pinnedOpen || (trigger && dismissedTriggerKey !== trigger.key)),
  );
  // Deleting the trigger also collapses the composer, which moves the panel's
  // anchor; that close is instant so it never fades through the move. An
  // explicit dismissal keeps the fade. Derived, because the exit starts in the
  // same render the trigger disappears.
  const closeReason: 'dismissed' | 'cleared' | null = isOpen
    ? null
    : trigger
      ? 'dismissed'
      : 'cleared';
  const activeCommand = commands.find(command => command.id === activeCommandId && !command.disabled)
    ?? commands.find(command => !command.disabled)
    ?? commands.find(command => command.id === activeCommandId)
    ?? commands[0]
    ?? null;

  useEffect(() => {
    if (trigger) return;
    setDismissedTriggerKey(null);
    setActiveChangeSource(null);
    // While the menu is pinned the reader is still choosing, so the highlight
    // stays on the row they just used instead of snapping back to the first.
    setActiveCommandId(current => (pinnedOpen ? current : null));
  }, [pinnedOpen, trigger]);

  useEffect(() => {
    if (!pinnedOpen || pinnedValueRef.current === null) return;
    if (value === pinnedValueRef.current) return;
    pinnedValueRef.current = null;
    setPinnedOpen(false);
  }, [pinnedOpen, value]);

  const dismiss = useCallback(() => {
    if (trigger) setDismissedTriggerKey(trigger.key);
    pinnedValueRef.current = null;
    setPinnedOpen(false);
    setActiveCommandId(null);
    setActiveChangeSource(null);
  }, [trigger]);

  const setActiveCommandFromPointer = useCallback((commandId: string) => {
    setActiveChangeSource('pointer');
    setActiveCommandId(commandId);
  }, []);

  useEffect(() => {
    if (!isOpen) return;

    const handleOutsidePointerDown = (event: PointerEvent) => {
      const eventPath = event.composedPath();
      const textarea = textareaRef.current;
      const listbox = document.getElementById(listboxId);

      if (textarea && eventPath.includes(textarea)) return;
      if (listbox && eventPath.includes(listbox)) return;
      dismiss();
    };

    document.addEventListener('pointerdown', handleOutsidePointerDown, true);
    return () => {
      document.removeEventListener('pointerdown', handleOutsidePointerDown, true);
    };
  }, [dismiss, isOpen, listboxId, textareaRef]);

  const selectCommand = useCallback((command: ComposerCommandDefinition) => {
    if (command.disabled) return;
    const keepsMenuOpen = command.action.type === 'toggle-app';

    // Pinned open with the query already consumed: act on the choice alone.
    if (!trigger) {
      if (!pinnedOpen) return;
      onExecute(command);
      if (!keepsMenuOpen) dismiss();
      return;
    }

    const beforeTrigger = value.slice(0, trigger.start);
    let afterTrigger = value.slice(trigger.end);
    if (/\s$/.test(beforeTrigger) && /^\s/.test(afterTrigger)) {
      afterTrigger = afterTrigger.replace(/^\s+/, ' ');
    }
    const nextValue = beforeTrigger + afterTrigger;
    const nextCaretPosition = beforeTrigger.length;

    if (keepsMenuOpen) {
      pinnedValueRef.current = nextValue;
      setPinnedOpen(true);
    } else {
      setDismissedTriggerKey(trigger.key);
    }
    // Keep the highlight on the row the reader just used; falling back to the
    // first row would look like focus jumping to Deep research on every toggle.
    setActiveCommandId(keepsMenuOpen ? command.id : null);
    onValueChange(nextValue, nextCaretPosition);
    onExecute(command);

    requestAnimationFrame(() => {
      const textarea = textareaRef.current;
      if (!textarea) return;
      textarea.focus({ preventScroll: true });
      textarea.setSelectionRange(nextCaretPosition, nextCaretPosition);
    });
  }, [dismiss, onExecute, onValueChange, pinnedOpen, textareaRef, trigger, value]);

  const handleKeyDown = useCallback((event: KeyboardEvent<HTMLTextAreaElement>) => {
    if (!isOpen || event.nativeEvent.isComposing) return;

    if (event.key === 'Escape') {
      event.preventDefault();
      dismiss();
      return;
    }
    if (commands.length === 0) return;

    const enabledCommands = commands.filter(command => !command.disabled);
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault();
      const direction = event.key === 'ArrowDown' ? 1 : -1;
      if (enabledCommands.length > 0) {
        const activeIndex = enabledCommands.findIndex(command => command.id === activeCommand?.id);
        const nextIndex = activeIndex === -1
          ? (direction === 1 ? 0 : enabledCommands.length - 1)
          : (activeIndex + direction + enabledCommands.length) % enabledCommands.length;
        setActiveChangeSource('keyboard');
        setActiveCommandId(enabledCommands[nextIndex].id);
      } else {
        const activeIndex = activeCommand
          ? commands.findIndex(command => command.id === activeCommand.id)
          : 0;
        const nextIndex = (activeIndex + direction + commands.length) % commands.length;
        setActiveChangeSource('keyboard');
        setActiveCommandId(commands[nextIndex].id);
      }
      return;
    }
    if ((event.key === 'Enter' && !event.shiftKey) || event.key === 'Tab') {
      event.preventDefault();
      if (activeCommand && !activeCommand.disabled) selectCommand(activeCommand);
    }
  }, [activeCommand, commands, dismiss, isOpen, selectCommand]);

  return {
    isOpen,
    closeReason,
    listboxId,
    commands,
    activeCommandId: activeCommand?.id ?? null,
    activeChangeSource,
    activeOptionId: activeCommand ? `${listboxId}-${activeCommand.id}` : undefined,
    setActiveCommandFromPointer,
    selectCommand,
    handleKeyDown,
    dismiss,
  };
}

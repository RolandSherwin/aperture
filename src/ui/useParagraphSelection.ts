import { useCallback, useEffect } from 'react';
import { clearSelection } from './domSelection.ts';

export function isTyping(target: EventTarget | null): boolean {
  return target instanceof HTMLElement && (target.isContentEditable || ['INPUT', 'TEXTAREA'].includes(target.tagName));
}

export function useParagraphSelection(undo: () => void) {
  const settle = useCallback(() => clearSelection(), []);

  useEffect(() => {
    const shortcut = (event: KeyboardEvent) => {
      if (isTyping(event.target)) return;
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'z') {
        event.preventDefault();
        undo();
      }
    };
    document.addEventListener('keydown', shortcut);
    return () => document.removeEventListener('keydown', shortcut);
  }, [undo]);

  return { settle };
}

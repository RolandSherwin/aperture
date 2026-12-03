import { useCallback, useEffect, useState, type RefObject } from 'react';
import type { ApertureDocument } from '../core/types.ts';
import { clearSelection, readSelection } from './domSelection.ts';
import { selectionRanges, type SpanRange } from './paragraphModel.ts';

export interface Selected {
  ranges: SpanRange[];
  rect: DOMRect;
  ceiling: number;
}

export function isTyping(target: EventTarget | null): boolean {
  return target instanceof HTMLElement && (target.isContentEditable || ['INPUT', 'TEXTAREA'].includes(target.tagName));
}

export function useParagraphSelection(
  hostRef: RefObject<HTMLElement | null>,
  ceilingRef: RefObject<HTMLElement | null>,
  current: () => ApertureDocument,
  undo: () => void,
) {
  const [selected, setSelected] = useState<Selected | null>(null);

  const settle = useCallback(() => {
    clearSelection();
    setSelected(null);
  }, []);

  const sync = useCallback(() => {
    const host = hostRef.current;
    const picked = host ? readSelection(host) : null;
    const ranges = picked ? selectionRanges(current(), picked.start, picked.end) : [];
    const ceiling = ceilingRef.current?.getBoundingClientRect().bottom ?? 0;
    setSelected(picked && ranges.length > 0 ? { ranges, rect: picked.rect, ceiling } : null);
  }, [hostRef, ceilingRef, current]);

  useEffect(() => {
    const later = () => requestAnimationFrame(sync);
    const collapse = () => {
      if (window.getSelection()?.isCollapsed !== false) setSelected(null);
    };
    const shortcut = (event: KeyboardEvent) => {
      if (isTyping(event.target)) return;
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'z') {
        event.preventDefault();
        undo();
      }
    };
    document.addEventListener('selectionchange', collapse);
    document.addEventListener('pointerup', later);
    document.addEventListener('keyup', later);
    document.addEventListener('keydown', shortcut);
    window.addEventListener('scroll', later, { passive: true });
    window.addEventListener('resize', later);
    return () => {
      document.removeEventListener('selectionchange', collapse);
      document.removeEventListener('pointerup', later);
      document.removeEventListener('keyup', later);
      document.removeEventListener('keydown', shortcut);
      window.removeEventListener('scroll', later);
      window.removeEventListener('resize', later);
    };
  }, [sync, undo]);

  return { selected, settle };
}

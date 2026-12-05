import { useCallback, useEffect, useRef, useState } from 'react';
import type { DialAction } from './copy.ts';
import { dialActionAt } from './dialGeometry.ts';
import type { BlockId } from './thread.ts';

export interface DialAt {
  block: BlockId;
  x: number;
  y: number;
  held: boolean;
}

const BLOCK_SELECTOR = '[data-block]';

export function useJarvisDial(onCommit: (block: BlockId, action: DialAction) => void) {
  const [dial, setDial] = useState<DialAt | null>(null);
  const [aim, setAim] = useState<DialAction | null>(null);
  const pointer = useRef({ x: 0, y: 0, block: null as BlockId | null });
  const live = useRef({ dial, aim, onCommit });
  live.current = { dial, aim, onCommit };

  const close = useCallback(() => {
    setDial(null);
    setAim(null);
  }, []);

  const open = useCallback((block: BlockId, x: number, y: number, held: boolean) => {
    setAim(null);
    setDial({ block, x, y, held });
  }, []);

  const commit = useCallback(
    (action: DialAction) => {
      const current = live.current.dial;
      if (current) live.current.onCommit(current.block, action);
      close();
    },
    [close],
  );

  useEffect(() => {
    const onMove = (event: PointerEvent) => {
      const block = event.target instanceof Element ? event.target.closest<HTMLElement>(BLOCK_SELECTOR)?.dataset.block : undefined;
      pointer.current = { x: event.clientX, y: event.clientY, block: (block as BlockId | undefined) ?? null };
      const current = live.current.dial;
      if (current?.held) setAim(dialActionAt(event.clientX - current.x, event.clientY - current.y));
    };
    const onDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && live.current.dial) {
        close();
        return;
      }
      if (event.key !== 'Control' || event.repeat || live.current.dial) return;
      const { x, y, block } = pointer.current;
      if (block) open(block, x, y, true);
    };
    const onUp = (event: KeyboardEvent) => {
      const { dial: current, aim: aimed } = live.current;
      if (event.key !== 'Control' || !current?.held) return;
      if (aimed) commit(aimed);
      else setDial({ ...current, held: false });
    };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('keydown', onDown);
    window.addEventListener('keyup', onUp);
    return () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('keydown', onDown);
      window.removeEventListener('keyup', onUp);
    };
  }, [close, commit, open]);

  return { dial, aim, open, close, commit };
}

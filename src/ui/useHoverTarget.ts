import { useCallback, useEffect, useRef, useState, type RefObject } from 'react';
import type { ApertureDocument } from '../core/types.ts';
import type { SpanRange } from './paragraphModel.ts';
import { wholeSpan } from './zoom.ts';

export interface DialAnchor {
  ranges: SpanRange[];
  rect: DOMRect;
}

const UNIT = '[data-unfolded], [data-sentence]';
const LINGER_MS = 700;

export function useHoverTarget(
  hostRef: RefObject<HTMLElement | null>,
  current: () => ApertureDocument,
  version: unknown,
) {
  const [hovered, setHovered] = useState<DialAnchor | null>(null);
  const linger = useRef(0);

  const hold = useCallback(() => window.clearTimeout(linger.current), []);
  const release = useCallback(() => {
    window.clearTimeout(linger.current);
    linger.current = window.setTimeout(() => setHovered(null), LINGER_MS);
  }, []);

  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;
    const over = (event: PointerEvent) => {
      const unit = event.target instanceof Element ? event.target.closest<HTMLElement>(UNIT) : null;
      const spanId = unit?.dataset.unfolded ?? unit?.dataset.sentence;
      const rect = unit ? [...unit.getClientRects()].at(-1) : undefined;
      const latest = current();
      if (!spanId || !rect || !latest.spans[spanId]) return;
      hold();
      setHovered((seen) => (seen?.ranges[0].spanId === spanId ? seen : { ranges: [wholeSpan(latest, spanId)], rect }));
    };
    const clear = () => setHovered(null);
    host.addEventListener('pointerover', over);
    host.addEventListener('pointerleave', release);
    window.addEventListener('scroll', clear, { passive: true });
    window.addEventListener('resize', clear);
    return () => {
      host.removeEventListener('pointerover', over);
      host.removeEventListener('pointerleave', release);
      window.removeEventListener('scroll', clear);
      window.removeEventListener('resize', clear);
      window.clearTimeout(linger.current);
    };
  }, [hostRef, current, hold, release]);

  useEffect(() => setHovered(null), [version]);

  return { hovered, hold, release };
}

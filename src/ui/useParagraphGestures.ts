import { useEffect, type RefObject } from 'react';
import { densityOf, steppedDensity, type Density } from '../core/density.ts';
import type { ApertureDocument } from '../core/types.ts';
import { pointAt, readSelection } from './domSelection.ts';
import { selectionRanges, wordAt, type SpanRange } from './paragraphModel.ts';
import { isTyping } from './useParagraphSelection.ts';
import { usePinch } from './usePinch.ts';
import { ZOOM_STEP, type ZoomDirection } from './zoom.ts';

const DENSITY_KEYS: Record<string, ZoomDirection> = { '[': 'condense', ']': 'expand' };

interface ParagraphActions {
  current: () => ApertureDocument;
  settle: () => void;
  zoom: (ranges: SpanRange[], direction: ZoomDirection) => void;
  densify: (level: Density) => void;
}

function breathe(doc: ApertureDocument, direction: ZoomDirection, densify: (level: Density) => void): void {
  const level = steppedDensity(densityOf(doc), ZOOM_STEP[direction]);
  if (level) densify(level);
}

export function useParagraphGestures(hostRef: RefObject<HTMLElement | null>, { current, settle, zoom, densify }: ParagraphActions) {
  usePinch((direction, x, y) => {
    const host = hostRef.current;
    if (!host) return;
    const latest = current();
    const picked = readSelection(host);
    const ranges = picked ? selectionRanges(latest, picked.start, picked.end) : [];
    const point = ranges.length === 0 ? pointAt(host, x, y) : null;
    const word = point ? wordAt(latest, point) : null;
    const resting = point && direction === 'condense' ? [{ spanId: point.spanId, start: point.offset, end: point.offset }] : [];
    const targets = ranges.length > 0 ? ranges : word ? [word] : resting;
    settle();
    if (targets.length > 0) zoom(targets, direction);
    else breathe(latest, direction, densify);
  });

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      const direction = DENSITY_KEYS[event.key];
      if (!direction || event.defaultPrevented || event.metaKey || event.ctrlKey || event.altKey || isTyping(event.target)) return;
      event.preventDefault();
      breathe(current(), direction, densify);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [current, densify]);
}

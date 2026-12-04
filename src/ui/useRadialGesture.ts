import { useCallback, useEffect, useRef, useState, type RefObject } from 'react';
import type { ApertureDocument, SpanId } from '../core/types.ts';
import { pointAt, readSelection } from './domSelection.ts';
import { rootOf, selectionRanges, wordAt, type SpanRange } from './paragraphModel.ts';
import { isTyping } from './useParagraphSelection.ts';
import { wholeSpan } from './zoom.ts';

export interface RadialTarget {
  ranges: SpanRange[];
  sentenceId: SpanId;
}

interface RadialOpening {
  x: number;
  y: number;
  held: boolean;
  target: RadialTarget;
}

interface Point {
  x: number;
  y: number;
}

const LONG_PRESS_MS = 480;
const LONG_PRESS_SLOP_PX = 10;

function centre(rect: DOMRect): Point {
  return { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 };
}

function within(rect: DOMRect, { x, y }: Point): boolean {
  return x >= rect.left && x <= rect.right && y >= rect.top && y <= rect.bottom;
}

function sentenceTarget(doc: ApertureDocument, spanId: SpanId): RadialTarget {
  return { ranges: [wholeSpan(doc, spanId)], sentenceId: spanId };
}

function selectedTarget(host: HTMLElement, doc: ApertureDocument): { target: RadialTarget; rect: DOMRect } | null {
  const picked = readSelection(host);
  const ranges = picked ? selectionRanges(doc, picked.start, picked.end) : [];
  if (!picked || ranges.length === 0) return null;
  return { target: { ranges, sentenceId: rootOf(doc, ranges[ranges.length - 1].spanId) }, rect: picked.rect };
}

function pointedTarget(host: HTMLElement, doc: ApertureDocument, { x, y }: Point): RadialTarget | null {
  if (doc.digest) return sentenceTarget(doc, doc.digest.spanId);
  const point = pointAt(host, x, y);
  if (!point || !doc.spans[point.spanId]) return null;
  const word = wordAt(doc, point);
  return { ranges: [word ?? wholeSpan(doc, point.spanId)], sentenceId: rootOf(doc, point.spanId) };
}

function focusedSentence(host: HTMLElement): HTMLElement | null {
  const focused = document.activeElement;
  return focused instanceof HTMLElement && host.contains(focused) && focused.dataset.sentence ? focused : null;
}

export function useRadialGesture(hostRef: RefObject<HTMLElement | null>, current: () => ApertureDocument, onOpen: () => void) {
  const [opening, setOpening] = useState<RadialOpening | null>(null);
  const isOpen = useRef(false);
  const pointer = useRef<Point | null>(null);
  const announce = useRef(onOpen);
  announce.current = onOpen;
  isOpen.current = opening !== null;

  const close = useCallback(() => setOpening(null), []);

  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;
    let press: { id: number; at: Point; timer: number } | null = null;

    const open = (at: Point, held: boolean, target: RadialTarget | null) => {
      if (!target) return;
      setOpening({ ...at, held, target });
      announce.current();
    };

    const atPointer = (held: boolean) => {
      const at = pointer.current;
      if (!at || !within(host.getBoundingClientRect(), at)) return;
      const doc = current();
      open(at, held, selectedTarget(host, doc)?.target ?? pointedTarget(host, doc, at));
    };

    const fromKeyboard = () => {
      const doc = current();
      const selected = selectedTarget(host, doc);
      if (selected) return open(centre(selected.rect), false, selected.target);
      const focused = focusedSentence(host);
      const spanId = focused?.dataset.sentence;
      if (focused && spanId && doc.spans[spanId]) return open(centre(focused.getBoundingClientRect()), false, sentenceTarget(doc, spanId));
      atPointer(false);
    };

    const lift = () => {
      if (press) window.clearTimeout(press.timer);
      press = null;
    };

    const track = (event: PointerEvent) => {
      pointer.current = { x: event.clientX, y: event.clientY };
      if (press && event.pointerId === press.id && Math.hypot(event.clientX - press.at.x, event.clientY - press.at.y) > LONG_PRESS_SLOP_PX) {
        lift();
      }
    };

    const keydown = (event: KeyboardEvent) => {
      if (isOpen.current || event.repeat || isTyping(event.target)) return;
      if (event.key === 'Control' && !event.altKey && !event.metaKey && !event.shiftKey) atPointer(true);
      else if (event.code === 'Space' && event.altKey && !event.ctrlKey && !event.metaKey) {
        event.preventDefault();
        fromKeyboard();
      }
    };

    const touch = (event: PointerEvent) => {
      if (event.pointerType !== 'touch' || isOpen.current) return;
      lift();
      const at = { x: event.clientX, y: event.clientY };
      const timer = window.setTimeout(() => {
        press = null;
        const doc = current();
        open(at, false, selectedTarget(host, doc)?.target ?? pointedTarget(host, doc, at));
      }, LONG_PRESS_MS);
      press = { id: event.pointerId, at, timer };
    };

    window.addEventListener('pointermove', track, { passive: true });
    window.addEventListener('keydown', keydown);
    window.addEventListener('pointerup', lift);
    window.addEventListener('pointercancel', lift);
    host.addEventListener('pointerdown', touch);
    return () => {
      lift();
      window.removeEventListener('pointermove', track);
      window.removeEventListener('keydown', keydown);
      window.removeEventListener('pointerup', lift);
      window.removeEventListener('pointercancel', lift);
      host.removeEventListener('pointerdown', touch);
    };
  }, [hostRef, current]);

  return { opening, close };
}

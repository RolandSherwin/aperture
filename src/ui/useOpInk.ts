import { useEffect, type RefObject } from 'react';
import type { Op, OpRange, OpTarget } from '../core/opQueue.ts';
import type { Landing } from './useApertureSession.ts';

export const IMPACT_MS = 60;

function touches(word: HTMLElement, range: OpRange): boolean {
  const offset = Number(word.dataset.offset);
  const length = word.textContent?.length ?? 0;
  return word.dataset.span === range.spanId && offset < range.end && offset + length > range.start;
}

function wordsIn(host: HTMLElement, target: OpTarget): HTMLElement[] {
  const words = [...host.querySelectorAll<HTMLElement>('[data-word]')];
  if (target === 'paragraph') return words;
  return words.filter((word) => target.some((range) => touches(word, range)));
}

function sentencesOf(host: HTMLElement, target: OpTarget): HTMLElement[] {
  if (target === 'paragraph') return [host];
  const sentences = wordsIn(host, target.map(({ spanId }) => ({ spanId, start: 0, end: Infinity })))
    .map((word) => word.closest<HTMLElement>('[data-sentence]'))
    .filter((sentence): sentence is HTMLElement => sentence !== null);
  return [...new Set(sentences)];
}

export function flashImpact(elements: HTMLElement[]): void {
  for (const element of elements) element.dataset.impact = 'true';
  window.setTimeout(() => {
    for (const element of elements) delete element.dataset.impact;
  }, IMPACT_MS);
}

export function flashWords(host: HTMLElement | null, target: OpTarget): void {
  if (host) flashImpact(wordsIn(host, target));
}

export function useOpInk(hostRef: RefObject<HTMLElement | null>, ops: Op[], landing: Landing | null, changes: unknown) {
  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;
    for (const word of host.querySelectorAll<HTMLElement>('[data-pending]')) {
      delete word.dataset.pending;
      word.style.removeProperty('--ink-i');
    }
    for (const op of ops) {
      if (op.kind === 'generate') continue;
      wordsIn(host, op.target).forEach((word, index) => {
        word.dataset.pending = op.kind;
        word.style.setProperty('--ink-i', String(index));
      });
    }
  }, [hostRef, ops, changes]);

  useEffect(() => {
    const host = hostRef.current;
    if (!host || !landing) return;
    const frame = window.requestAnimationFrame(() => flashImpact(sentencesOf(host, landing.target)));
    return () => window.cancelAnimationFrame(frame);
  }, [hostRef, landing]);
}

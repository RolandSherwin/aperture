import { useEffect, type RefObject } from 'react';
import type { Op, OpTarget } from '../core/opQueue.ts';
import type { ParagraphId } from '../core/plan.ts';
import type { Landing } from './usePlanSession.ts';

export const IMPACT_MS = 60;
export const ADJUSTED_MS = 2400;

function paragraphsIn(host: HTMLElement, target: OpTarget): HTMLElement[] {
  const all = [...host.querySelectorAll<HTMLElement>('[data-paragraph]')];
  return target === 'plan' ? all : all.filter((paragraph) => target.includes(paragraph.dataset.paragraph as ParagraphId));
}

function wordsIn(host: HTMLElement, target: OpTarget): HTMLElement[] {
  return paragraphsIn(host, target).flatMap((paragraph) => [...paragraph.querySelectorAll<HTMLElement>('[data-word]')]);
}

function flashImpact(elements: HTMLElement[]): void {
  for (const element of elements) element.dataset.impact = 'true';
  window.setTimeout(() => {
    for (const element of elements) delete element.dataset.impact;
  }, IMPACT_MS);
}

function glow(paragraphs: HTMLElement[]): () => void {
  paragraphs.forEach((paragraph, index) => {
    delete paragraph.dataset.adjusted;
    void paragraph.offsetWidth;
    paragraph.style.setProperty('--adjust-i', String(index));
    paragraph.dataset.adjusted = 'true';
  });
  const timer = window.setTimeout(() => {
    for (const paragraph of paragraphs) delete paragraph.dataset.adjusted;
  }, ADJUSTED_MS);
  return () => window.clearTimeout(timer);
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
      wordsIn(host, op.focus ?? op.target).forEach((word, index) => {
        word.dataset.pending = op.kind;
        word.style.setProperty('--ink-i', String(index));
      });
    }
  }, [hostRef, ops, changes]);

  useEffect(() => {
    const host = hostRef.current;
    if (!host || !landing) return;
    const adjusted = paragraphsIn(host, landing.changedIds);
    flashImpact(adjusted);
    return glow(adjusted);
  }, [hostRef, landing]);
}

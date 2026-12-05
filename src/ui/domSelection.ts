import type { ParagraphId } from '../core/plan.ts';

const PARAGRAPH = '[data-paragraph]';

export interface PlanSelection {
  ids: ParagraphId[];
  highlight: string;
  top: number;
  bottom: number;
  centre: number;
}

function selectedPart(paragraph: Element, range: Range): string {
  const part = document.createRange();
  part.selectNodeContents(paragraph);
  if (range.compareBoundaryPoints(Range.START_TO_START, part) > 0) part.setStart(range.startContainer, range.startOffset);
  if (range.compareBoundaryPoints(Range.END_TO_END, part) < 0) part.setEnd(range.endContainer, range.endOffset);
  return part.toString();
}

export function readSelection(host: HTMLElement): PlanSelection | null {
  const selection = window.getSelection();
  if (!selection || selection.rangeCount === 0 || selection.isCollapsed) return null;
  const range = selection.getRangeAt(0);
  if (!range.intersectsNode(host)) return null;
  const ids = [...host.querySelectorAll<HTMLElement>(PARAGRAPH)]
    .filter((paragraph) => range.intersectsNode(paragraph) && selectedPart(paragraph, range).trim().length > 0)
    .flatMap((paragraph) => (paragraph.dataset.paragraph ? [paragraph.dataset.paragraph] : []));
  const highlight = selection.toString().trim();
  if (ids.length === 0 || highlight.length === 0) return null;
  const rect = range.getBoundingClientRect();
  return {
    ids,
    highlight,
    top: rect.top + window.scrollY,
    bottom: rect.bottom + window.scrollY,
    centre: rect.left + rect.width / 2 + window.scrollX,
  };
}

export function clearSelection(): void {
  window.getSelection()?.removeAllRanges();
}

export function isTyping(target: EventTarget | null): boolean {
  return target instanceof HTMLElement && (target.isContentEditable || ['INPUT', 'TEXTAREA'].includes(target.tagName));
}

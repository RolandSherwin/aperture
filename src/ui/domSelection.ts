import { snapToWord, type Side, type SpanPoint } from './paragraphModel.ts';

const SEGMENT = '[data-span]';
const CONTROL = '[data-control]';

export interface DomSelection {
  start: SpanPoint;
  end: SpanPoint;
  rect: DOMRect;
}

function elementOf(node: Node): Element | null {
  return node instanceof Element ? node : node.parentElement;
}

function segmentPoint(segment: Element, within: number): SpanPoint | null {
  if (!(segment instanceof HTMLElement)) return null;
  const { span, offset } = segment.dataset;
  if (span === undefined || offset === undefined) return null;
  return { spanId: span, offset: Number(offset) + within };
}

function boundaryPoint(host: HTMLElement, node: Node, offset: number, side: Side): SpanPoint | null {
  const segment = elementOf(node)?.closest(SEGMENT);
  if (segment && host.contains(segment)) {
    if (node.nodeType === Node.TEXT_NODE) return segmentPoint(segment, snapToWord(node.textContent ?? '', offset, side));
    return segmentPoint(segment, offset === 0 ? 0 : (segment.textContent ?? '').length);
  }
  const probe = document.createRange();
  probe.setStart(node, offset);
  const segments = [...host.querySelectorAll(SEGMENT)];
  if (side === 'start') {
    const next = segments.find((s) => probe.comparePoint(s, 0) >= 0);
    return next ? segmentPoint(next, 0) : null;
  }
  const previous = segments.reverse().find((s) => probe.comparePoint(s, s.childNodes.length) <= 0);
  return previous ? segmentPoint(previous, (previous.textContent ?? '').length) : null;
}

function insideControl(node: Node): boolean {
  return elementOf(node)?.closest(CONTROL) != null;
}

export function readSelection(host: HTMLElement): DomSelection | null {
  const selection = window.getSelection();
  if (!selection || selection.rangeCount === 0 || selection.isCollapsed) return null;
  const range = selection.getRangeAt(0);
  if (!range.intersectsNode(host) || insideControl(range.startContainer) || insideControl(range.endContainer)) {
    return null;
  }
  const clipped = range.cloneRange();
  if (!host.contains(range.startContainer)) clipped.setStart(host, 0);
  if (!host.contains(range.endContainer)) clipped.setEnd(host, host.childNodes.length);
  const start = boundaryPoint(host, clipped.startContainer, clipped.startOffset, 'start');
  const end = boundaryPoint(host, clipped.endContainer, clipped.endOffset, 'end');
  return start && end ? { start, end, rect: clipped.getBoundingClientRect() } : null;
}

export function pointAt(host: HTMLElement, x: number, y: number): SpanPoint | null {
  const caret =
    typeof document.caretPositionFromPoint === 'function'
      ? document.caretPositionFromPoint(x, y)
      : document.caretRangeFromPoint(x, y);
  if (!caret) return null;
  const node = caret instanceof Range ? caret.startContainer : caret.offsetNode;
  const offset = caret instanceof Range ? caret.startOffset : caret.offset;
  if (!host.contains(node) || insideControl(node)) return null;
  return boundaryPoint(host, node, offset, 'start');
}

export function clearSelection(): void {
  window.getSelection()?.removeAllRanges();
}

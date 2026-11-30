import { commit, stateOf } from './history.ts';
import type { ApertureDocument, SpanAnchor, SpanId, SpanNode } from './types.ts';

export function requireSpan(spans: Record<SpanId, SpanNode>, spanId: SpanId): SpanNode {
  const span = spans[spanId];
  if (!span) throw new Error(`Unknown span ${spanId}`);
  return span;
}

export function assertSpanRange(span: SpanNode, start: number, end: number): void {
  if (!Number.isInteger(start) || !Number.isInteger(end) || start < 0 || end > span.text.length || start > end) {
    throw new Error(`Range [${start}, ${end}) is outside span ${span.id} (length ${span.text.length})`);
  }
}

export function renderSpan(spans: Record<SpanId, SpanNode>, spanId: SpanId): string {
  const span = requireSpan(spans, spanId);
  let rendered = '';
  let cursor = 0;
  for (const anchor of span.anchors) {
    rendered += span.text.slice(cursor, anchor.start) + renderSpan(spans, anchor.childId);
    cursor = anchor.end;
  }
  return rendered + span.text.slice(cursor);
}

export function subtreeIds(spans: Record<SpanId, SpanNode>, spanId: SpanId): SpanId[] {
  const span = requireSpan(spans, spanId);
  return [spanId, ...span.anchors.flatMap((anchor) => subtreeIds(spans, anchor.childId))];
}

function overlaps(anchor: SpanAnchor, start: number, end: number): boolean {
  return anchor.start < end && start < anchor.end;
}

function withoutOverlaps(
  spans: Record<SpanId, SpanNode>,
  span: SpanNode,
  start: number,
  end: number,
): Record<SpanId, SpanNode> {
  const next = { ...spans };
  const kept: SpanAnchor[] = [];
  for (const anchor of span.anchors) {
    if (!overlaps(anchor, start, end)) {
      kept.push(anchor);
      continue;
    }
    for (const id of subtreeIds(spans, anchor.childId)) delete next[id];
  }
  next[span.id] = { ...span, anchors: kept };
  return next;
}

function freshSpanId(spans: Record<SpanId, SpanNode>, parentId: SpanId): SpanId {
  let k = 1;
  while (Object.hasOwn(spans, `${parentId}.${k}`)) k++;
  return `${parentId}.${k}`;
}

export function expandSpanRange(
  doc: ApertureDocument,
  spanId: SpanId,
  start: number,
  end: number,
  expansion: string,
): ApertureDocument {
  const span = requireSpan(doc.spans, spanId);
  assertSpanRange(span, start, end);
  if (start === end) throw new Error(`Cannot expand an empty range in ${spanId}`);
  if (expansion.trim().length === 0) throw new Error(`Expansion for ${spanId} [${start}, ${end}) is empty`);

  const cleared = withoutOverlaps(doc.spans, span, start, end);
  const childId = freshSpanId(cleared, spanId);
  const child: SpanNode = {
    id: childId,
    tag: 'EXPANSION',
    title: span.text.slice(start, end),
    text: expansion,
    anchors: [],
    alternatives: [],
  };
  const parent = cleared[spanId];
  const anchors = [...parent.anchors, { start, end, childId }].sort((a, b) => a.start - b.start);
  const spans = { ...cleared, [spanId]: { ...parent, anchors }, [childId]: child };
  return commit(doc, `Expand ${spanId} [${start}, ${end})`, { ...stateOf(doc), spans });
}

export function condenseSpanRange(
  doc: ApertureDocument,
  spanId: SpanId,
  start: number,
  end: number,
): ApertureDocument {
  const span = requireSpan(doc.spans, spanId);
  assertSpanRange(span, start, end);
  if (!span.anchors.some((anchor) => overlaps(anchor, start, end))) return doc;
  const spans = withoutOverlaps(doc.spans, span, start, end);
  return commit(doc, `Condense ${spanId} [${start}, ${end})`, { ...stateOf(doc), spans });
}

export function replaceSpanRange(
  spans: Record<SpanId, SpanNode>,
  spanId: SpanId,
  start: number,
  end: number,
  replacement: string,
): Record<SpanId, SpanNode> {
  const span = requireSpan(spans, spanId);
  assertSpanRange(span, start, end);
  const cleared = withoutOverlaps(spans, span, start, end);
  const current = cleared[spanId];
  const delta = replacement.length - (end - start);
  const anchors = current.anchors.map((anchor) =>
    anchor.start >= end ? { ...anchor, start: anchor.start + delta, end: anchor.end + delta } : anchor,
  );
  const text = span.text.slice(0, start) + replacement + span.text.slice(end);
  return { ...cleared, [spanId]: { ...current, text, anchors } };
}

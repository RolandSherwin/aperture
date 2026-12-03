import { computeTransitiveRipple } from '../core/dag.ts';
import type { ApertureDocument, InlineRipplePatch, SpanId } from '../core/types.ts';

export interface SpanPoint {
  spanId: SpanId;
  offset: number;
}

export interface SpanRange {
  spanId: SpanId;
  start: number;
  end: number;
}

export type Side = 'start' | 'end';

export interface DialPreview {
  spanId: SpanId;
  stop: number;
}

function parentLinks(doc: ApertureDocument): Map<SpanId, SpanRange> {
  const links = new Map<SpanId, SpanRange>();
  for (const span of Object.values(doc.spans)) {
    for (const anchor of span.anchors) {
      links.set(anchor.childId, { spanId: span.id, start: anchor.start, end: anchor.end });
    }
  }
  return links;
}

function lineage(links: Map<SpanId, SpanRange>, spanId: SpanId): SpanId[] {
  const path = [spanId];
  for (let link = links.get(spanId); link; link = links.get(link.spanId)) path.unshift(link.spanId);
  return path;
}

function liftOffset(links: Map<SpanId, SpanRange>, point: SpanPoint, ancestorId: SpanId, side: Side): number {
  let { spanId, offset } = point;
  while (spanId !== ancestorId) {
    const link = links.get(spanId);
    if (!link) throw new Error(`Span ${point.spanId} is not nested inside ${ancestorId}`);
    offset = side === 'start' ? link.start : link.end;
    spanId = link.spanId;
  }
  return offset;
}

function trimmed(doc: ApertureDocument, range: SpanRange): SpanRange {
  const text = doc.spans[range.spanId].text;
  let { start, end } = range;
  while (start < end && /\s/.test(text[start])) start++;
  while (end > start && /\s/.test(text[end - 1])) end--;
  return { spanId: range.spanId, start, end };
}

export function rootOf(doc: ApertureDocument, spanId: SpanId): SpanId {
  return lineage(parentLinks(doc), spanId)[0];
}

export function selectionRanges(doc: ApertureDocument, from: SpanPoint, to: SpanPoint): SpanRange[] {
  const links = parentLinks(doc);
  const fromPath = lineage(links, from.spanId);
  const toPath = lineage(links, to.spanId);
  let raw: SpanRange[];
  if (fromPath[0] === toPath[0]) {
    let depth = 0;
    while (depth + 1 < Math.min(fromPath.length, toPath.length) && fromPath[depth + 1] === toPath[depth + 1]) depth++;
    const common = fromPath[depth];
    raw = [{ spanId: common, start: liftOffset(links, from, common, 'start'), end: liftOffset(links, to, common, 'end') }];
  } else {
    const first = doc.rootIds.indexOf(fromPath[0]);
    const last = doc.rootIds.indexOf(toPath[0]);
    raw = doc.rootIds.slice(first, last + 1).map((rootId) => ({
      spanId: rootId,
      start: rootId === fromPath[0] ? liftOffset(links, from, rootId, 'start') : 0,
      end: rootId === toPath[0] ? liftOffset(links, to, rootId, 'end') : doc.spans[rootId].text.length,
    }));
  }
  return raw.map((range) => trimmed(doc, range)).filter((range) => range.start < range.end);
}

export function enclosingExpansion(doc: ApertureDocument, spanId: SpanId): SpanRange | null {
  return parentLinks(doc).get(spanId) ?? null;
}

export function condenseTargets(doc: ApertureDocument, ranges: SpanRange[]): SpanRange[] {
  const folded = ranges.filter((range) =>
    doc.spans[range.spanId].anchors.some((anchor) => anchor.start < range.end && range.start < anchor.end),
  );
  if (folded.length > 0) return folded;
  const enclosing = ranges.length === 1 ? enclosingExpansion(doc, ranges[0].spanId) : null;
  return enclosing ? [enclosing] : [];
}

const WORD_CHAR = /[\p{L}\p{N}_'’-]/u;

export function snapToWord(text: string, offset: number, side: Side): number {
  const step = side === 'start' ? -1 : 1;
  const insideWord = (at: number) => at > 0 && at < text.length && WORD_CHAR.test(text[at - 1]) && WORD_CHAR.test(text[at]);
  let at = offset;
  while (insideWord(at)) at += step;
  return at;
}

export function wordAt(doc: ApertureDocument, point: SpanPoint): SpanRange | null {
  const span = doc.spans[point.spanId];
  const lower = Math.max(0, ...span.anchors.filter((a) => a.end <= point.offset).map((a) => a.end));
  const upper = Math.min(span.text.length, ...span.anchors.filter((a) => a.start >= point.offset).map((a) => a.start));
  const text = span.text;
  let start = point.offset;
  if (!WORD_CHAR.test(text[start] ?? '') && start > lower && WORD_CHAR.test(text[start - 1])) start--;
  if (!WORD_CHAR.test(text[start] ?? '')) return null;
  let end = start;
  while (start > lower && WORD_CHAR.test(text[start - 1])) start--;
  while (end < upper && WORD_CHAR.test(text[end])) end++;
  return { spanId: span.id, start, end };
}

export function leadSentence(doc: ApertureDocument): { spanId: SpanId; text: string } {
  const spanId = doc.rootIds[0];
  const text = doc.spans[spanId].text;
  return { spanId, text: /^[\s\S]*?[.!?](?=\s|$)/.exec(text)?.[0] ?? text };
}

export function pendingPatches(doc: ApertureDocument): Map<SpanId, InlineRipplePatch> {
  return new Map(doc.patches.filter((p) => p.state === 'proposed').map((p) => [p.targetSpanId, p]));
}

export function rippleWash(doc: ApertureDocument, previewCause: SpanId | null): Map<SpanId, number> {
  const causes = new Set([...pendingPatches(doc).values()].map((p) => p.causeSpanId));
  if (previewCause) causes.add(previewCause);
  const wash = new Map<SpanId, number>();
  for (const cause of causes) {
    computeTransitiveRipple(doc.edges, cause).affectedSpanIds.forEach((id, order) => {
      if (!wash.has(id)) wash.set(id, order);
    });
  }
  return wash;
}

export function dialStop(doc: ApertureDocument, spanId: SpanId): number {
  return Math.round((doc.dials[spanId]?.value ?? 0) * doc.spans[spanId].alternatives.length);
}

export function premiseMorphs(doc: ApertureDocument, preview: DialPreview | null): Map<SpanId, string> {
  const steered = new Map(Object.values(doc.dials).map((dial) => [dial.spanId, dial.premise]));
  if (preview) {
    const span = doc.spans[preview.spanId];
    steered.set(span.id, preview.stop === 0 ? span.text : span.alternatives[preview.stop - 1].text);
  }
  return new Map([...steered].filter(([id, premise]) => premise !== doc.spans[id].text));
}

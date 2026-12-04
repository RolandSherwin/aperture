import {
  collapseParagraph,
  DENSITIES,
  densityOf,
  foldParagraph,
  openParagraph,
  steppedDensity,
  type Density,
  type DensityStep,
} from '../core/density.ts';
import { condenseSpanRange, expandSpanRange } from '../core/span.ts';
import type { ApertureDocument, SpanId } from '../core/types.ts';
import type { ApertureTransport } from '../transport/types.ts';
import { COPY } from './copy.ts';
import { condenseTargets, type SpanRange } from './paragraphModel.ts';

export type ZoomDirection = 'expand' | 'condense';

export type ZoomMove =
  | { kind: 'expand'; ranges: SpanRange[] }
  | { kind: 'deepen'; spanId: SpanId }
  | { kind: 'condense'; ranges: SpanRange[] }
  | { kind: 'density'; level: Density }
  | { kind: 'still' };

export const ZOOM_STEP: Record<ZoomDirection, DensityStep> = { expand: 1, condense: -1 };

export function wholeSpan(doc: ApertureDocument, spanId: SpanId): SpanRange {
  return { spanId, start: 0, end: doc.spans[spanId].text.length };
}

function covers(doc: ApertureDocument, range: SpanRange): boolean {
  return range.start === 0 && range.end === doc.spans[range.spanId].text.length;
}

function unfoldedChild(doc: ApertureDocument, range: SpanRange): SpanId | null {
  return doc.spans[range.spanId].anchors.find((a) => a.start < range.end && range.start < a.end)?.childId ?? null;
}

function densityMove(doc: ApertureDocument, direction: ZoomDirection): ZoomMove {
  const level = steppedDensity(densityOf(doc), ZOOM_STEP[direction]);
  return level ? { kind: 'density', level } : { kind: 'still' };
}

export function zoomMove(doc: ApertureDocument, ranges: SpanRange[], direction: ZoomDirection): ZoomMove {
  const lone = ranges.length === 1 ? ranges[0] : null;
  if (lone && lone.spanId === doc.digest?.spanId && covers(doc, lone)) return densityMove(doc, direction);
  if (direction === 'condense') {
    const folds = condenseTargets(doc, ranges);
    return folds.length > 0 ? { kind: 'condense', ranges: folds } : densityMove(doc, direction);
  }
  if (!lone) return { kind: 'expand', ranges };
  if (covers(doc, lone)) return { kind: 'deepen', spanId: lone.spanId };
  const child = unfoldedChild(doc, lone);
  return child ? { kind: 'deepen', spanId: child } : { kind: 'expand', ranges };
}

async function deepen(doc: ApertureDocument, spanId: SpanId, transport: ApertureTransport): Promise<ApertureDocument> {
  const found = await transport.deepenSpan(doc, spanId);
  return found ? expandSpanRange(doc, spanId, found.start, found.end, found.expansion) : doc;
}

async function unfoldParagraph(doc: ApertureDocument, transport: ApertureTransport): Promise<ApertureDocument> {
  let next = doc;
  for (const id of doc.rootIds) next = await deepen(next, id, transport);
  if (next === doc) throw new Error(COPY.nothingToUnfold);
  return next;
}

async function densityStep(doc: ApertureDocument, to: Density, transport: ApertureTransport): Promise<ApertureDocument> {
  switch (to) {
    case 'statement':
    case 'compact':
      return collapseParagraph(doc, to, await transport.condenseParagraph(doc, to));
    case 'full':
      return doc.digest ? openParagraph(doc) : foldParagraph(doc);
    case 'expanded':
      return unfoldParagraph(doc, transport);
  }
}

export async function towardDensity(
  doc: ApertureDocument,
  target: Density,
  transport: ApertureTransport,
): Promise<ApertureDocument> {
  let next = doc;
  for (let level = densityOf(next); level !== target; level = densityOf(next)) {
    const at = DENSITIES.indexOf(level);
    next = await densityStep(next, DENSITIES[at + Math.sign(DENSITIES.indexOf(target) - at)], transport);
  }
  return next;
}

export async function applyZoom(
  doc: ApertureDocument,
  move: ZoomMove,
  transport: ApertureTransport,
): Promise<ApertureDocument> {
  switch (move.kind) {
    case 'expand': {
      let next = doc;
      for (const { spanId, start, end } of move.ranges) {
        next = expandSpanRange(next, spanId, start, end, await transport.expandRange(next, spanId, start, end));
      }
      return next;
    }
    case 'deepen': {
      const next = await deepen(doc, move.spanId, transport);
      if (next === doc) throw new Error(COPY.nothingToUnfold);
      return next;
    }
    case 'condense':
      return move.ranges.reduce((next, { spanId, start, end }) => condenseSpanRange(next, spanId, start, end), doc);
    case 'density':
      return towardDensity(doc, move.level, transport);
    case 'still':
      return doc;
  }
}

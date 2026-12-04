import { commit, stateOf } from './history.ts';
import { condenseSpanRange, subtreeIds } from './span.ts';
import type { ApertureDocument, ApertureState, DigestDensity, SpanId, SpanNode } from './types.ts';

export const DENSITIES = ['statement', 'compact', 'full', 'expanded'] as const;

export type Density = (typeof DENSITIES)[number];

export type DensityStep = -1 | 1;

export const DIGEST_SENTENCES: Record<DigestDensity, number> = { statement: 1, compact: 3 };

export const STATEMENT_WORD_LIMIT = 25;

export function densityOf(doc: ApertureDocument): Density {
  if (doc.digest) return doc.digest.density;
  return doc.rootIds.some((id) => doc.spans[id].anchors.length > 0) ? 'expanded' : 'full';
}

export function steppedDensity(level: Density, step: DensityStep): Density | null {
  return DENSITIES[DENSITIES.indexOf(level) + step] ?? null;
}

export function paragraphRoots(doc: ApertureDocument): SpanId[] {
  return doc.digest ? [doc.digest.spanId] : doc.rootIds;
}

function withoutDigest(doc: ApertureDocument): Pick<ApertureState, 'spans' | 'dials'> {
  if (!doc.digest) return { spans: doc.spans, dials: doc.dials };
  const gone = new Set(subtreeIds(doc.spans, doc.digest.spanId));
  return {
    spans: Object.fromEntries(Object.entries(doc.spans).filter(([id]) => !gone.has(id))),
    dials: Object.fromEntries(Object.entries(doc.dials).filter(([id]) => !gone.has(id))),
  };
}

export function collapseParagraph(doc: ApertureDocument, density: DigestDensity, text: string): ApertureDocument {
  const statement = text.trim();
  if (statement.length === 0) throw new Error(`The ${density} digest of ${doc.id} is empty`);
  const kept = withoutDigest(doc);
  const spanId = `digest-${density}`;
  const span: SpanNode = { id: spanId, tag: 'DIGEST', title: density, text: statement, anchors: [], alternatives: [] };
  return commit(doc, `Collapse to ${density}`, {
    ...stateOf(doc),
    ...kept,
    spans: { ...kept.spans, [spanId]: span },
    digest: { density, spanId },
  });
}

export function openParagraph(doc: ApertureDocument): ApertureDocument {
  if (!doc.digest) return doc;
  return commit(doc, 'Open the paragraph', { ...stateOf(doc), ...withoutDigest(doc), digest: null });
}

export function foldParagraph(doc: ApertureDocument): ApertureDocument {
  return doc.rootIds.reduce((next, id) => condenseSpanRange(next, id, 0, next.spans[id].text.length), doc);
}

import { assertAcyclic } from './dag.ts';
import type { ApertureDocument, CausalEdge, SpanId, SpanNode } from './types.ts';

export interface ApertureSeed {
  id: string;
  prompt: string;
  subtitle: string;
  sourceAttribution: string;
  rootIds: SpanId[];
  spans: SpanNode[];
  edges: CausalEdge[];
}

export function createApertureDocument(seed: ApertureSeed): ApertureDocument {
  const spans = Object.fromEntries(seed.spans.map((span) => [span.id, span]));
  for (const rootId of seed.rootIds) {
    if (!Object.hasOwn(spans, rootId)) throw new Error(`Root ${rootId} is not a span`);
  }
  for (const span of seed.spans) {
    for (const anchor of span.anchors) {
      if (!Object.hasOwn(spans, anchor.childId)) {
        throw new Error(`Span ${span.id} anchors unknown child ${anchor.childId}`);
      }
    }
  }
  assertAcyclic(Object.keys(spans), seed.edges);
  return {
    id: seed.id,
    prompt: seed.prompt,
    subtitle: seed.subtitle,
    sourceAttribution: seed.sourceAttribution,
    rootIds: seed.rootIds,
    spans,
    edges: seed.edges,
    dials: {},
    patches: [],
    folds: [],
    digest: null,
    history: [],
  };
}

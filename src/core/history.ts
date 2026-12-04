import type { ApertureDocument, ApertureState } from './types.ts';

export function stateOf(doc: ApertureState): ApertureState {
  return { spans: doc.spans, edges: doc.edges, dials: doc.dials, patches: doc.patches, folds: doc.folds, digest: doc.digest };
}

export function commit(doc: ApertureDocument, label: string, next: ApertureState): ApertureDocument {
  return { ...doc, ...next, history: [...doc.history, { label, state: stateOf(doc) }] };
}

export function undoDocument(doc: ApertureDocument): ApertureDocument {
  const previous = doc.history.at(-1);
  if (!previous) return doc;
  return { ...doc, ...previous.state, history: doc.history.slice(0, -1) };
}

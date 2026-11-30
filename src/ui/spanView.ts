import { renderSpan } from '../core/span.ts';
import type { ApertureDocument, InlineRipplePatch, SpanAlternative, SpanId } from '../core/types.ts';

export type ClaimStance = 'agreed' | 'disputed' | 'edited';

export interface ViewNode {
  id: SpanId;
  tag: string;
  title: string;
  text: string;
  baseText: string;
  stance: ClaimStance;
  alternatives: SpanAlternative[];
  position: { x: number; y: number };
}

const CARD_POSITIONS: Record<SpanId, { x: number; y: number }> = {
  'n-thesis': { x: 40, y: 175 },
  'n-layers': { x: 300, y: 80 },
  'n-goals': { x: 560, y: 40 },
  'n-tasks': { x: 560, y: 250 },
  'n-parallel': { x: 825, y: 150 },
  'n-progress': { x: 1085, y: 150 },
};

export function projectViewNodes(doc: ApertureDocument): ViewNode[] {
  return doc.rootIds.map((id) => {
    const span = doc.spans[id];
    const dial = doc.dials[id]?.value ?? 0;
    const edited = doc.patches.some((p) => p.targetSpanId === id && p.state === 'accepted');
    return {
      id,
      tag: span.tag,
      title: span.title,
      text: renderSpan(doc.spans, id),
      baseText: span.text,
      stance: dial > 0 ? 'disputed' : edited ? 'edited' : 'agreed',
      alternatives: span.alternatives,
      position: CARD_POSITIONS[id] ?? { x: 0, y: 0 },
    };
  });
}

export function previewPatch(baseText: string, patch: InlineRipplePatch): string {
  return baseText.slice(0, patch.start) + patch.after + baseText.slice(patch.end);
}

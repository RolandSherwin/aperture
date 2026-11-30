import { computeTransitiveRipple } from '../core/dag.ts';
import { assertSpanRange, requireSpan } from '../core/span.ts';
import type { ApertureDocument, RippleProposal, SpanId, SpanNode } from '../core/types.ts';
import { fallbackExpansion, fallbackRipple } from './fallback.ts';
import type { ApertureTransport, RippleSteering } from './types.ts';

export interface RecordedRipple {
  targetSpanId: SpanId;
  reason: string;
  after: string;
}

export interface ReplayRecording {
  ripples: Record<string, RecordedRipple[]>;
  expansions: Record<string, string>;
}

export function rippleKey(causeSpanId: SpanId, alternativeId: string): string {
  return `${causeSpanId}::${alternativeId}`;
}

function steeringLabel(cause: SpanNode, steering: RippleSteering): string {
  if (steering.kind === 'objection') {
    if (steering.text.trim().length === 0) throw new Error(`Objection on ${cause.id} is empty`);
    return `objection "${steering.text.trim()}"`;
  }
  const alternative = cause.alternatives.find((a) => a.id === steering.alternativeId);
  if (!alternative) throw new Error(`Unknown alternative ${steering.alternativeId} on ${cause.id}`);
  return `alternative "${alternative.label}"`;
}

export class ReplayTransport implements ApertureTransport {
  readonly name = 'Replay';
  private calls = 0;
  private readonly recording: ReplayRecording;

  constructor(recording: ReplayRecording) {
    this.recording = recording;
  }

  get callCount(): number {
    return this.calls;
  }

  async expandRange(doc: ApertureDocument, spanId: SpanId, start: number, end: number): Promise<string> {
    this.calls += 1;
    const span = requireSpan(doc.spans, spanId);
    assertSpanRange(span, start, end);
    const phrase = span.text.slice(start, end);
    const curated = this.recording.expansions[phrase.trim().toLowerCase()];
    return curated ?? fallbackExpansion(span, phrase, start);
  }

  async proposeRipple(
    doc: ApertureDocument,
    causeSpanId: SpanId,
    steering: RippleSteering,
  ): Promise<RippleProposal[]> {
    this.calls += 1;
    const cause = requireSpan(doc.spans, causeSpanId);
    const label = steeringLabel(cause, steering);
    const recorded =
      steering.kind === 'alternative'
        ? (this.recording.ripples[rippleKey(causeSpanId, steering.alternativeId)] ?? [])
        : [];
    const { affectedSpanIds } = computeTransitiveRipple(doc.edges, causeSpanId);
    const scope = new Set(affectedSpanIds);
    for (const rec of recorded) {
      if (!scope.has(rec.targetSpanId)) {
        throw new Error(`Recorded ripple targets ${rec.targetSpanId}, outside the ripple of ${causeSpanId}`);
      }
    }

    return affectedSpanIds.map((targetSpanId) => {
      const target = requireSpan(doc.spans, targetSpanId);
      const rec = recorded.find((r) => r.targetSpanId === targetSpanId);
      return {
        targetSpanId,
        causeSpanId,
        causeEdgeIds: doc.edges
          .filter((e) => e.to === targetSpanId && (e.from === causeSpanId || scope.has(e.from)))
          .map((e) => e.id),
        reason: rec?.reason ?? `Ripple from ${cause.title}: ${label}`,
        start: 0,
        end: target.text.length,
        before: target.text,
        after: rec?.after ?? fallbackRipple(target, cause, label),
      };
    });
  }
}

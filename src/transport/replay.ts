import { computeTransitiveRipple } from '../core/dag.ts';
import { assertSpanRange, requireSpan } from '../core/span.ts';
import type { ApertureDocument, DigestDensity, RippleProposal, SideBranchReport, SpanId, SpanNode } from '../core/types.ts';
import {
  alternativePosition,
  fallbackContinuation,
  fallbackPremise,
  fallbackRipple,
  fallbackRippleReason,
  objectionPosition,
  phraseKey,
  weave,
} from './fallback.ts';
import type { ApertureTransport, RippleSteering, SpanExpansion } from './types.ts';

export interface RecordedRipple {
  targetSpanId: SpanId;
  reason: string;
  after: string;
}

export type RecordedFork = Omit<SideBranchReport, 'spanId'>;

export interface ReplayRecording {
  ripples: Record<string, RecordedRipple[]>;
  expansions: Record<string, string>;
  digests: Record<DigestDensity, string>;
  forks: Record<SpanId, RecordedFork>;
}

interface TextRange {
  start: number;
  end: number;
}

const WORD = /[\p{L}\p{N}_'’-]+/gu;
const WORD_CHAR = /[\p{L}\p{N}_'’-]/u;

function unfolded(span: SpanNode, { start, end }: TextRange): boolean {
  return span.anchors.some((anchor) => anchor.start < end && start < anchor.end);
}

function standsAlone(text: string, { start, end }: TextRange): boolean {
  return !WORD_CHAR.test(text[start - 1] ?? '') && !WORD_CHAR.test(text[end] ?? '');
}

export function richestPhrase(span: SpanNode, curated: readonly string[]): TextRange | null {
  const lower = span.text.toLowerCase();
  const phrases = curated
    .flatMap((key) => {
      const start = lower.indexOf(key);
      return start < 0 ? [] : [{ start, end: start + key.length }];
    })
    .filter((range) => standsAlone(span.text, range) && !unfolded(span, range))
    .sort((a, b) => a.start - b.start || b.end - a.end);
  if (phrases.length > 0) return phrases[0];
  const words = [...span.text.matchAll(WORD)]
    .map((match) => ({ start: match.index, end: match.index + match[0].length }))
    .filter((range) => !unfolded(span, range));
  return words.reduce<TextRange | null>((best, word) => (!best || word.end - word.start > best.end - best.start ? word : best), null);
}

export function rippleKey(causeSpanId: SpanId, alternativeId: string): string {
  return `${causeSpanId}::${alternativeId}`;
}

export function rippleEdgeIds(
  doc: ApertureDocument,
  causeSpanId: SpanId,
  targetSpanId: SpanId,
  scope: ReadonlySet<SpanId>,
): string[] {
  return doc.edges
    .filter((e) => e.to === targetSpanId && (e.from === causeSpanId || scope.has(e.from)))
    .map((e) => e.id);
}

export function steeringPosition(cause: SpanNode, steering: RippleSteering): string {
  if (steering.kind === 'objection') return objectionPosition(requireObjection(cause, steering.text));
  const alternative = cause.alternatives.find((a) => a.id === steering.alternativeId);
  if (!alternative) throw new Error(`Unknown alternative ${steering.alternativeId} on ${cause.id}`);
  return alternativePosition(alternative.label);
}

function requireObjection(cause: SpanNode, text: string): string {
  if (text.trim().length === 0) throw new Error(`Objection on ${cause.id} is empty`);
  return text.trim();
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

  private woven(span: SpanNode, start: number, end: number): string {
    assertSpanRange(span, start, end);
    const phrase = span.text.slice(start, end);
    const curated = this.recording.expansions[phraseKey(phrase)];
    return weave(phrase, curated ?? fallbackContinuation(phrase), span.text.slice(end));
  }

  async expandRange(doc: ApertureDocument, spanId: SpanId, start: number, end: number): Promise<string> {
    this.calls += 1;
    return this.woven(requireSpan(doc.spans, spanId), start, end);
  }

  async deepenSpan(doc: ApertureDocument, spanId: SpanId): Promise<SpanExpansion | null> {
    this.calls += 1;
    const span = requireSpan(doc.spans, spanId);
    const phrase = richestPhrase(span, Object.keys(this.recording.expansions));
    return phrase && { ...phrase, expansion: this.woven(span, phrase.start, phrase.end) };
  }

  async condenseParagraph(_doc: ApertureDocument, density: DigestDensity): Promise<string> {
    this.calls += 1;
    return this.recording.digests[density];
  }

  async rewritePremise(doc: ApertureDocument, spanId: SpanId, objection: string): Promise<string> {
    this.calls += 1;
    const span = requireSpan(doc.spans, spanId);
    return fallbackPremise(span, requireObjection(span, objection));
  }

  async forkResearch(doc: ApertureDocument, spanId: SpanId): Promise<SideBranchReport> {
    this.calls += 1;
    const span = requireSpan(doc.spans, spanId);
    const recorded = this.recording.forks[span.id];
    if (!recorded) throw new Error(`No side branch is recorded for ${span.id}`);
    return { ...recorded, spanId: span.id };
  }

  async proposeRipple(
    doc: ApertureDocument,
    causeSpanId: SpanId,
    steering: RippleSteering,
  ): Promise<RippleProposal[]> {
    this.calls += 1;
    const cause = requireSpan(doc.spans, causeSpanId);
    const position = steeringPosition(cause, steering);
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
        causeEdgeIds: rippleEdgeIds(doc, causeSpanId, targetSpanId, scope),
        reason: rec?.reason ?? fallbackRippleReason(position),
        start: 0,
        end: target.text.length,
        before: target.text,
        after: rec?.after ?? fallbackRipple(target, position),
      };
    });
  }
}

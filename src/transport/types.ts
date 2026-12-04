import type { ApertureDocument, DigestDensity, RippleProposal, SideBranchReport, SpanId } from '../core/types.ts';

export type RippleSteering =
  | { kind: 'alternative'; alternativeId: string }
  | { kind: 'objection'; text: string };

export interface SpanExpansion {
  start: number;
  end: number;
  expansion: string;
}

export interface ApertureTransport {
  readonly name: string;
  expandRange(doc: ApertureDocument, spanId: SpanId, start: number, end: number): Promise<string>;
  deepenSpan(doc: ApertureDocument, spanId: SpanId): Promise<SpanExpansion | null>;
  condenseParagraph(doc: ApertureDocument, density: DigestDensity): Promise<string>;
  proposeRipple(
    doc: ApertureDocument,
    causeSpanId: SpanId,
    steering: RippleSteering,
  ): Promise<RippleProposal[]>;
  rewritePremise(doc: ApertureDocument, spanId: SpanId, objection: string): Promise<string>;
  forkResearch(doc: ApertureDocument, spanId: SpanId): Promise<SideBranchReport>;
}

import type { ApertureDocument, RippleProposal, SpanId } from '../core/types.ts';

export type RippleSteering =
  | { kind: 'alternative'; alternativeId: string }
  | { kind: 'objection'; text: string };

export interface ApertureTransport {
  readonly name: string;
  expandRange(doc: ApertureDocument, spanId: SpanId, start: number, end: number): Promise<string>;
  proposeRipple(
    doc: ApertureDocument,
    causeSpanId: SpanId,
    steering: RippleSteering,
  ): Promise<RippleProposal[]>;
  rewritePremise(doc: ApertureDocument, spanId: SpanId, objection: string): Promise<string>;
}

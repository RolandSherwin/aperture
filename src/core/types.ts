export type SpanId = string;

export interface SpanAlternative {
  id: string;
  label: string;
  summary: string;
  text: string;
}

export interface SpanAnchor {
  start: number;
  end: number;
  childId: SpanId;
}

export interface SpanNode {
  id: SpanId;
  tag: string;
  title: string;
  text: string;
  anchors: SpanAnchor[];
  alternatives: SpanAlternative[];
}

export type CausalEdgeKind = 'premise' | 'supports' | 'elaborates';

export interface CausalEdge {
  id: string;
  from: SpanId;
  to: SpanId;
  kind: CausalEdgeKind;
  label: string;
}

export interface PremiseDial {
  spanId: SpanId;
  value: number;
  premise: string;
}

export type PatchState = 'proposed' | 'accepted' | 'rejected';

export interface InlineRipplePatch {
  id: string;
  targetSpanId: SpanId;
  causeSpanId: SpanId;
  causeEdgeIds: string[];
  reason: string;
  start: number;
  end: number;
  before: string;
  after: string;
  state: PatchState;
}

export type RippleProposal = Omit<InlineRipplePatch, 'id' | 'state'>;

export type DigestDensity = 'statement' | 'compact';

export interface ParagraphDigest {
  density: DigestDensity;
  spanId: SpanId;
}

export interface ApertureState {
  spans: Record<SpanId, SpanNode>;
  edges: CausalEdge[];
  dials: Record<SpanId, PremiseDial>;
  patches: InlineRipplePatch[];
  digest: ParagraphDigest | null;
}

export interface ApertureSnapshot {
  label: string;
  state: ApertureState;
}

export interface ApertureDocument extends ApertureState {
  id: string;
  prompt: string;
  subtitle: string;
  sourceAttribution: string;
  rootIds: SpanId[];
  history: ApertureSnapshot[];
}

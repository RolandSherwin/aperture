export type ZoomLevel = 0 | 1 | 2;

export type Stance = 'agreed' | 'disputed' | 'edited';

export type EdgeKind = 'premise' | 'supports' | 'elaborates';

export type LensKind = 'explain' | 'counter' | 'code';

export type PatchState = 'proposed' | 'accepted' | 'rejected';

export interface ConceptSpan {
  id: string;
  term: string;
  lenses: Record<LensKind, string>;
}

export interface ClaimAlternative {
  id: string;
  label: string;
  summary: string;
  replacementByLevel: Record<ZoomLevel, string>;
}

export interface ApertureNode {
  id: string;
  tag: string;
  title: string;
  isClaim: boolean;
  stance: Stance;
  levels: Record<ZoomLevel, string>;
  concepts: ConceptSpan[];
  alternatives?: ClaimAlternative[];
  activeAlternativeId?: string;
  position: { x: number; y: number };
}

export interface ClaimEdge {
  id: string;
  from: string;
  to: string;
  kind: EdgeKind;
  label: string;
}

export interface AperturePatch {
  id: string;
  targetNodeId: string;
  causeClaimId: string;
  causeEdgeIds: string[];
  reason: string;
  beforeByLevel: Record<ZoomLevel, string>;
  afterByLevel: Record<ZoomLevel, string>;
  state: PatchState;
}

export interface ApertureDocument {
  id: string;
  prompt: string;
  subtitle: string;
  sourceAttribution: string;
  nodes: ApertureNode[];
  edges: ClaimEdge[];
  patches: AperturePatch[];
  history: ApertureSnapshot[];
}

export interface ApertureSnapshot {
  label: string;
  nodes: ApertureNode[];
  patches: AperturePatch[];
}

export interface DiffToken {
  kind: 'same' | 'removed' | 'added';
  text: string;
}

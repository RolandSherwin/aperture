import { useState } from 'react';
import { BookOpen, Check, Code2, GitBranch, Scale, X } from 'lucide-react';
import type {
  ApertureNode,
  AperturePatch,
  ClaimEdge,
  ConceptSpan,
  LensKind,
  ZoomLevel,
} from '../core/types.ts';
import { InlineProse } from './InlineProse.tsx';

interface NodeBlockProps {
  node: ApertureNode;
  globalZoomLevel: ZoomLevel;
  localZoomOverride: ZoomLevel | null;
  onSetLocalZoom: (level: ZoomLevel | null) => void;
  incomingEdges: ClaimEdge[];
  nodeTagById: Record<string, string>;
  pendingPatch?: AperturePatch;
  rippleDepth?: number;
  rippleEpoch: number;
  isHighlighted: boolean;
  onDisputeClaim: (claimId: string, alternativeId: string) => void;
  onRestoreClaim: () => void;
  onResolvePatch: (patchId: string, decision: 'accepted' | 'rejected') => void;
  onExpandConcept: (nodeId: string, conceptId: string, lens: LensKind) => Promise<string>;
}

const LENS_TABS: Array<{ id: LensKind; label: string }> = [
  { id: 'explain', label: 'Explain' },
  { id: 'counter', label: 'Counter' },
  { id: 'code', label: 'Code' },
];

export function NodeBlock({
  node,
  globalZoomLevel,
  localZoomOverride,
  onSetLocalZoom,
  incomingEdges,
  nodeTagById,
  pendingPatch,
  rippleDepth,
  rippleEpoch,
  isHighlighted,
  onDisputeClaim,
  onRestoreClaim,
  onResolvePatch,
  onExpandConcept,
}: NodeBlockProps) {
  const [activeConceptId, setActiveConceptId] = useState<string | null>(null);
  const [activeLens, setActiveLens] = useState<LensKind>('explain');
  const [lensContent, setLensContent] = useState<string>('');
  const [disputeDrawerOpen, setDisputeDrawerOpen] = useState(false);

  const effectiveLevel: ZoomLevel = localZoomOverride ?? globalZoomLevel;
  const activeConcept = node.concepts.find((c) => c.id === activeConceptId) ?? null;
  const hasAlternatives = (node.alternatives?.length ?? 0) > 0;
  const isRippling = rippleDepth !== undefined && rippleDepth > 0;

  const handleToggleConcept = async (concept: ConceptSpan) => {
    if (activeConceptId === concept.id) {
      setActiveConceptId(null);
      return;
    }
    setActiveConceptId(concept.id);
    setActiveLens('explain');
    const content = await onExpandConcept(node.id, concept.id, 'explain');
    setLensContent(content);
  };

  const handleSelectLens = async (lens: LensKind) => {
    if (!activeConcept) return;
    setActiveLens(lens);
    const content = await onExpandConcept(node.id, activeConcept.id, lens);
    setLensContent(content);
  };

  const handleCycleLocalZoom = (level: ZoomLevel) => {
    if (localZoomOverride === level) {
      onSetLocalZoom(null);
    } else {
      onSetLocalZoom(level);
    }
  };

  const rippleStyle = isRippling
    ? ({ '--ripple-delay': `${rippleDepth * 130}ms` } as React.CSSProperties)
    : undefined;

  return (
    <article
      id={`node-${node.id}`}
      key={isRippling ? `${node.id}-${rippleEpoch}` : node.id}
      style={rippleStyle}
      className={[
        'node-block',
        isRippling ? 'is-rippling' : '',
        pendingPatch ? 'has-pending-patch' : '',
        node.stance === 'disputed' ? 'is-disputed' : '',
        node.stance === 'edited' ? 'is-edited' : '',
        isHighlighted ? 'is-focused' : '',
      ]
        .filter(Boolean)
        .join(' ')}
    >
      <div className="causal-rail" aria-hidden="true">
        <span className="causal-rail-dot" />
        <span className="causal-rail-line" />
      </div>

      <div className="node-inner">
        <div className="node-meta-row">
          <div className="node-meta-left">
            <span className="node-tag">{node.tag}</span>
            {incomingEdges.length > 0 && (
              <div className="upstream-chips" aria-label="Upstream premises">
                {incomingEdges.map((edge) => (
                  <span key={edge.id} className="upstream-chip">
                    <span className="upstream-arrow">←</span>
                    <span>{nodeTagById[edge.from] ?? edge.from}</span>
                  </span>
                ))}
              </div>
            )}
          </div>

          <div className="node-meta-right">
            <div
              className={`local-zoom-group ${localZoomOverride !== null ? 'is-overridden' : ''}`}
              title={
                localZoomOverride !== null
                  ? `Local depth override L${localZoomOverride} (click active pill to follow global)`
                  : 'Override depth for this paragraph only'
              }
            >
              {([0, 1, 2] as ZoomLevel[]).map((lvl) => (
                <button
                  key={lvl}
                  type="button"
                  className={`local-zoom-btn ${effectiveLevel === lvl ? 'is-active' : ''}`}
                  onClick={() => handleCycleLocalZoom(lvl)}
                >
                  L{lvl}
                </button>
              ))}
            </div>

            {hasAlternatives && node.stance !== 'disputed' && (
              <button
                type="button"
                className={`stance-pill is-actionable ${disputeDrawerOpen ? 'is-open' : ''}`}
                onClick={() => setDisputeDrawerOpen((prev) => !prev)}
              >
                <GitBranch size={12} />
                <span>Premise · Agreed</span>
                <span className="stance-cta">Disagree / Flip</span>
              </button>
            )}

            {node.stance === 'disputed' && (
              <button
                type="button"
                className="stance-pill is-disputed"
                onClick={onRestoreClaim}
                title="Undo flip and restore previous state"
              >
                <GitBranch size={12} />
                <span>Premise · Flipped</span>
                <span className="stance-cta">Restore</span>
              </button>
            )}

            {node.stance === 'edited' && !hasAlternatives && (
              <span className="stance-pill is-edited">Updated via Ripple</span>
            )}
          </div>
        </div>

        <h2 className="node-title">{node.title}</h2>

        {disputeDrawerOpen && node.alternatives && node.stance !== 'disputed' && (
          <div className="dispute-drawer">
            <div className="dispute-drawer-head">
              <span className="dispute-eyebrow">Flip Core Premise · Causal Ripple</span>
              <button
                type="button"
                className="drawer-close"
                onClick={() => setDisputeDrawerOpen(false)}
                aria-label="Close premise flip options"
              >
                <X size={13} />
              </button>
            </div>
            {node.alternatives.map((alt) => (
              <div key={alt.id} className="alt-option">
                <div className="alt-copy">
                  <div className="alt-label">{alt.label}</div>
                  <div className="alt-summary">{alt.summary}</div>
                </div>
                <button
                  type="button"
                  className="alt-apply-btn"
                  onClick={() => {
                    setDisputeDrawerOpen(false);
                    onDisputeClaim(node.id, alt.id);
                  }}
                >
                  Flip &amp; Ripple
                </button>
              </div>
            ))}
          </div>
        )}

        {pendingPatch && (
          <div className="patch-banner">
            <div className="patch-banner-copy">
              <span className="patch-origin">
                Ripple from {nodeTagById[pendingPatch.causeClaimId] ?? pendingPatch.causeClaimId}
              </span>
              <span className="patch-reason">{pendingPatch.reason}</span>
            </div>
            <div className="patch-actions">
              <button
                type="button"
                className="patch-btn is-accept"
                onClick={() => onResolvePatch(pendingPatch.id, 'accepted')}
              >
                <Check size={13} />
                <span>Accept</span>
              </button>
              <button
                type="button"
                className="patch-btn is-reject"
                onClick={() => onResolvePatch(pendingPatch.id, 'rejected')}
              >
                <X size={13} />
                <span>Reject</span>
              </button>
            </div>
          </div>
        )}

        <div className="node-prose-shell" data-level={effectiveLevel}>
          <InlineProse
            text={node.levels[effectiveLevel]}
            proposedAfter={pendingPatch?.afterByLevel[effectiveLevel]}
            concepts={node.concepts}
            activeConceptId={activeConceptId}
            onToggleConcept={handleToggleConcept}
          />
        </div>

        {activeConcept && (
          <div className="concept-card" role="region" aria-label={`Concept lens for ${activeConcept.term}`}>
            <div className="concept-card-header">
              <div className="concept-card-title">
                <span className="concept-eyebrow">Inline Lens</span>
                <span className="concept-term">{activeConcept.term}</span>
              </div>
              <div className="concept-tabs" role="tablist">
                {LENS_TABS.map((tab) => (
                  <button
                    key={tab.id}
                    type="button"
                    role="tab"
                    aria-selected={activeLens === tab.id}
                    className={`concept-tab ${activeLens === tab.id ? 'is-active' : ''}`}
                    onClick={() => handleSelectLens(tab.id)}
                  >
                    {tab.id === 'explain' && <BookOpen size={12} />}
                    {tab.id === 'counter' && <Scale size={12} />}
                    {tab.id === 'code' && <Code2 size={12} />}
                    <span>{tab.label}</span>
                  </button>
                ))}
                <button
                  type="button"
                  className="drawer-close"
                  onClick={() => setActiveConceptId(null)}
                  aria-label="Close concept lens"
                >
                  <X size={13} />
                </button>
              </div>
            </div>
            {activeLens === 'code' ? (
              <pre className="concept-code">
                <code>{lensContent || activeConcept.lenses.code}</code>
              </pre>
            ) : (
              <p className="concept-body">{lensContent || activeConcept.lenses[activeLens]}</p>
            )}
          </div>
        )}
      </div>
    </article>
  );
}

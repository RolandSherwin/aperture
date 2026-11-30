import { useState } from 'react';
import { Check, GitBranch, X } from 'lucide-react';
import type { CausalEdge, InlineRipplePatch } from '../core/types.ts';
import { InlineProse } from './InlineProse.tsx';
import { previewPatch, type ViewNode } from './spanView.ts';

interface NodeBlockProps {
  node: ViewNode;
  incomingEdges: CausalEdge[];
  nodeTagById: Record<string, string>;
  pendingPatch?: InlineRipplePatch;
  rippleDepth?: number;
  rippleEpoch: number;
  isHighlighted: boolean;
  onDisputeClaim: (claimId: string, alternativeId: string) => void;
  onRestoreClaim: () => void;
  onResolvePatch: (patchId: string, decision: 'accepted' | 'rejected') => void;
}

export function NodeBlock({
  node,
  incomingEdges,
  nodeTagById,
  pendingPatch,
  rippleDepth,
  rippleEpoch,
  isHighlighted,
  onDisputeClaim,
  onRestoreClaim,
  onResolvePatch,
}: NodeBlockProps) {
  const [disputeDrawerOpen, setDisputeDrawerOpen] = useState(false);

  const hasAlternatives = node.alternatives.length > 0;
  const isRippling = rippleDepth !== undefined && rippleDepth > 0;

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

        {disputeDrawerOpen && hasAlternatives && node.stance !== 'disputed' && (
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
                Ripple from {nodeTagById[pendingPatch.causeSpanId] ?? pendingPatch.causeSpanId}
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

        <div className="node-prose-shell">
          <InlineProse
            text={pendingPatch ? node.baseText : node.text}
            proposedAfter={pendingPatch ? previewPatch(node.baseText, pendingPatch) : undefined}
          />
        </div>
      </div>
    </article>
  );
}

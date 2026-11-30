import { useMemo, useState } from 'react';
import { ArrowUpRight, GitBranch, ZoomIn } from 'lucide-react';
import { computeTransitiveRipple } from '../core/dag.ts';
import type { CausalEdge, InlineRipplePatch } from '../core/types.ts';
import type { ViewNode } from './spanView.ts';

interface SpatialSkeletonProps {
  prompt: string;
  nodes: ViewNode[];
  edges: CausalEdge[];
  activeRippleEdges: Set<string>;
  activeRippleNodes: Set<string>;
  rippleEpoch: number;
  pendingPatchByNodeId: Record<string, InlineRipplePatch>;
  onDiveIntoNode: (nodeId: string) => void;
  onDisputeClaim: (claimId: string, alternativeId: string) => void;
  onRestoreClaim: () => void;
}

const CARD_W = 216;
const CARD_H = 148;
const Y_OFFSET = 44;

export function SpatialSkeleton({
  prompt,
  nodes,
  edges,
  activeRippleEdges,
  activeRippleNodes,
  rippleEpoch,
  pendingPatchByNodeId,
  onDiveIntoNode,
  onDisputeClaim,
  onRestoreClaim,
}: SpatialSkeletonProps) {
  const [hoveredNodeId, setHoveredNodeId] = useState<string | null>(null);

  const hoverRipple = useMemo(() => {
    if (!hoveredNodeId) return null;
    return computeTransitiveRipple(edges, hoveredNodeId);
  }, [edges, hoveredNodeId]);

  const nodeById = useMemo(() => new Map(nodes.map((n) => [n.id, n])), [nodes]);

  const litEdges = useMemo(() => {
    const set = new Set<string>(activeRippleEdges);
    if (hoverRipple) {
      for (const id of hoverRipple.traversedEdgeIds) set.add(id);
    }
    return set;
  }, [activeRippleEdges, hoverRipple]);

  const litNodes = useMemo(() => {
    const set = new Set<string>(activeRippleNodes);
    if (hoverRipple) {
      set.add(hoveredNodeId!);
      for (const id of hoverRipple.affectedSpanIds) set.add(id);
    }
    return set;
  }, [activeRippleNodes, hoverRipple, hoveredNodeId]);

  return (
    <section className="skeleton-stage" aria-label="Spatial claim dependency DAG">
      <div className="skeleton-header">
        <div>
          <span className="skeleton-eyebrow">Concept B · Zoom-Out Causal Skeleton (&lt; 0.80×)</span>
          <h1 className="skeleton-title">{prompt}</h1>
        </div>
        <div className="skeleton-legend">
          <span className="legend-item">
            <span className="legend-swatch is-base" />
            <span>Causal Edge</span>
          </span>
          <span className="legend-item">
            <span className="legend-swatch is-amber" />
            <span>Active Ripple</span>
          </span>
          <span className="legend-hint">
            <ZoomIn size={13} />
            <span>Click any card or pinch in to read</span>
          </span>
        </div>
      </div>

      <div className="skeleton-scroll">
        <div className="skeleton-canvas" style={{ width: 1340, height: 470 }}>
          <svg
            className="skeleton-svg"
            width="1340"
            height="470"
            viewBox="0 0 1340 470"
            aria-hidden="true"
          >
            <defs>
              <marker
                id="arrow-base"
                viewBox="0 0 10 10"
                refX="8"
                refY="5"
                markerWidth="6"
                markerHeight="6"
                orient="auto-start-reverse"
              >
                <path d="M 0 1.5 L 8.5 5 L 0 8.5 z" className="svg-arrow-base" />
              </marker>
              <marker
                id="arrow-amber"
                viewBox="0 0 10 10"
                refX="8"
                refY="5"
                markerWidth="6.5"
                markerHeight="6.5"
                orient="auto-start-reverse"
              >
                <path d="M 0 1.5 L 8.5 5 L 0 8.5 z" className="svg-arrow-amber" />
              </marker>
            </defs>

            {edges.map((edge) => {
              const fromNode = nodeById.get(edge.from);
              const toNode = nodeById.get(edge.to);
              if (!fromNode || !toNode) return null;

              const x1 = fromNode.position.x + CARD_W;
              const y1 = fromNode.position.y + Y_OFFSET + CARD_H / 2;
              const x2 = toNode.position.x;
              const y2 = toNode.position.y + Y_OFFSET + CARD_H / 2;
              const isLongSkip = x2 - x1 > 450;

              let pathD: string;
              let labelX: number;
              let labelY: number;

              if (isLongSkip) {
                const archY = 18;
                const cx1 = x1 + (x2 - x1) * 0.28;
                const cx2 = x1 + (x2 - x1) * 0.72;
                pathD = `M ${x1} ${y1 - 36} C ${cx1} ${archY}, ${cx2} ${archY}, ${x2} ${y2 - 36}`;
                labelX = (x1 + x2) / 2;
                labelY = archY + 12;
              } else {
                const dx = Math.max(46, (x2 - x1) * 0.48);
                pathD = `M ${x1} ${y1} C ${x1 + dx} ${y1}, ${x2 - dx} ${y2}, ${x2} ${y2}`;
                labelX = (x1 + x2) / 2;
                labelY = (y1 + y2) / 2 - 8;
              }

              const isActive = litEdges.has(edge.id);
              const isRipplePulse = activeRippleEdges.has(edge.id);

              return (
                <g key={`${edge.id}-${isRipplePulse ? rippleEpoch : 0}`}>
                  <path
                    d={pathD}
                    className={`skeleton-edge ${isActive ? 'is-active' : ''}`}
                    markerEnd={isActive ? 'url(#arrow-amber)' : 'url(#arrow-base)'}
                  />
                  {isActive && (
                    <path d={pathD} className="skeleton-edge-pulse" />
                  )}
                  <text
                    x={labelX}
                    y={labelY}
                    textAnchor="middle"
                    className={`skeleton-edge-label ${isActive ? 'is-active' : ''}`}
                  >
                    {edge.label}
                  </text>
                </g>
              );
            })}
          </svg>

          {nodes.map((node) => {
            const pendingPatch = pendingPatchByNodeId[node.id];
            const isLit = litNodes.has(node.id);
            const firstAlt = node.alternatives?.[0];

            return (
              <div
                key={node.id}
                role="button"
                tabIndex={0}
                className={[
                  'skeleton-card',
                  isLit ? 'is-lit' : '',
                  pendingPatch ? 'has-pending' : '',
                  node.stance === 'disputed' ? 'is-disputed' : '',
                  node.stance === 'edited' ? 'is-edited' : '',
                ]
                  .filter(Boolean)
                  .join(' ')}
                style={{
                  left: node.position.x,
                  top: node.position.y + Y_OFFSET,
                  width: CARD_W,
                  minHeight: CARD_H,
                }}
                onMouseEnter={() => setHoveredNodeId(node.id)}
                onMouseLeave={() => setHoveredNodeId(null)}
                onClick={() => onDiveIntoNode(node.id)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    onDiveIntoNode(node.id);
                  }
                }}
              >
                <div className="skeleton-card-top">
                  <span className="node-tag">{node.tag}</span>
                  <span className={`skeleton-status is-${node.stance}`}>
                    {pendingPatch
                      ? 'Ripple diff'
                      : node.stance === 'disputed'
                        ? 'Flipped'
                        : node.stance === 'edited'
                          ? 'Updated'
                          : 'Agreed'}
                  </span>
                </div>

                <h3 className="skeleton-card-title">{node.title}</h3>
                <p className="skeleton-card-gist">{node.text}</p>

                <div className="skeleton-card-footer">
                  {firstAlt && node.stance !== 'disputed' ? (
                    <button
                      type="button"
                      className="skeleton-flip-btn"
                      onClick={(e) => {
                        e.stopPropagation();
                        onDisputeClaim(node.id, firstAlt.id);
                      }}
                    >
                      <GitBranch size={11} />
                      <span>Disagree</span>
                    </button>
                  ) : node.stance === 'disputed' ? (
                    <button
                      type="button"
                      className="skeleton-flip-btn is-restore"
                      onClick={(e) => {
                        e.stopPropagation();
                        onRestoreClaim();
                      }}
                    >
                      <GitBranch size={11} />
                      <span>Restore</span>
                    </button>
                  ) : (
                    <span className="skeleton-dive-hint">
                      <span>Inspect</span>
                      <ArrowUpRight size={11} />
                    </span>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </section>
  );
}

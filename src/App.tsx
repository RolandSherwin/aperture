import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { computeTransitiveRipple } from './core/dag.ts';
import { undoDocument } from './core/history.ts';
import { applyRipple, resolveAllPatches, resolvePatch } from './core/ripple.ts';
import type { ApertureDocument, InlineRipplePatch } from './core/types.ts';
import { createDagArchitectureDocument, DAG_ARCHITECTURE_RECORDING } from './data/dagArchitectureTrace.ts';
import { ReplayTransport } from './transport/replay.ts';
import { NodeBlock } from './ui/NodeBlock.tsx';
import { projectViewNodes } from './ui/spanView.ts';
import { SpatialSkeleton } from './ui/SpatialSkeleton.tsx';
import { TopConsole, type ThemeMode, type ViewMode } from './ui/TopConsole.tsx';

interface RippleHighlight {
  rootClaimId: string | null;
  depthBySpanId: Map<string, number>;
  traversedEdgeIds: string[];
  epoch: number;
}

const NO_RIPPLE: RippleHighlight = {
  rootClaimId: null,
  depthBySpanId: new Map(),
  traversedEdgeIds: [],
  epoch: 0,
};

function clampScale(value: number): number {
  return Math.min(1.45, Math.max(0.55, Number(value.toFixed(3))));
}

export function App() {
  const [doc, setDoc] = useState<ApertureDocument>(() => createDagArchitectureDocument());
  const transportRef = useRef<ReplayTransport | null>(null);
  if (!transportRef.current) {
    transportRef.current = new ReplayTransport(DAG_ARCHITECTURE_RECORDING);
  }

  const [mode, setMode] = useState<ViewMode>('living');
  const [theme, setTheme] = useState<ThemeMode>('dark');
  const [zoomScale, setZoomScale] = useState<number>(1.0);
  const [transportCalls, setTransportCalls] = useState<number>(0);
  const [rippleState, setRippleState] = useState<RippleHighlight>(NO_RIPPLE);
  const [focusedNodeId, setFocusedNodeId] = useState<string | null>(null);

  const inSkeletonView = mode === 'spatial' && zoomScale < 0.8;

  useEffect(() => {
    document.documentElement.setAttribute('data-theme', theme);
  }, [theme]);

  useEffect(() => {
    const handleWheel = (e: WheelEvent) => {
      if (!e.ctrlKey && !e.metaKey && !e.altKey && !e.shiftKey) return;
      e.preventDefault();
      const factor = e.ctrlKey ? 0.0065 : 0.0025;
      setZoomScale((prev) => clampScale(prev - e.deltaY * factor));
    };

    window.addEventListener('wheel', handleWheel, { passive: false });
    return () => window.removeEventListener('wheel', handleWheel);
  }, []);

  const handleUndo = useCallback(() => {
    setDoc((prev) => undoDocument(prev));
    setRippleState(NO_RIPPLE);
  }, []);

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.isContentEditable)
      ) {
        return;
      }

      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'z') {
        e.preventDefault();
        handleUndo();
        return;
      }

      if (e.key === '+' || e.key === '=') {
        e.preventDefault();
        setZoomScale((prev) => clampScale(prev + 0.16));
      } else if (e.key === '-' || e.key === '_') {
        e.preventDefault();
        setZoomScale((prev) => clampScale(prev - 0.16));
      } else if (e.key === '0') {
        e.preventDefault();
        setZoomScale(1.0);
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [handleUndo]);

  const handleEnterSkeleton = useCallback(() => {
    setMode('spatial');
    setZoomScale(0.65);
  }, []);

  const handleModeChange = useCallback((nextMode: ViewMode) => {
    setMode(nextMode);
    if (nextMode === 'living') {
      setZoomScale((prev) => (prev < 0.8 ? 0.82 : prev));
    }
  }, []);

  const handleDisputeClaim = useCallback(
    async (claimId: string, alternativeId: string) => {
      const transport = transportRef.current!;
      const span = doc.spans[claimId];
      const index = span.alternatives.findIndex((a) => a.id === alternativeId);
      const proposals = await transport.proposeRipple(doc, claimId, {
        kind: 'alternative',
        alternativeId,
      });
      setTransportCalls(transport.callCount);

      const ripple = computeTransitiveRipple(doc.edges, claimId);
      const dialValue = (index + 1) / span.alternatives.length;
      setDoc((prev) =>
        applyRipple(prev, {
          causeSpanId: claimId,
          label: `Flip ${claimId} to ${alternativeId}`,
          dialValue,
          proposals,
        }),
      );
      setRippleState((prev) => ({
        rootClaimId: claimId,
        depthBySpanId: ripple.depthBySpanId,
        traversedEdgeIds: ripple.traversedEdgeIds,
        epoch: prev.epoch + 1,
      }));
    },
    [doc],
  );

  const handleResolvePatch = useCallback((patchId: string, decision: 'accepted' | 'rejected') => {
    setDoc((prev) => resolvePatch(prev, patchId, decision));
  }, []);

  const handleAcceptAll = useCallback(() => {
    setDoc((prev) => resolveAllPatches(prev, 'accepted'));
  }, []);

  const handleRejectAll = useCallback(() => {
    setDoc((prev) => resolveAllPatches(prev, 'rejected'));
  }, []);

  const handleReset = useCallback(() => {
    transportRef.current = new ReplayTransport(DAG_ARCHITECTURE_RECORDING);
    setDoc(createDagArchitectureDocument());
    setTransportCalls(0);
    setZoomScale(1.0);
    setFocusedNodeId(null);
    setRippleState(NO_RIPPLE);
  }, []);

  const handleDiveIntoNode = useCallback((nodeId: string) => {
    setZoomScale(1.0);
    setFocusedNodeId(nodeId);
    window.requestAnimationFrame(() => {
      const el = document.getElementById(`node-${nodeId}`);
      el?.scrollIntoView({ behavior: 'smooth', block: 'center' });
    });
    window.setTimeout(() => {
      setFocusedNodeId((prev) => (prev === nodeId ? null : prev));
    }, 1800);
  }, []);

  const viewNodes = useMemo(() => projectViewNodes(doc), [doc]);

  const pendingPatches = useMemo(
    () => doc.patches.filter((p) => p.state === 'proposed'),
    [doc.patches],
  );

  const pendingPatchByNodeId = useMemo(() => {
    const map: Record<string, InlineRipplePatch> = {};
    for (const p of pendingPatches) {
      map[p.targetSpanId] = p;
    }
    return map;
  }, [pendingPatches]);

  const incomingEdgesByNodeId = useMemo(() => {
    const map: Record<string, typeof doc.edges> = {};
    for (const edge of doc.edges) {
      if (!map[edge.to]) map[edge.to] = [];
      map[edge.to].push(edge);
    }
    return map;
  }, [doc.edges]);

  const nodeTagById = useMemo(() => {
    const map: Record<string, string> = {};
    for (const n of viewNodes) map[n.id] = n.tag;
    return map;
  }, [viewNodes]);

  const activeRippleEdges = useMemo(
    () => new Set(rippleState.traversedEdgeIds),
    [rippleState.traversedEdgeIds],
  );

  const activeRippleNodes = useMemo(
    () => new Set(rippleState.depthBySpanId.keys()),
    [rippleState.depthBySpanId],
  );

  return (
    <div className="aperture-shell">
      <TopConsole
        mode={mode}
        onModeChange={handleModeChange}
        zoomScale={zoomScale}
        inSkeletonView={inSkeletonView}
        onEnterSkeleton={handleEnterSkeleton}
        pendingCount={pendingPatches.length}
        onAcceptAll={handleAcceptAll}
        onRejectAll={handleRejectAll}
        canUndo={doc.history.length > 0}
        onUndo={handleUndo}
        onReset={handleReset}
        theme={theme}
        onToggleTheme={() => setTheme((prev) => (prev === 'dark' ? 'light' : 'dark'))}
        transportName={transportRef.current.name}
        transportCalls={transportCalls}
      />

      <main className="aperture-main">
        {inSkeletonView ? (
          <SpatialSkeleton
            prompt={doc.prompt}
            nodes={viewNodes}
            edges={doc.edges}
            activeRippleEdges={activeRippleEdges}
            activeRippleNodes={activeRippleNodes}
            rippleEpoch={rippleState.epoch}
            pendingPatchByNodeId={pendingPatchByNodeId}
            onDiveIntoNode={handleDiveIntoNode}
            onDisputeClaim={handleDisputeClaim}
            onRestoreClaim={handleUndo}
          />
        ) : (
          <div className="reading-column">
            <header className="doc-header">
              <div className="doc-kicker">
                <span>{doc.sourceAttribution}</span>
                <span className="kicker-sep">·</span>
                <span>{viewNodes.length} linked claims</span>
                <span className="kicker-sep">·</span>
                <span>{doc.edges.length} causal edges</span>
              </div>
              <h1 className="doc-title">{doc.prompt}</h1>
              <p className="doc-subtitle">{doc.subtitle}</p>
            </header>

            <div className="node-stream">
              {viewNodes.map((node) => (
                <NodeBlock
                  key={node.id}
                  node={node}
                  incomingEdges={incomingEdgesByNodeId[node.id] ?? []}
                  nodeTagById={nodeTagById}
                  pendingPatch={pendingPatchByNodeId[node.id]}
                  rippleDepth={rippleState.depthBySpanId.get(node.id)}
                  rippleEpoch={rippleState.epoch}
                  isHighlighted={focusedNodeId === node.id}
                  onDisputeClaim={handleDisputeClaim}
                  onRestoreClaim={handleUndo}
                  onResolvePatch={handleResolvePatch}
                />
              ))}
            </div>
          </div>
        )}
      </main>

      <footer className="zoom-hint-bar" aria-label="Interaction hints">
        <span>Pinch or Alt+Scroll to zoom</span>
        <span className="hint-dot">·</span>
        <span>
          <kbd>+</kbd> / <kbd>-</kbd> zoom
        </span>
        {mode === 'spatial' && (
          <>
            <span className="hint-dot">·</span>
            <span>Zoom below 0.80× for 2D DAG skeleton</span>
          </>
        )}
      </footer>
    </div>
  );
}

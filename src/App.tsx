import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  applyDisputeToDocument,
  computeTransitiveRipple,
  resolveAllPatches,
  resolvePatch,
  undoDocument,
} from './core/engine.ts';
import type { ApertureDocument, AperturePatch, LensKind, ZoomLevel } from './core/types.ts';
import {
  createDagArchitectureDocument,
  DAG_ARCHITECTURE_PATCH_BANK,
} from './data/dagArchitectureTrace.ts';
import { ReplayTransport } from './transport/replay.ts';
import { NodeBlock } from './ui/NodeBlock.tsx';
import { SpatialSkeleton } from './ui/SpatialSkeleton.tsx';
import { TopConsole, type ThemeMode, type ViewMode } from './ui/TopConsole.tsx';

function scaleToZoomLevel(scale: number): ZoomLevel {
  if (scale < 0.85) return 0;
  if (scale >= 1.18) return 2;
  return 1;
}

function clampScale(value: number): number {
  return Math.min(1.45, Math.max(0.55, Number(value.toFixed(3))));
}

export function App() {
  const [doc, setDoc] = useState<ApertureDocument>(() => createDagArchitectureDocument());
  const transportRef = useRef<ReplayTransport | null>(null);
  if (!transportRef.current) {
    transportRef.current = new ReplayTransport(
      createDagArchitectureDocument(),
      DAG_ARCHITECTURE_PATCH_BANK,
    );
  }

  const [mode, setMode] = useState<ViewMode>('living');
  const [theme, setTheme] = useState<ThemeMode>('dark');
  const [zoomScale, setZoomScale] = useState<number>(1.0);
  const [localZooms, setLocalZooms] = useState<Record<string, ZoomLevel>>({});
  const [transportCalls, setTransportCalls] = useState<number>(0);
  const [rippleState, setRippleState] = useState<{
    rootClaimId: string | null;
    depthByNodeId: Record<string, number>;
    traversedEdgeIds: string[];
    epoch: number;
  }>({
    rootClaimId: null,
    depthByNodeId: {},
    traversedEdgeIds: [],
    epoch: 0,
  });
  const [focusedNodeId, setFocusedNodeId] = useState<string | null>(null);

  const zoomLevel = scaleToZoomLevel(zoomScale);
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
    setRippleState({
      rootClaimId: null,
      depthByNodeId: {},
      traversedEdgeIds: [],
      epoch: 0,
    });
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

  const handleSelectZoomLevel = useCallback((level: ZoomLevel) => {
    if (level === 0) setZoomScale(0.82);
    else if (level === 1) setZoomScale(1.0);
    else setZoomScale(1.32);
  }, []);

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
      const proposed = await transport.proposeDisagreementPatches(doc, claimId, alternativeId);
      setTransportCalls(transport.callCount);

      const ripple = computeTransitiveRipple(doc.edges, claimId);
      setDoc((prev) => applyDisputeToDocument(prev, claimId, alternativeId, proposed));
      setRippleState((prev) => ({
        rootClaimId: claimId,
        depthByNodeId: ripple.depthByNodeId,
        traversedEdgeIds: ripple.traversedEdgeIds,
        epoch: prev.epoch + 1,
      }));
    },
    [doc],
  );

  const handleResolvePatch = useCallback(
    (patchId: string, decision: 'accepted' | 'rejected') => {
      setDoc((prev) => resolvePatch(prev, patchId, decision));
    },
    [],
  );

  const handleAcceptAll = useCallback(() => {
    setDoc((prev) => resolveAllPatches(prev, 'accepted'));
  }, []);

  const handleRejectAll = useCallback(() => {
    setDoc((prev) => resolveAllPatches(prev, 'rejected'));
  }, []);

  const handleReset = useCallback(() => {
    const fresh = createDagArchitectureDocument();
    transportRef.current = new ReplayTransport(fresh, DAG_ARCHITECTURE_PATCH_BANK);
    setDoc(fresh);
    setLocalZooms({});
    setTransportCalls(0);
    setZoomScale(1.0);
    setFocusedNodeId(null);
    setRippleState({
      rootClaimId: null,
      depthByNodeId: {},
      traversedEdgeIds: [],
      epoch: 0,
    });
  }, []);

  const handleExpandConcept = useCallback(
    async (nodeId: string, conceptId: string, lens: LensKind) => {
      const transport = transportRef.current!;
      const text = await transport.expandConcept(nodeId, conceptId, lens);
      setTransportCalls(transport.callCount);
      return text;
    },
    [],
  );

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

  const pendingPatches = useMemo(
    () => doc.patches.filter((p) => p.state === 'proposed'),
    [doc.patches],
  );

  const pendingPatchByNodeId = useMemo(() => {
    const map: Record<string, AperturePatch> = {};
    for (const p of pendingPatches) {
      map[p.targetNodeId] = p;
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
    for (const n of doc.nodes) map[n.id] = n.tag;
    return map;
  }, [doc.nodes]);

  const activeRippleEdges = useMemo(
    () => new Set(rippleState.traversedEdgeIds),
    [rippleState.traversedEdgeIds],
  );

  const activeRippleNodes = useMemo(
    () => new Set(Object.keys(rippleState.depthByNodeId)),
    [rippleState.depthByNodeId],
  );

  return (
    <div className="aperture-shell">
      <TopConsole
        mode={mode}
        onModeChange={handleModeChange}
        zoomScale={zoomScale}
        zoomLevel={zoomLevel}
        inSkeletonView={inSkeletonView}
        onSelectZoomLevel={handleSelectZoomLevel}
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
            doc={doc}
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
                <span>{doc.nodes.length} linked claims</span>
                <span className="kicker-sep">·</span>
                <span>{doc.edges.length} causal edges</span>
              </div>
              <h1 className="doc-title">{doc.prompt}</h1>
              <p className="doc-subtitle">{doc.subtitle}</p>
            </header>

            <div className="node-stream">
              {doc.nodes.map((node) => (
                <NodeBlock
                  key={node.id}
                  node={node}
                  globalZoomLevel={zoomLevel}
                  localZoomOverride={localZooms[node.id] ?? null}
                  onSetLocalZoom={(lvl) => {
                    setLocalZooms((prev) => {
                      const next = { ...prev };
                      if (lvl === null) delete next[node.id];
                      else next[node.id] = lvl;
                      return next;
                    });
                  }}
                  incomingEdges={incomingEdgesByNodeId[node.id] ?? []}
                  nodeTagById={nodeTagById}
                  pendingPatch={pendingPatchByNodeId[node.id]}
                  rippleDepth={rippleState.depthByNodeId[node.id]}
                  rippleEpoch={rippleState.epoch}
                  isHighlighted={focusedNodeId === node.id}
                  onDisputeClaim={handleDisputeClaim}
                  onRestoreClaim={handleUndo}
                  onResolvePatch={handleResolvePatch}
                  onExpandConcept={handleExpandConcept}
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
          <kbd>+</kbd> / <kbd>-</kbd> semantic depth
        </span>
        <span className="hint-dot">·</span>
        <span>Click underlined terms for inline lenses</span>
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

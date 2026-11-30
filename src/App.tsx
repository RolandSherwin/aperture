import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { SpanId } from './core/types.ts';
import { createDagArchitectureDocument, DAG_ARCHITECTURE_RECORDING } from './data/dagArchitectureTrace.ts';
import { ReplayTransport } from './transport/replay.ts';
import { clearSelection, pointAt, readSelection } from './ui/domSelection.ts';
import { LivingParagraph } from './ui/LivingParagraph.tsx';
import { MicroBar } from './ui/MicroBar.tsx';
import {
  condenseTargets,
  dialStop,
  enclosingExpansion,
  pendingPatches,
  premiseMorphs,
  rippleWash,
  rootOf,
  selectionRanges,
  wordAt,
  type SpanRange,
} from './ui/paragraphModel.ts';
import { QuietFooter, type Theme } from './ui/QuietFooter.tsx';
import { SteerCapsule } from './ui/SteerCapsule.tsx';
import { useApertureSession } from './ui/useApertureSession.ts';
import { useHeightGlide } from './ui/useHeightGlide.ts';
import { usePinch } from './ui/usePinch.ts';

interface Selected {
  ranges: SpanRange[];
  rect: DOMRect;
  ceiling: number;
}

const replay = new ReplayTransport(DAG_ARCHITECTURE_RECORDING);

function isTyping(target: EventTarget | null): boolean {
  return target instanceof HTMLElement && (target.isContentEditable || ['INPUT', 'TEXTAREA'].includes(target.tagName));
}

export function App() {
  const session = useApertureSession(createDagArchitectureDocument, replay);
  const { doc, current, undo } = session;
  const [theme, setTheme] = useState<Theme>('dark');
  const [selected, setSelected] = useState<Selected | null>(null);
  const [steerId, setSteerId] = useState<SpanId | null>(null);
  const [previewStop, setPreviewStop] = useState<number | null>(null);
  const [cue, setCue] = useState(true);
  const promptRef = useRef<HTMLParagraphElement>(null);
  const hostRef = useRef<HTMLParagraphElement>(null);
  const glideRef = useRef<HTMLDivElement>(null);

  useHeightGlide(glideRef, doc);

  useEffect(() => {
    document.documentElement.dataset.theme = theme;
  }, [theme]);

  useEffect(() => {
    if (!cue) return;
    const dismiss = () => setCue(false);
    document.addEventListener('pointerdown', dismiss);
    document.addEventListener('keydown', dismiss);
    return () => {
      document.removeEventListener('pointerdown', dismiss);
      document.removeEventListener('keydown', dismiss);
    };
  }, [cue]);

  const settleSelection = useCallback(() => {
    clearSelection();
    setSelected(null);
  }, []);

  const expand = (ranges: SpanRange[]) => {
    settleSelection();
    void session.expand(ranges);
  };

  const condense = (ranges: SpanRange[]) => {
    settleSelection();
    void session.condense(ranges);
  };

  const reset = () => {
    session.reset();
    setSteerId(null);
    setPreviewStop(null);
    settleSelection();
  };

  const closeSteer = useCallback(() => {
    setSteerId(null);
    setPreviewStop(null);
  }, []);

  const syncSelection = useCallback(() => {
    const host = hostRef.current;
    const picked = host ? readSelection(host) : null;
    const ranges = picked ? selectionRanges(current(), picked.start, picked.end) : [];
    const ceiling = promptRef.current?.getBoundingClientRect().bottom ?? 0;
    setSelected(picked && ranges.length > 0 ? { ranges, rect: picked.rect, ceiling } : null);
  }, [current]);

  useEffect(() => {
    const later = () => requestAnimationFrame(syncSelection);
    const collapse = () => {
      if (window.getSelection()?.isCollapsed !== false) setSelected(null);
    };
    const shortcut = (event: KeyboardEvent) => {
      if (isTyping(event.target)) return;
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'z') {
        event.preventDefault();
        undo();
      }
    };
    document.addEventListener('selectionchange', collapse);
    document.addEventListener('pointerup', later);
    document.addEventListener('keyup', later);
    document.addEventListener('keydown', shortcut);
    window.addEventListener('scroll', later, { passive: true });
    window.addEventListener('resize', later);
    return () => {
      document.removeEventListener('selectionchange', collapse);
      document.removeEventListener('pointerup', later);
      document.removeEventListener('keyup', later);
      document.removeEventListener('keydown', shortcut);
      window.removeEventListener('scroll', later);
      window.removeEventListener('resize', later);
    };
  }, [syncSelection, undo]);

  usePinch((direction, x, y) => {
    const host = hostRef.current;
    if (!host) return;
    const latest = current();
    const picked = readSelection(host);
    const ranges = picked ? selectionRanges(latest, picked.start, picked.end) : [];
    const point = ranges.length === 0 ? pointAt(host, x, y) : null;
    if (direction === 'expand') {
      const word = point ? wordAt(latest, point) : null;
      const targets = ranges.length > 0 ? ranges : word ? [word] : [];
      if (targets.length > 0) expand(targets);
      return;
    }
    const enclosing = point ? enclosingExpansion(latest, point.spanId) : null;
    const targets = ranges.length > 0 ? condenseTargets(latest, ranges) : enclosing ? [enclosing] : [];
    if (targets.length > 0) condense(targets);
  });

  const pending = useMemo(() => pendingPatches(doc), [doc]);
  const previewCause = steerId !== null && previewStop !== null && previewStop > 0 ? steerId : null;
  const wash = useMemo(() => rippleWash(doc, previewCause), [doc, previewCause]);
  const morphs = useMemo(
    () => premiseMorphs(doc, steerId !== null && previewStop !== null ? { spanId: steerId, stop: previewStop } : null),
    [doc, steerId, previewStop],
  );
  const condensable = useMemo(() => (selected ? condenseTargets(doc, selected.ranges) : []), [doc, selected]);

  const steering = steerId
    ? {
        spanId: steerId,
        capsule: (
          <SteerCapsule
            key={steerId}
            span={doc.spans[steerId]}
            committed={dialStop(doc, steerId)}
            onPreview={setPreviewStop}
            onDial={(stop) => void session.dial(steerId, stop)}
            onObject={(text) => void session.object(steerId, text)}
            onClose={closeSteer}
          />
        ),
      }
    : null;

  return (
    <div className="stage">
      <main className="column">
        <p ref={promptRef} className="prompt">
          {doc.prompt}
        </p>
        <div ref={glideRef} className="glide">
          <LivingParagraph
            doc={doc}
            hostRef={hostRef}
            pending={pending}
            morphs={morphs}
            wash={wash}
            steering={steering}
            onPremise={setSteerId}
            onResolve={(patchId, decision) => void session.resolve(patchId, decision)}
          />
        </div>
      </main>
      {selected && (
        <MicroBar
          rect={selected.rect}
          ceiling={selected.ceiling}
          canCondense={condensable.length > 0}
          onExpand={() => expand(selected.ranges)}
          onCondense={() => condense(condensable)}
          onSteer={() => {
            setSteerId(rootOf(doc, selected.ranges[0].spanId));
            settleSelection();
          }}
        />
      )}
      <QuietFooter
        canUndo={session.canUndo}
        theme={theme}
        notice={session.notice}
        pendingCount={pending.size}
        cue={cue}
        onUndo={undo}
        onReset={reset}
        onTheme={() => setTheme((t) => (t === 'dark' ? 'light' : 'dark'))}
        onResolveAll={(decision) => void session.resolveAll(decision)}
      />
    </div>
  );
}

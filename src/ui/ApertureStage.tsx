import { useCallback, useEffect, useMemo, useRef, useState, type ComponentType, type ReactNode, type RefObject } from 'react';
import type { ApertureDocument, SpanId } from '../core/types.ts';
import { createDagArchitectureDocument, DAG_ARCHITECTURE_RECORDING } from '../data/dagArchitectureTrace.ts';
import { ReplayTransport } from '../transport/replay.ts';
import { pointAt, readSelection } from './domSelection.ts';
import { LivingParagraph } from './LivingParagraph.tsx';
import { MicroBar } from './MicroBar.tsx';
import {
  condenseTargets,
  dialStop,
  enclosingExpansion,
  leadSentence,
  pendingPatches,
  premiseMorphs,
  rippleWash,
  rootOf,
  selectionRanges,
  wordAt,
  type SpanRange,
} from './paragraphModel.ts';
import type { DialProps } from './PremiseDial.tsx';
import { QuietFooter, type Theme } from './QuietFooter.tsx';
import { SteerCapsule } from './SteerCapsule.tsx';
import { useApertureSession } from './useApertureSession.ts';
import { useHeightGlide } from './useHeightGlide.ts';
import { useParagraphSelection } from './useParagraphSelection.ts';
import { usePinch } from './usePinch.ts';

export interface StageView {
  doc: ApertureDocument;
  hostRef: RefObject<HTMLParagraphElement | null>;
  steerId: SpanId | null;
  previewStop: number | null;
}

interface ApertureStageProps {
  variant: string;
  dial?: ComponentType<DialProps>;
  decor?: (view: StageView) => ReactNode;
  collapsed?: boolean;
  onCondenseAll?: () => void;
  onUnfold?: () => void;
}

const replay = new ReplayTransport(DAG_ARCHITECTURE_RECORDING);

export function ApertureStage({ variant, dial, decor, collapsed = false, onCondenseAll, onUnfold }: ApertureStageProps) {
  const session = useApertureSession(createDagArchitectureDocument, replay);
  const { doc, current, undo } = session;
  const [theme, setTheme] = useState<Theme>('dark');
  const [steerId, setSteerId] = useState<SpanId | null>(null);
  const [previewStop, setPreviewStop] = useState<number | null>(null);
  const [cue, setCue] = useState(true);
  const promptRef = useRef<HTMLParagraphElement>(null);
  const hostRef = useRef<HTMLParagraphElement>(null);
  const glideRef = useRef<HTMLDivElement>(null);
  const { selected, settle } = useParagraphSelection(hostRef, promptRef, current, undo);
  const thesis = useMemo(() => (collapsed ? leadSentence(doc) : null), [collapsed, doc]);

  useHeightGlide(glideRef, thesis ?? doc);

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

  const expand = (ranges: SpanRange[]) => {
    settle();
    if (thesis) onUnfold?.();
    else void session.expand(ranges);
  };

  const condense = (ranges: SpanRange[]) => {
    settle();
    if (ranges.length > 0) void session.condense(ranges);
    else onCondenseAll?.();
  };

  const reset = () => {
    session.reset();
    setSteerId(null);
    setPreviewStop(null);
    settle();
    onUnfold?.();
  };

  const closeSteer = useCallback(() => {
    setSteerId(null);
    setPreviewStop(null);
  }, []);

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
      if (targets.length > 0 || thesis) expand(targets);
      return;
    }
    const enclosing = point ? enclosingExpansion(latest, point.spanId) : null;
    const targets = ranges.length > 0 ? condenseTargets(latest, ranges) : enclosing ? [enclosing] : [];
    if (targets.length > 0 || onCondenseAll) condense(targets);
  });

  const pending = useMemo(() => pendingPatches(doc), [doc]);
  const previewCause = steerId !== null && previewStop !== null && previewStop > 0 ? steerId : null;
  const wash = useMemo(() => rippleWash(doc, previewCause), [doc, previewCause]);
  const steered = useMemo(
    () => premiseMorphs(doc, steerId !== null && previewStop !== null ? { spanId: steerId, stop: previewStop } : null),
    [doc, steerId, previewStop],
  );
  const morphs = useMemo(() => (thesis ? new Map([...steered, [thesis.spanId, thesis.text]]) : steered), [steered, thesis]);
  const shifted = useMemo(() => new Set([...steered.keys(), ...pending.keys()]), [steered, pending]);
  const roots = useMemo(() => (thesis ? [thesis.spanId] : doc.rootIds), [doc.rootIds, thesis]);
  const condensable = useMemo(() => (selected ? condenseTargets(doc, selected.ranges) : []), [doc, selected]);

  const steering = steerId
    ? {
        spanId: steerId,
        capsule: (
          <SteerCapsule
            key={steerId}
            span={doc.spans[steerId]}
            committed={dialStop(doc, steerId)}
            dial={dial}
            onPreview={setPreviewStop}
            onDial={(stop) => void session.dial(steerId, stop)}
            onObject={(text) => void session.object(steerId, text)}
            onClose={closeSteer}
          />
        ),
      }
    : null;

  return (
    <div className={`stage is-${variant}`} data-collapsed={thesis ? '' : undefined}>
      <main className="column">
        <p ref={promptRef} className="prompt">
          {doc.prompt}
        </p>
        <div className="canvas">
          <div ref={glideRef} className="glide">
            <LivingParagraph
              doc={doc}
              roots={roots}
              hostRef={hostRef}
              pending={pending}
              morphs={morphs}
              shifted={shifted}
              wash={wash}
              steering={steering}
              onPremise={setSteerId}
              onResolve={(patchId, decision) => void session.resolve(patchId, decision)}
            />
          </div>
          {decor?.({ doc, hostRef, steerId, previewStop })}
        </div>
      </main>
      {selected && (
        <MicroBar
          rect={selected.rect}
          ceiling={selected.ceiling}
          canCondense={condensable.length > 0 || onCondenseAll !== undefined}
          onExpand={() => expand(selected.ranges)}
          onCondense={() => condense(condensable)}
          onSteer={() => {
            setSteerId(rootOf(doc, selected.ranges[0].spanId));
            settle();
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

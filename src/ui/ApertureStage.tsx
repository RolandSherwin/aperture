import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { DENSITIES, densityOf, paragraphRoots } from '../core/density.ts';
import type { ApertureDocument, SpanId } from '../core/types.ts';
import { createDagArchitectureDocument, DAG_ARCHITECTURE_RECORDING } from '../data/dagArchitectureTrace.ts';
import { ReplayTransport } from '../transport/replay.ts';
import { CausalThreads } from './CausalThreads.tsx';
import { COPY, type DialMode } from './copy.ts';
import { DetentDial } from './DetentDial.tsx';
import { DialCapsule } from './DialCapsule.tsx';
import { DialTrigger } from './DialTrigger.tsx';
import { LivingParagraph } from './LivingParagraph.tsx';
import { dialStop, pendingPatches, premiseMorphs, rippleWash, rootOf, type SpanRange } from './paragraphModel.ts';
import { QuietFooter, type Theme } from './QuietFooter.tsx';
import { useApertureSession } from './useApertureSession.ts';
import { useHeightGlide } from './useHeightGlide.ts';
import { useHoverTarget } from './useHoverTarget.ts';
import { useParagraphGestures } from './useParagraphGestures.ts';
import { useParagraphSelection } from './useParagraphSelection.ts';
import { wholeSpan } from './zoom.ts';
import './spaceshipConsole.css';

interface Dialing {
  ranges: SpanRange[];
  rootId: SpanId;
  mode: DialMode;
}

const replay = new ReplayTransport(DAG_ARCHITECTURE_RECORDING);
const still = () => {};

function inBounds(doc: ApertureDocument, ranges: SpanRange[]): boolean {
  return ranges.every((range) => range.end <= (doc.spans[range.spanId]?.text.length ?? -1));
}

function retarget(doc: ApertureDocument, dialing: Dialing | null): Dialing | null {
  if (!dialing) return null;
  if (paragraphRoots(doc).includes(dialing.rootId) && inBounds(doc, dialing.ranges)) return dialing;
  if (!doc.digest || dialing.mode !== 'zoom') return null;
  return { ranges: [wholeSpan(doc, doc.digest.spanId)], rootId: doc.digest.spanId, mode: 'zoom' };
}

export function ApertureStage() {
  const session = useApertureSession(createDagArchitectureDocument, replay);
  const { doc, current, undo, zoom, densify } = session;
  const [theme, setTheme] = useState<Theme>('dark');
  const [dialing, setDialing] = useState<Dialing | null>(null);
  const [previewStop, setPreviewStop] = useState<number | null>(null);
  const [cue, setCue] = useState(true);
  const promptRef = useRef<HTMLParagraphElement>(null);
  const hostRef = useRef<HTMLParagraphElement>(null);
  const glideRef = useRef<HTMLDivElement>(null);
  const { selected, settle } = useParagraphSelection(hostRef, promptRef, current, undo);
  const { hovered, hold, release } = useHoverTarget(hostRef, current, doc);
  const target = useMemo(() => retarget(doc, dialing), [doc, dialing]);

  useHeightGlide(glideRef, doc);
  useParagraphGestures(hostRef, { current, settle, zoom, densify });

  useEffect(() => {
    if (target === dialing) return;
    setDialing(target);
    setPreviewStop(null);
  }, [target, dialing]);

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

  const summon = useCallback(
    (ranges: SpanRange[], mode: DialMode) => {
      setDialing({ ranges, rootId: rootOf(current(), ranges[ranges.length - 1].spanId), mode });
      setPreviewStop(null);
      settle();
    },
    [current, settle],
  );

  const close = useCallback(() => {
    setDialing(null);
    setPreviewStop(null);
  }, []);

  const reset = () => {
    session.reset();
    close();
    settle();
  };

  const steerPreviewId = target?.mode === 'steer' && previewStop !== null ? target.rootId : null;
  const pending = useMemo(() => pendingPatches(doc), [doc]);
  const wash = useMemo(() => rippleWash(doc, steerPreviewId && previewStop ? steerPreviewId : null), [doc, steerPreviewId, previewStop]);
  const morphs = useMemo(
    () => premiseMorphs(doc, steerPreviewId && previewStop !== null ? { spanId: steerPreviewId, stop: previewStop } : null),
    [doc, steerPreviewId, previewStop],
  );
  const shifted = useMemo(() => new Set([...morphs.keys(), ...pending.keys()]), [morphs, pending]);
  const roots = useMemo(() => paragraphRoots(doc), [doc]);
  const trigger = selected ? { ranges: selected.ranges, rect: selected.rect } : hovered;

  const steering = target
    ? {
        spanId: target.rootId,
        capsule: (
          <DialCapsule
            key={target.rootId}
            span={doc.spans[target.rootId]}
            mode={target.mode}
            committed={dialStop(doc, target.rootId)}
            onMode={(mode) => setDialing({ ...target, mode })}
            onPreview={setPreviewStop}
            onZoom={(direction) => void zoom(target.ranges, direction)}
            onSteer={(stop) => void session.dial(target.rootId, stop)}
            onDirect={(text) => void session.direct(target.rootId, text)}
            onClose={close}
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
        <div className="density-handle" data-control="">
          <DetentDial
            label={COPY.densityLabel}
            stops={DENSITIES.map((level) => COPY.densities[level])}
            committed={DENSITIES.indexOf(densityOf(doc))}
            onPreview={still}
            onCommit={(stop) => void densify(DENSITIES[stop])}
          />
        </div>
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
              onSummon={(spanId, mode) => summon([wholeSpan(current(), spanId)], mode)}
              onResolve={(patchId, decision) => void session.resolve(patchId, decision)}
            />
          </div>
          <CausalThreads
            doc={doc}
            hostRef={hostRef}
            steerId={target && target.mode !== 'zoom' ? target.rootId : null}
            previewStop={previewStop}
          />
        </div>
      </main>
      {trigger && !target && (
        <DialTrigger rect={trigger.rect} onHold={hold} onRelease={release} onSummon={() => summon(trigger.ranges, 'zoom')} />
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

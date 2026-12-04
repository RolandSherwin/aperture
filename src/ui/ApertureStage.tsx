import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { paragraphRoots } from '../core/density.ts';
import { liveFolds } from '../core/forkResearch.ts';
import type { ApertureDocument, SpanId } from '../core/types.ts';
import { createDagArchitectureDocument } from '../data/dagArchitectureTrace.ts';
import { CausalThreads } from './CausalThreads.tsx';
import type { DialMode, StageMode } from './copy.ts';
import { DialCapsule } from './DialCapsule.tsx';
import { ForkDrawer } from './ForkDrawer.tsx';
import { LivingParagraph } from './LivingParagraph.tsx';
import { PromptLine } from './PromptLine.tsx';
import { dialStop, pendingPatches, premiseMorphs, rippleWash } from './paragraphModel.ts';
import { QuietFooter, type Theme } from './QuietFooter.tsx';
import { RadialDial } from './RadialDial.tsx';
import type { RadialAction, RadialSector } from './radialSectors.ts';
import { useApertureSession } from './useApertureSession.ts';
import { flashWords, useOpInk } from './useOpInk.ts';
import { useForkResearch } from './useForkResearch.ts';
import { useHeightGlide } from './useHeightGlide.ts';
import { useParagraphGestures } from './useParagraphGestures.ts';
import { useParagraphSelection } from './useParagraphSelection.ts';
import { useRadialGesture, type RadialTarget } from './useRadialGesture.ts';
import { useStageMode } from './useStageMode.ts';
import './spaceshipConsole.css';

interface Dialing {
  rootId: SpanId;
  mode: DialMode;
}

function retarget(doc: ApertureDocument, dialing: Dialing | null): Dialing | null {
  return dialing && paragraphRoots(doc).includes(dialing.rootId) ? dialing : null;
}

export function ApertureStage() {
  const [initial] = useState(createDagArchitectureDocument);
  const origin = useRef(initial);
  const createDocument = useCallback(() => origin.current, []);
  const { mode, setMode, asking, generate, transport } = useStageMode();
  const session = useApertureSession(createDocument, transport);
  const { doc, current, undo, zoom, densify } = session;
  const [theme, setTheme] = useState<Theme>('dark');
  const [dialing, setDialing] = useState<Dialing | null>(null);
  const [previewStop, setPreviewStop] = useState<number | null>(null);
  const [peekId, setPeekId] = useState<string | null>(null);
  const [cue, setCue] = useState(true);
  const hostRef = useRef<HTMLParagraphElement>(null);
  const glideRef = useRef<HTMLDivElement>(null);
  const { settle } = useParagraphSelection(undo);
  const forks = useForkResearch({ current, transport, track: session.track, fold: session.fold, notify: session.notify });
  const radial = useRadialGesture(hostRef, current);
  const target = useMemo(() => retarget(doc, dialing), [doc, dialing]);

  useHeightGlide(glideRef, doc);
  useParagraphGestures(hostRef, { current, settle, zoom, densify });
  useOpInk(hostRef, session.ops, session.landing, doc);

  const cancel = session.cancel;
  useEffect(() => {
    const onEscape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') cancel();
    };
    window.addEventListener('keydown', onEscape);
    return () => window.removeEventListener('keydown', onEscape);
  }, [cancel]);

  useEffect(() => {
    if (target === dialing) return;
    setDialing(target);
    setPreviewStop(null);
  }, [target, dialing]);

  useEffect(() => {
    document.documentElement.dataset.theme = theme;
  }, [theme]);

  const close = useCallback(() => {
    setDialing(null);
    setPreviewStop(null);
  }, []);

  const redirect = useCallback(
    (rootId: SpanId) => {
      setDialing({ rootId, mode: current().spans[rootId].alternatives.length > 0 ? 'steer' : 'direct' });
      setPreviewStop(null);
    },
    [current],
  );

  const opening = radial.opening;
  const closeRadial = radial.close;
  const commitRadial = useCallback(
    (action: RadialAction) => {
      if (!opening) return;
      const moves = {
        expand: ({ ranges }: RadialTarget) => void zoom(ranges, 'expand', action.depth),
        condense: ({ ranges }: RadialTarget) => void (action.depth === 2 ? densify('statement') : zoom(ranges, 'condense')),
        redirect: ({ sentenceId }: RadialTarget) => redirect(sentenceId),
        fork: ({ sentenceId }: RadialTarget) => void forks.launch(sentenceId),
      } satisfies Record<RadialSector, (target: RadialTarget) => void>;
      flashWords(hostRef.current, opening.target.ranges);
      setCue(false);
      closeRadial();
      settle();
      moves[action.sector](opening.target);
    },
    [opening, closeRadial, settle, zoom, densify, redirect, forks.launch],
  );

  const reset = () => {
    forks.cancelAll();
    session.reset();
    close();
    closeRadial();
    setPeekId(null);
    settle();
  };

  const restart = (doc: ApertureDocument) => {
    origin.current = doc;
    reset();
  };

  const switchMode = (next: StageMode) => {
    if (next === mode) return;
    setMode(next);
    if (next === 'demo') restart(createDagArchitectureDocument());
  };

  const ask = (question: string) =>
    session.track({ kind: 'generate', target: 'paragraph' }, (signal) => generate(question, signal)).then((generated) => {
      if (generated) restart(generated);
    });

  const steerPreviewId = target?.mode === 'steer' && previewStop !== null ? target.rootId : null;
  const pending = useMemo(() => pendingPatches(doc), [doc]);
  const wash = useMemo(() => rippleWash(doc, steerPreviewId && previewStop ? steerPreviewId : null), [doc, steerPreviewId, previewStop]);
  const morphs = useMemo(
    () => premiseMorphs(doc, steerPreviewId && previewStop !== null ? { spanId: steerPreviewId, stop: previewStop } : null),
    [doc, steerPreviewId, previewStop],
  );
  const shifted = useMemo(() => new Set([...morphs.keys(), ...pending.keys()]), [morphs, pending]);
  const roots = useMemo(() => paragraphRoots(doc), [doc]);
  const folds = useMemo(() => liveFolds(doc), [doc]);
  const peeked = doc.folds.find((fold) => fold.id === peekId && fold.state === 'folded') ?? null;
  const closePeek = useCallback(() => setPeekId(null), []);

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
            onSteer={(stop) => void session.dial(target.rootId, stop)}
            onDirect={(text) => void session.direct(target.rootId, text)}
            onClose={close}
          />
        ),
      }
    : null;

  return (
    <div className={peeked ? 'stage has-drawer' : 'stage'}>
      <main className="column">
        <PromptLine prompt={doc.prompt} asking={asking} editable={mode === 'live'} onAsk={(question) => void ask(question)} />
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
              beamId={opening?.target.sentenceId ?? null}
              forks={forks.board}
              folds={folds}
              steering={steering}
              onResolve={(patchId, decision) => void session.resolve(patchId, decision)}
              onPeek={setPeekId}
            />
          </div>
          <CausalThreads doc={doc} hostRef={hostRef} steerId={target?.rootId ?? null} previewStop={previewStop} />
        </div>
      </main>
      {opening && (
        <RadialDial x={opening.x} y={opening.y} held={opening.held} onCommit={commitRadial} onClose={closeRadial} />
      )}
      {peeked && (
        <ForkDrawer
          key={peeked.id}
          fold={peeked}
          span={doc.spans[peeked.report.spanId]}
          onRevert={(foldId) => void session.unfold(foldId)}
          onClose={closePeek}
        />
      )}
      <QuietFooter
        canUndo={session.canUndo}
        theme={theme}
        notice={session.notice}
        ops={session.ops}
        mode={mode}
        pendingCount={pending.size}
        cue={cue}
        onUndo={undo}
        onReset={reset}
        onTheme={() => setTheme((t) => (t === 'dark' ? 'light' : 'dark'))}
        onMode={switchMode}
        onResolveAll={(decision) => void session.resolveAll(decision)}
      />
    </div>
  );
}

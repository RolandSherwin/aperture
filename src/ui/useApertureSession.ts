import { useCallback, useRef, useState } from 'react';
import { DENSITIES, densityOf, type Density } from '../core/density.ts';
import { foldSideBranch, revertSideBranch } from '../core/forkResearch.ts';
import { undoDocument } from '../core/history.ts';
import { OpHalted, OpQueue, requireChange, type Op, type OpIntent } from '../core/opQueue.ts';
import { applyRipple, dialAlternative, resolveAllPatches, resolvePatch } from '../core/ripple.ts';
import type { ApertureDocument, SideBranchReport, SpanId } from '../core/types.ts';
import { LiveBridgeError } from '../transport/live.ts';
import type { ApertureTransport } from '../transport/types.ts';
import { COPY } from './copy.ts';
import type { SpanRange } from './paragraphModel.ts';
import { applyZoom, towardDensity, wholeSpan, zoomMove, type ZoomDirection } from './zoom.ts';

interface Session {
  doc: ApertureDocument;
  marks: number[];
}

export interface Notice {
  text: string;
  degraded: boolean;
}

export interface Landing {
  seq: number;
  target: OpIntent['target'];
}

function noticeOf(error: unknown): Notice | null {
  if (error instanceof OpHalted) return error.halt === 'timeout' ? { text: COPY.timedOut, degraded: true } : null;
  const text = error instanceof Error ? error.message : String(error);
  return { text, degraded: error instanceof LiveBridgeError };
}

export function useApertureSession(createDocument: () => ApertureDocument, transport: ApertureTransport) {
  const [session, setSession] = useState<Session>(() => ({ doc: createDocument(), marks: [] }));
  const [notice, setNotice] = useState<Notice | null>(null);
  const [ops, setOps] = useState<Op[]>([]);
  const [landing, setLanding] = useState<Landing | null>(null);
  const sessionRef = useRef(session);
  const chain = useRef<Promise<void>>(Promise.resolve());
  const [queue] = useState(() => new OpQueue(setOps));

  const store = useCallback((next: Session) => {
    sessionRef.current = next;
    setSession(next);
  }, []);

  const follow = useCallback(
    async <T,>(op: Op, work: (signal: AbortSignal) => Promise<T>): Promise<T | null> => {
      try {
        const value = await queue.run(op, work);
        setNotice(null);
        setLanding({ seq: op.seq, target: op.target });
        return value;
      } catch (error) {
        setNotice(noticeOf(error));
        return null;
      }
    },
    [queue],
  );

  const track = useCallback(
    <T,>(intent: OpIntent, work: (signal: AbortSignal) => Promise<T>) => follow(queue.begin(intent), work),
    [queue, follow],
  );

  const act = useCallback(
    (label: string, intent: OpIntent | null, step: (current: ApertureDocument) => Promise<ApertureDocument>) => {
      const op = intent && queue.begin(intent);
      const run = async () => {
        const before = sessionRef.current;
        const compute = async () => requireChange(before.doc, await step(before.doc), label);
        const next = op
          ? await follow(op, compute)
          : await compute().then(
              (doc) => (setNotice(null), doc),
              (error: unknown) => (setNotice(noticeOf(error)), null),
            );
        if (next) store({ doc: next, marks: [...before.marks, before.doc.history.length] });
      };
      chain.current = chain.current.then(run);
      return chain.current;
    },
    [queue, store, follow],
  );

  const zoom = useCallback(
    (ranges: SpanRange[], direction: ZoomDirection, steps = 1) =>
      act(direction, { kind: direction, target: ranges }, async (current) => {
        let next = current;
        for (let step = 0; step < steps; step++) next = await applyZoom(next, zoomMove(next, ranges, direction), transport);
        return next;
      }),
    [act, transport],
  );

  const densify = useCallback(
    (level: Density) => {
      const kind = DENSITIES.indexOf(level) > DENSITIES.indexOf(densityOf(sessionRef.current.doc)) ? 'expand' : 'condense';
      return act(level, { kind, target: 'paragraph' }, (current) => towardDensity(current, level, transport));
    },
    [act, transport],
  );

  const dial = useCallback(
    (spanId: SpanId, stop: number) =>
      act(`dial ${spanId}`, { kind: 'redirect', target: [wholeSpan(sessionRef.current.doc, spanId)] }, async (current) => {
        const span = current.spans[spanId];
        const value = stop / span.alternatives.length;
        const alternative = dialAlternative(span, value);
        const proposals = alternative
          ? await transport.proposeRipple(current, spanId, { kind: 'alternative', alternativeId: alternative.id })
          : [];
        return applyRipple(current, { causeSpanId: spanId, label: `dial ${spanId} to ${stop}`, dialValue: value, proposals });
      }),
    [act, transport],
  );

  const direct = useCallback(
    (spanId: SpanId, text: string) =>
      act(`direct ${spanId}`, { kind: 'redirect', target: [wholeSpan(sessionRef.current.doc, spanId)] }, async (current) => {
        const proposals = await transport.proposeRipple(current, spanId, { kind: 'objection', text });
        const premise = await transport.rewritePremise(current, spanId, text);
        return applyRipple(current, { causeSpanId: spanId, label: `direct ${spanId}`, dialValue: null, premise, proposals });
      }),
    [act, transport],
  );

  const resolve = useCallback(
    (patchId: string, decision: 'accepted' | 'rejected') =>
      act(`resolve ${patchId}`, null, async (current) => resolvePatch(current, patchId, decision)),
    [act],
  );

  const resolveAll = useCallback(
    (decision: 'accepted' | 'rejected') => act(`resolve all`, null, async (current) => resolveAllPatches(current, decision)),
    [act],
  );

  const fold = useCallback(
    (report: SideBranchReport) => act(`fold ${report.spanId}`, null, async (current) => foldSideBranch(current, report)),
    [act],
  );

  const unfold = useCallback(
    (foldId: string) => act(`revert ${foldId}`, null, async (current) => revertSideBranch(current, foldId)),
    [act],
  );

  const cancel = useCallback(() => {
    queue.cancel();
  }, [queue]);

  const undo = useCallback(() => {
    queue.cancel();
    const s = sessionRef.current;
    const mark = s.marks.at(-1);
    if (mark !== undefined) {
      let restored = s.doc;
      while (restored.history.length > mark) restored = undoDocument(restored);
      store({ doc: restored, marks: s.marks.slice(0, -1) });
    }
    setNotice(null);
  }, [queue, store]);

  const reset = useCallback(() => {
    queue.cancel();
    store({ doc: createDocument(), marks: [] });
    setNotice(null);
  }, [queue, createDocument, store]);

  const notify = useCallback((text: string) => setNotice({ text, degraded: false }), []);

  const current = useCallback(() => sessionRef.current.doc, []);

  return {
    doc: session.doc,
    canUndo: session.marks.length > 0,
    notice,
    ops,
    landing,
    notify,
    current,
    track,
    cancel,
    zoom,
    densify,
    dial,
    direct,
    resolve,
    resolveAll,
    fold,
    unfold,
    undo,
    reset,
  };
}

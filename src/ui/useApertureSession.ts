import { useCallback, useRef, useState } from 'react';
import { foldSideBranch, revertSideBranch } from '../core/forkResearch.ts';
import { undoDocument } from '../core/history.ts';
import { applyRipple, dialAlternative, resolveAllPatches, resolvePatch } from '../core/ripple.ts';
import type { Density } from '../core/density.ts';
import type { ApertureDocument, SideBranchReport, SpanId } from '../core/types.ts';
import type { ApertureTransport } from '../transport/types.ts';
import type { SpanRange } from './paragraphModel.ts';
import { applyZoom, towardDensity, zoomMove, type ZoomDirection } from './zoom.ts';

interface Session {
  doc: ApertureDocument;
  marks: number[];
}

export function useApertureSession(createDocument: () => ApertureDocument, transport: ApertureTransport) {
  const [session, setSession] = useState<Session>(() => ({ doc: createDocument(), marks: [] }));
  const [notice, setNotice] = useState<string | null>(null);
  const [inFlight, setInFlight] = useState(0);
  const sessionRef = useRef(session);
  const queue = useRef<Promise<void>>(Promise.resolve());

  const store = useCallback((next: Session) => {
    sessionRef.current = next;
    setSession(next);
  }, []);

  const act = useCallback(
    (step: (current: ApertureDocument) => Promise<ApertureDocument>) => {
      const run = async () => {
        const before = sessionRef.current;
        setInFlight((n) => n + 1);
        try {
          const next = await step(before.doc);
          if (sessionRef.current === before && next !== before.doc) {
            store({ doc: next, marks: [...before.marks, before.doc.history.length] });
          }
          setNotice(null);
        } catch (error) {
          setNotice(error instanceof Error ? error.message : String(error));
        } finally {
          setInFlight((n) => n - 1);
        }
      };
      queue.current = queue.current.then(run);
      return queue.current;
    },
    [store],
  );

  const zoom = useCallback(
    (ranges: SpanRange[], direction: ZoomDirection, steps = 1) =>
      act(async (current) => {
        let next = current;
        for (let step = 0; step < steps; step++) next = await applyZoom(next, zoomMove(next, ranges, direction), transport);
        return next;
      }),
    [act, transport],
  );

  const densify = useCallback(
    (level: Density) => act((current) => towardDensity(current, level, transport)),
    [act, transport],
  );

  const dial = useCallback(
    (spanId: SpanId, stop: number) =>
      act(async (current) => {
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
      act(async (current) => {
        const proposals = await transport.proposeRipple(current, spanId, { kind: 'objection', text });
        const premise = await transport.rewritePremise(current, spanId, text);
        return applyRipple(current, { causeSpanId: spanId, label: `direct ${spanId}`, dialValue: null, premise, proposals });
      }),
    [act, transport],
  );

  const resolve = useCallback(
    (patchId: string, decision: 'accepted' | 'rejected') => act(async (current) => resolvePatch(current, patchId, decision)),
    [act],
  );

  const resolveAll = useCallback(
    (decision: 'accepted' | 'rejected') => act(async (current) => resolveAllPatches(current, decision)),
    [act],
  );

  const fold = useCallback((report: SideBranchReport) => act(async (current) => foldSideBranch(current, report)), [act]);

  const unfold = useCallback((foldId: string) => act(async (current) => revertSideBranch(current, foldId)), [act]);

  const undo = useCallback(() => {
    const s = sessionRef.current;
    const mark = s.marks.at(-1);
    if (mark !== undefined) {
      let restored = s.doc;
      while (restored.history.length > mark) restored = undoDocument(restored);
      store({ doc: restored, marks: s.marks.slice(0, -1) });
    }
    setNotice(null);
  }, [store]);

  const reset = useCallback(() => {
    store({ doc: createDocument(), marks: [] });
    setNotice(null);
  }, [createDocument, store]);

  const current = useCallback(() => sessionRef.current.doc, []);

  return {
    doc: session.doc,
    canUndo: session.marks.length > 0,
    notice,
    busy: inFlight > 0,
    notify: setNotice,
    current,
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

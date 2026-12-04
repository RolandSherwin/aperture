import { useCallback, useRef, useState } from 'react';
import { undoDocument } from '../core/history.ts';
import { applyRipple, dialAlternative, resolveAllPatches, resolvePatch } from '../core/ripple.ts';
import type { Density } from '../core/density.ts';
import type { ApertureDocument, SpanId } from '../core/types.ts';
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
  const sessionRef = useRef(session);
  sessionRef.current = session;
  const busy = useRef(false);

  const act = useCallback(async (step: (current: ApertureDocument) => Promise<ApertureDocument>) => {
    if (busy.current) return;
    busy.current = true;
    const before = sessionRef.current.doc;
    try {
      const next = await step(before);
      setSession((s) => (s.doc === before && next !== before ? { doc: next, marks: [...s.marks, before.history.length] } : s));
      setNotice(null);
    } catch (error) {
      setNotice(error instanceof Error ? error.message : String(error));
    } finally {
      busy.current = false;
    }
  }, []);

  const zoom = useCallback(
    (ranges: SpanRange[], direction: ZoomDirection) =>
      act((current) => applyZoom(current, zoomMove(current, ranges, direction), transport)),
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

  const undo = useCallback(() => {
    setSession((s) => {
      const mark = s.marks.at(-1);
      if (mark === undefined) return s;
      let restored = s.doc;
      while (restored.history.length > mark) restored = undoDocument(restored);
      return { doc: restored, marks: s.marks.slice(0, -1) };
    });
    setNotice(null);
  }, []);

  const reset = useCallback(() => {
    setSession({ doc: createDocument(), marks: [] });
    setNotice(null);
  }, [createDocument]);

  const current = useCallback(() => sessionRef.current.doc, []);

  return {
    doc: session.doc,
    canUndo: session.marks.length > 0,
    notice,
    current,
    zoom,
    densify,
    dial,
    direct,
    resolve,
    resolveAll,
    undo,
    reset,
  };
}

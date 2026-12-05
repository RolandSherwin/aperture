import { useEffect, useState } from 'react';
import type { Op } from '../core/opQueue.ts';
import { COPY } from './copy.ts';

const TICK_MS = 100;

export function OpPill({ ops }: { ops: Op[] }) {
  const [now, setNow] = useState(() => performance.now());
  const op = ops.at(-1);

  useEffect(() => {
    if (!op) return;
    setNow(performance.now());
    const timer = window.setInterval(() => setNow(performance.now()), TICK_MS);
    return () => window.clearInterval(timer);
  }, [op]);

  if (!op) return null;
  const elapsed = Math.max(0, now - op.startedAt) / 1000;
  return (
    <span className="op-pill" data-op={op.kind}>
      <span className="op-pill-stage">{COPY.opStages[op.kind]}</span>
      <span className="op-pill-dot" aria-hidden>
        ·
      </span>
      <span className="op-pill-time" aria-hidden>
        {elapsed.toFixed(1)}s
      </span>
      <span className="op-pill-dot" aria-hidden>
        ·
      </span>
      <span className="op-pill-cancel">{COPY.escToCancel}</span>
    </span>
  );
}

import { useCallback, useRef, useState } from 'react';
import { OpHalted, OpQueue, requireChange, type Op, type OpIntent } from '../core/opQueue.ts';
import { changedParagraphIds, undoPlan, type LivingPlan, type ParagraphId } from '../core/plan.ts';
import { reconcilePlan } from '../core/reconcile.ts';
import { wholePlanZoom, zoomParagraphs, type ZoomDirection, type ZoomStep } from '../core/zoom.ts';
import { LiveBridgeError } from '../transport/live.ts';
import type { PlanTransport } from '../transport/types.ts';
import { COPY } from './copy.ts';

export interface Notice {
  text: string;
  tone: 'info' | 'error';
  recoverable: boolean;
}

export interface Landing {
  seq: number;
  changedIds: ParagraphId[];
}

interface Outcome {
  plan: LivingPlan;
  changedIds: ParagraphId[];
  summary?: string;
}

type Step = (current: LivingPlan, signal: AbortSignal) => Promise<Outcome>;

function noticeOf(error: unknown): Notice | null {
  if (error instanceof OpHalted) return error.halt === 'timeout' ? { text: COPY.timedOut, tone: 'error', recoverable: true } : null;
  const text = error instanceof Error ? error.message : String(error);
  return { text, tone: 'error', recoverable: error instanceof LiveBridgeError };
}

function stepFor(current: LivingPlan, target: readonly ParagraphId[] | 'plan', direction: ZoomDirection): ZoomStep {
  if (target !== 'plan') return { targetIds: [...target], scope: 'paragraphs' };
  const step = wholePlanZoom(current, direction);
  if (!step) throw new Error(COPY.alreadyOneSentence);
  return step;
}

export function usePlanSession(createOrigin: () => LivingPlan, transport: PlanTransport) {
  const origin = useRef<LivingPlan | null>(null);
  origin.current ??= createOrigin();
  const [plan, setPlan] = useState(origin.current);
  const [notice, setNotice] = useState<Notice | null>(null);
  const [ops, setOps] = useState<Op[]>([]);
  const [landing, setLanding] = useState<Landing | null>(null);
  const planRef = useRef(plan);
  const chain = useRef<Promise<void>>(Promise.resolve());
  const [queue] = useState(() => new OpQueue(setOps));

  const store = useCallback((next: LivingPlan) => {
    planRef.current = next;
    setPlan(next);
  }, []);

  const run = useCallback(
    (intent: OpIntent, step: Step) => {
      const op = queue.begin(intent);
      const work = async () => {
        try {
          const outcome = await queue.run(op, async (signal) => {
            const current = planRef.current;
            const result = await step(current, signal);
            requireChange(current, result.plan, COPY.opStages[intent.kind]);
            return result;
          });
          if (intent.kind === 'generate') origin.current = outcome.plan;
          store(outcome.plan);
          setLanding({ seq: op.seq, changedIds: outcome.changedIds });
          setNotice(outcome.summary ? { text: outcome.summary, tone: 'info', recoverable: false } : null);
        } catch (error) {
          setNotice(noticeOf(error));
        }
      };
      chain.current = chain.current.then(work);
      return chain.current;
    },
    [queue, store],
  );

  const zoom = useCallback(
    (target: readonly ParagraphId[] | 'plan', direction: ZoomDirection) =>
      run({ kind: direction === 'in' ? 'zoom-in' : 'zoom-out', target }, async (current, signal) => {
        const step = stepFor(current, target, direction);
        const next = zoomParagraphs(current, step.targetIds, direction, await transport.zoom(current, step, direction, signal));
        return { plan: next, changedIds: changedParagraphIds(current, next) };
      }),
    [run, transport],
  );

  const reconcile = useCallback(
    (selectedIds: ParagraphId[], highlight: string, thought: string) =>
      run({ kind: 'reconcile', target: 'plan', focus: selectedIds }, async (current, signal) => {
        const reply = await transport.reconcile(current, { selectedIds, highlight, thought }, signal);
        return { ...reconcilePlan(current, selectedIds, thought, reply.updates), summary: reply.summary };
      }),
    [run, transport],
  );

  const restart = useCallback(
    (next: LivingPlan) => {
      queue.cancel();
      origin.current = next;
      store(next);
      setNotice(null);
    },
    [queue, store],
  );

  const generate = useCallback(
    (write: (signal: AbortSignal) => Promise<LivingPlan>) =>
      run({ kind: 'generate', target: 'plan' }, async (current, signal) => {
        const next = await write(signal);
        return { plan: next, changedIds: changedParagraphIds(current, next) };
      }),
    [run],
  );

  const cancel = useCallback(() => {
    queue.cancel();
  }, [queue]);

  const undo = useCallback(() => {
    queue.cancel();
    store(undoPlan(planRef.current));
    setNotice(null);
  }, [queue, store]);

  const reset = useCallback(() => {
    if (origin.current) restart(origin.current);
  }, [restart]);

  const notify = useCallback((text: string) => setNotice({ text, tone: 'info', recoverable: false }), []);

  return {
    plan,
    canUndo: plan.history.length > 0,
    notice,
    ops,
    landing,
    zoom,
    reconcile,
    generate,
    restart,
    cancel,
    undo,
    reset,
    notify,
  };
}

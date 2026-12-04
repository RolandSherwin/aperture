import { useCallback, useEffect, useRef, useState } from 'react';
import { advanceFork, FORK_STAGES, launchFork, settleFork, type ForkBoard } from '../core/forkResearch.ts';
import type { OpIntent } from '../core/opQueue.ts';
import type { ApertureDocument, SideBranchReport, SpanId } from '../core/types.ts';
import type { ApertureTransport } from '../transport/types.ts';
import { wholeSpan } from './zoom.ts';

interface ForkResearchDeps {
  current: () => ApertureDocument;
  transport: ApertureTransport;
  track: <T>(intent: OpIntent, work: (signal: AbortSignal) => Promise<T>) => Promise<T | null>;
  fold: (report: SideBranchReport) => Promise<void>;
  notify: (message: string) => void;
}

const STAGE_MS = 470;

const pause = (ms: number) => new Promise<void>((resolve) => window.setTimeout(resolve, ms));

export function useForkResearch({ current, transport, track, fold, notify }: ForkResearchDeps) {
  const [board, setBoard] = useState<ForkBoard>({});
  const boardRef = useRef(board);
  const generation = useRef(0);

  const update = useCallback((next: ForkBoard) => {
    boardRef.current = next;
    setBoard(next);
  }, []);

  const launch = useCallback(
    async (spanId: SpanId) => {
      const run = generation.current;
      const live = () => generation.current === run;
      try {
        update(launchFork(boardRef.current, spanId));
      } catch (error) {
        notify(error instanceof Error ? error.message : String(error));
        return;
      }
      const doc = current();
      const [report] = await Promise.all([
        track({ kind: 'fork', target: [wholeSpan(doc, spanId)] }, () => transport.forkResearch(doc, spanId)),
        pause(STAGE_MS),
      ]);
      for (let stage = 1; report && stage < FORK_STAGES.length && live(); stage++) {
        update(advanceFork(boardRef.current, spanId));
        await pause(STAGE_MS);
      }
      if (report && live()) await fold(report);
      if (live()) update(settleFork(boardRef.current, spanId));
    },
    [current, transport, track, fold, notify, update],
  );

  const cancelAll = useCallback(() => {
    generation.current += 1;
    update({});
  }, [update]);

  useEffect(() => () => void (generation.current += 1), []);

  return { board, launch, cancelAll };
}

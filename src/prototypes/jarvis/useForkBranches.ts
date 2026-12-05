import { useCallback, useEffect, useRef, useState } from 'react';
import { FORK_STAGE_MS, FORK_STAGES, nextForkState, type ForkState, type ForkTarget } from './forks.ts';

type ForkStates = Partial<Record<ForkTarget, ForkState>>;

export function useForkBranches() {
  const [states, setStates] = useState<ForkStates>({});
  const timers = useRef(new Map<ForkTarget, number>());

  const stop = useCallback((target: ForkTarget) => {
    window.clearInterval(timers.current.get(target));
    timers.current.delete(target);
  }, []);

  const launch = useCallback(
    (target: ForkTarget) => {
      if (timers.current.has(target)) return;
      setStates((all) => ({ ...all, [target]: FORK_STAGES[0] }));
      let steps = 0;
      const timer = window.setInterval(() => {
        steps += 1;
        setStates((all) => ({ ...all, [target]: nextForkState(all[target] ?? 'idle') }));
        if (steps === FORK_STAGES.length) stop(target);
      }, FORK_STAGE_MS);
      timers.current.set(target, timer);
    },
    [stop],
  );

  const revert = useCallback(
    (target: ForkTarget) => {
      stop(target);
      setStates((all) => ({ ...all, [target]: 'idle' }));
    },
    [stop],
  );

  useEffect(() => {
    const running = timers.current;
    return () => running.forEach((timer) => window.clearInterval(timer));
  }, []);

  const stateOf = useCallback((target: ForkTarget): ForkState => states[target] ?? 'idle', [states]);

  return { stateOf, launch, revert };
}

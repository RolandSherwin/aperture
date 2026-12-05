import { useCallback, useEffect, useState } from 'react';
import type { LivingPlan } from '../core/plan.ts';
import { COLLAB_RECORDING } from '../data/collabPlan.ts';
import { LiveTransport, probeLive } from '../transport/live.ts';
import { ReplayTransport } from '../transport/replay.ts';
import type { StageMode } from './copy.ts';

const replay = new ReplayTransport(COLLAB_RECORDING);
const live = new LiveTransport();

export function useStageMode() {
  const [mode, setMode] = useState<StageMode>('demo');

  useEffect(() => {
    let mounted = true;
    void probeLive().then((health) => mounted && health && setMode('live'));
    return () => void (mounted = false);
  }, []);

  const write = useCallback((question: string, signal: AbortSignal): Promise<LivingPlan> => live.generate(question, signal), []);

  return { mode, setMode, write, transport: mode === 'live' ? live : replay };
}

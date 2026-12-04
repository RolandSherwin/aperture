import { useCallback, useEffect, useState } from 'react';
import type { ApertureDocument } from '../core/types.ts';
import { DAG_ARCHITECTURE_RECORDING } from '../data/dagArchitectureTrace.ts';
import { LiveTransport, probeLive } from '../transport/live.ts';
import { ReplayTransport } from '../transport/replay.ts';
import type { StageMode } from './copy.ts';

const replay = new ReplayTransport(DAG_ARCHITECTURE_RECORDING);
const live = new LiveTransport();

export function useStageMode() {
  const [mode, setMode] = useState<StageMode | null>(null);
  const [asking, setAsking] = useState<string | null>(null);

  useEffect(() => {
    let mounted = true;
    void probeLive().then((health) => mounted && health && setMode('live'));
    return () => void (mounted = false);
  }, []);

  const generate = useCallback(async (question: string, signal: AbortSignal): Promise<ApertureDocument> => {
    setAsking(question);
    try {
      return await live.generate(question, signal);
    } finally {
      setAsking(null);
    }
  }, []);

  return { mode, setMode, asking, generate, transport: mode === 'live' ? live : replay };
}

import type { ForkStage } from '../core/forkResearch.ts';
import type { SideBranchFold } from '../core/types.ts';
import { COPY } from './copy.ts';

interface ForkOrbitProps {
  stage: ForkStage | undefined;
  folds: readonly SideBranchFold[] | undefined;
  onPeek: (foldId: string) => void;
}

export function ForkOrbit({ stage, folds, onPeek }: ForkOrbitProps) {
  const latest = folds?.at(-1);
  if (stage) {
    return (
      <span className="fork-orbit is-running" data-control="" role="status">
        <span className="orbit-dot" />
        <span className="orbit-status">{COPY.forkStages[stage]}</span>
      </span>
    );
  }
  if (!latest) return null;
  return (
    <span className="fork-orbit" data-control="">
      <button type="button" className="orbit-dot orbit-receipt" aria-label={COPY.forkReceipt} onClick={() => onPeek(latest.id)} />
    </span>
  );
}

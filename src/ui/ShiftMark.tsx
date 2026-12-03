import type { CSSProperties } from 'react';
import type { InlineRipplePatch } from '../core/types.ts';
import { COPY } from './copy.ts';

interface ShiftMarkProps {
  patch: InlineRipplePatch;
  rippleStyle: CSSProperties;
  onResolve: (patchId: string, decision: 'accepted' | 'rejected') => void;
}

export function ShiftMark({ patch, rippleStyle, onResolve }: ShiftMarkProps) {
  return (
    <span className="shift-mark" style={rippleStyle} data-control="" data-ripple-review="">
      <button type="button" className="shift-dot" aria-label={COPY.shiftPeek} />
      <span className="shift-peek" role="group" aria-label={COPY.rippleReview}>
        <span className="shift-reason">{patch.reason}</span>
        <span className="shift-was">
          <span className="shift-was-label">{COPY.was}</span> {patch.before}
        </span>
        <span className="shift-actions">
          <button type="button" className="quiet-button" onClick={() => onResolve(patch.id, 'rejected')}>
            {COPY.revert}
          </button>
          <button type="button" className="quiet-button" onClick={() => onResolve(patch.id, 'accepted')}>
            {COPY.keep}
          </button>
        </span>
      </span>
    </span>
  );
}

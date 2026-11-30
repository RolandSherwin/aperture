import type { CSSProperties, PointerEvent } from 'react';
import { COPY } from './copy.ts';

interface MicroBarProps {
  rect: DOMRect;
  canCondense: boolean;
  onExpand: () => void;
  onCondense: () => void;
  onSteer: () => void;
}

const HALF_WIDTH = 124;
const EDGE = 12;
const BELOW_WHEN_TOP_UNDER = 64;

const keepSelection = (event: PointerEvent) => event.preventDefault();

export function MicroBar({ rect, canCondense, onExpand, onCondense, onSteer }: MicroBarProps) {
  const center = rect.left + rect.width / 2;
  const left = Math.min(window.innerWidth - HALF_WIDTH - EDGE, Math.max(HALF_WIDTH + EDGE, center));
  const below = rect.top < BELOW_WHEN_TOP_UNDER;
  const style = {
    left,
    top: below ? rect.bottom : rect.top,
    '--bar-origin-x': `calc(50% + ${center - left}px)`,
  } as CSSProperties;

  return (
    <div
      className={below ? 'micro-bar is-below' : 'micro-bar'}
      style={style}
      role="toolbar"
      aria-label={COPY.selectionTools}
      data-control=""
      onPointerDown={keepSelection}
    >
      <div className="micro-bar-glass">
        <button type="button" className="bar-button" onClick={onExpand}>
          {COPY.expand}
        </button>
        <button type="button" className="bar-button" onClick={onCondense} disabled={!canCondense}>
          {COPY.condense}
        </button>
        <button type="button" className="bar-button" onClick={onSteer}>
          {COPY.steer}
        </button>
      </div>
    </div>
  );
}

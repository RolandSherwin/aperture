import type { PointerEvent } from 'react';
import { COPY } from './copy.ts';

interface DialTriggerProps {
  rect: DOMRect;
  onSummon: () => void;
  onHold: () => void;
  onRelease: () => void;
}

const SIZE = 22;
const GAP = 6;
const EDGE = 4;

const keepSelection = (event: PointerEvent) => event.preventDefault();

export function DialTrigger({ rect, onSummon, onHold, onRelease }: DialTriggerProps) {
  const left = Math.min(window.innerWidth - SIZE - EDGE, rect.right + GAP);
  const top = rect.top + rect.height / 2 - SIZE / 2;
  return (
    <button
      type="button"
      className="dial-trigger"
      style={{ left, top, width: SIZE, height: SIZE }}
      aria-label={COPY.summonDial}
      title={COPY.summonDial}
      data-control=""
      onPointerDown={keepSelection}
      onPointerEnter={onHold}
      onPointerLeave={onRelease}
      onClick={onSummon}
    />
  );
}

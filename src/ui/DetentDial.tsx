import { useRef, useState, type CSSProperties, type KeyboardEvent, type PointerEvent } from 'react';
import { playDetentTick } from './detentTick.ts';

export interface DialProps {
  label: string;
  stops: readonly string[];
  committed: number;
  onPreview: (stop: number | null) => void;
  onCommit: (stop: number) => void;
}

const STEP_KEYS: Record<string, (stop: number, last: number) => number> = {
  ArrowLeft: (stop) => stop - 1,
  ArrowDown: (stop) => stop - 1,
  ArrowRight: (stop) => stop + 1,
  ArrowUp: (stop) => stop + 1,
  Home: () => 0,
  End: (_, last) => last,
};

function steppedStop(key: string, stop: number, last: number): number | null {
  const toward = STEP_KEYS[key];
  return toward ? Math.min(last, Math.max(0, toward(stop, last))) : null;
}

const SWEEP_DEG = 270;
const DRAG_PX = 140;

interface Grip {
  x: number;
  y: number;
  from: number;
}

export function DetentDial({ label, stops, committed, onPreview, onCommit }: DialProps) {
  const last = stops.length - 1;
  const grip = useRef<Grip | null>(null);
  const [turn, setTurn] = useState<number | null>(null);
  const fraction = turn ?? committed / last;
  const shown = Math.round(fraction * last);

  const begin = (event: PointerEvent<HTMLSpanElement>) => {
    event.preventDefault();
    event.currentTarget.setPointerCapture(event.pointerId);
    grip.current = { x: event.clientX, y: event.clientY, from: committed / last };
    setTurn(committed / last);
    onPreview(committed);
  };

  const drag = (event: PointerEvent<HTMLSpanElement>) => {
    const held = grip.current;
    if (!held) return;
    const next = Math.min(1, Math.max(0, held.from + (event.clientX - held.x - (event.clientY - held.y)) / DRAG_PX));
    const stop = Math.round(next * last);
    if (stop !== Math.round((turn ?? held.from) * last)) {
      playDetentTick();
      onPreview(stop);
    }
    setTurn(next);
  };

  const release = () => {
    if (!grip.current) return;
    grip.current = null;
    setTurn(null);
    onPreview(null);
    if (shown !== committed) onCommit(shown);
  };

  const step = (event: KeyboardEvent<HTMLSpanElement>) => {
    const stop = steppedStop(event.key, committed, last);
    if (stop === null) return;
    event.preventDefault();
    if (stop === committed) return;
    playDetentTick();
    onCommit(stop);
  };

  return (
    <span className="detent">
      <span
        className={turn === null ? 'detent-knob' : 'detent-knob is-turning'}
        role="slider"
        tabIndex={0}
        aria-label={label}
        aria-valuemin={0}
        aria-valuemax={last}
        aria-valuenow={committed}
        aria-valuetext={stops[committed]}
        style={{ '--knob-turn': `${(shown / last - 0.5) * SWEEP_DEG}deg` } as CSSProperties}
        onPointerDown={begin}
        onPointerMove={drag}
        onPointerUp={release}
        onPointerCancel={release}
        onKeyDown={step}
      >
        {stops.map((stop, index) => (
          <span
            key={stop}
            className={index === shown ? 'detent-notch is-lit' : 'detent-notch'}
            style={{ '--notch-at': `${(index / last - 0.5) * SWEEP_DEG}deg` } as CSSProperties}
          />
        ))}
        <span className="detent-cap" />
      </span>
      <span className="detent-caption" title={stops[shown]}>
        {stops[shown]}
      </span>
    </span>
  );
}

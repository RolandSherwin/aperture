import { useState, type CSSProperties, type KeyboardEvent, type PointerEvent } from 'react';
import { COPY } from './copy.ts';

export interface DialProps {
  stops: string[];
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

export function steppedStop(key: string, stop: number, last: number): number | null {
  const toward = STEP_KEYS[key];
  return toward ? Math.min(last, Math.max(0, toward(stop, last))) : null;
}

function fractionAt(event: PointerEvent<HTMLSpanElement>): number {
  const box = event.currentTarget.getBoundingClientRect();
  return Math.min(1, Math.max(0, (event.clientX - box.left) / box.width));
}

export function PremiseDial({ stops, committed, onPreview, onCommit }: DialProps) {
  const [scrub, setScrub] = useState<number | null>(null);
  const last = stops.length - 1;
  const nearest = (fraction: number) => Math.round(fraction * last);
  const fraction = scrub ?? committed / last;
  const shown = nearest(fraction);

  const track = (event: PointerEvent<HTMLSpanElement>) => {
    const next = fractionAt(event);
    setScrub(next);
    onPreview(nearest(next));
  };

  const begin = (event: PointerEvent<HTMLSpanElement>) => {
    event.preventDefault();
    event.currentTarget.setPointerCapture(event.pointerId);
    track(event);
  };

  const move = (event: PointerEvent<HTMLSpanElement>) => {
    if (event.currentTarget.hasPointerCapture(event.pointerId)) track(event);
  };

  const release = (event: PointerEvent<HTMLSpanElement>) => {
    if (scrub === null) return;
    const stop = nearest(fractionAt(event));
    setScrub(null);
    onPreview(null);
    if (stop !== committed) onCommit(stop);
  };

  const cancel = () => {
    setScrub(null);
    onPreview(null);
  };

  const step = (event: KeyboardEvent<HTMLSpanElement>) => {
    const stop = steppedStop(event.key, committed, last);
    if (stop === null) return;
    event.preventDefault();
    if (stop !== committed) onCommit(stop);
  };

  return (
    <span className="dial">
      <span
        className={scrub === null ? 'dial-track' : 'dial-track is-scrubbing'}
        onPointerDown={begin}
        onPointerMove={move}
        onPointerUp={release}
        onPointerCancel={cancel}
      >
        <span className="dial-rule" />
        {stops.map((stop, index) => (
          <span key={stop} className="dial-tick" style={{ left: `${(index / last) * 100}%` }} />
        ))}
        <span className="dial-carriage" style={{ '--dial-at': fraction } as CSSProperties}>
          <span
            className="dial-thumb"
            role="slider"
            tabIndex={0}
            aria-label={COPY.dialLabel}
            aria-valuemin={0}
            aria-valuemax={last}
            aria-valuenow={committed}
            aria-valuetext={stops[committed]}
            onKeyDown={step}
          />
        </span>
      </span>
      <span className="dial-caption" title={stops[shown]}>
        {stops[shown]}
      </span>
    </span>
  );
}

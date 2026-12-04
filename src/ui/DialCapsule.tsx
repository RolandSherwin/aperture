import { useEffect, useRef, useState, type KeyboardEvent as ReactKeyboardEvent } from 'react';
import type { SpanNode } from '../core/types.ts';
import { COPY, type DialMode } from './copy.ts';
import { DetentDial } from './DetentDial.tsx';
import type { ZoomDirection } from './zoom.ts';

interface DialCapsuleProps {
  span: SpanNode;
  mode: DialMode;
  committed: number;
  onMode: (mode: DialMode) => void;
  onPreview: (stop: number | null) => void;
  onZoom: (direction: ZoomDirection) => void;
  onSteer: (stop: number) => void;
  onDirect: (text: string) => void;
  onClose: () => void;
}

const RIPPLE_REVIEW = '[data-ripple-review]';
const ZOOM_REST = 1;
const still = () => {};

function dialModes(span: SpanNode): DialMode[] {
  return span.alternatives.length > 0 ? ['zoom', 'steer', 'direct'] : ['zoom', 'direct'];
}

export function DialCapsule({ span, mode, committed, onMode, onPreview, onZoom, onSteer, onDirect, onClose }: DialCapsuleProps) {
  const premise = span.alternatives.length > 0;
  const [direction, setDirection] = useState('');
  const capsule = useRef<HTMLSpanElement>(null);

  useEffect(() => {
    capsule.current?.querySelector<HTMLElement>('input, [role="slider"]')?.focus({ preventScroll: true });
  }, [mode]);

  useEffect(() => {
    const dismiss = (event: PointerEvent) => {
      const target = event.target;
      if (!(target instanceof Node) || capsule.current?.contains(target)) return;
      if (target instanceof Element && target.closest(RIPPLE_REVIEW)) return;
      onClose();
    };
    const escape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose();
    };
    document.addEventListener('pointerdown', dismiss);
    document.addEventListener('keydown', escape);
    return () => {
      document.removeEventListener('pointerdown', dismiss);
      document.removeEventListener('keydown', escape);
    };
  }, [onClose]);

  const submit = (event: ReactKeyboardEvent<HTMLInputElement>) => {
    if (event.key !== 'Enter' || direction.trim().length === 0) return;
    event.preventDefault();
    onDirect(direction.trim());
    setDirection('');
  };

  const instrument = {
    zoom: (
      <DetentDial
        label={COPY.zoomLabel}
        stops={COPY.zoomStops}
        committed={ZOOM_REST}
        onPreview={still}
        onCommit={(stop) => onZoom(stop > ZOOM_REST ? 'expand' : 'condense')}
      />
    ),
    steer: (
      <DetentDial
        label={COPY.steerLabel}
        stops={[COPY.asWritten, ...span.alternatives.map((a) => a.label)]}
        committed={committed}
        onPreview={onPreview}
        onCommit={onSteer}
      />
    ),
    direct: (
      <input
        className="objection-input"
        value={direction}
        placeholder={premise ? COPY.objectionPlaceholder : COPY.directionPlaceholder}
        aria-label={premise ? COPY.objectionLabel : COPY.directionLabel}
        enterKeyHint="send"
        onChange={(event) => setDirection(event.target.value)}
        onKeyDown={submit}
      />
    ),
  } satisfies Record<DialMode, unknown>;

  return (
    <span ref={capsule} className="steer" data-control="">
      {instrument[mode]}
      <span className="dial-modes" role="group" aria-label={COPY.modeGroup}>
        {dialModes(span).map((option) => (
          <button
            key={option}
            type="button"
            className="quiet-button"
            aria-pressed={option === mode}
            onClick={() => onMode(option)}
          >
            {COPY.modes[option]}
          </button>
        ))}
      </span>
    </span>
  );
}

import { useEffect, useRef, useState, type ComponentType, type KeyboardEvent as ReactKeyboardEvent } from 'react';
import type { SpanNode } from '../core/types.ts';
import { COPY } from './copy.ts';
import { PremiseDial, type DialProps } from './PremiseDial.tsx';

interface SteerCapsuleProps {
  span: SpanNode;
  committed: number;
  dial?: ComponentType<DialProps>;
  onPreview: (stop: number | null) => void;
  onDial: (stop: number) => void;
  onObject: (text: string) => void;
  onClose: () => void;
}

type SteerMode = 'dial' | 'object';

const RIPPLE_REVIEW = '[data-ripple-review]';

export function SteerCapsule({ span, committed, dial: Dial = PremiseDial, onPreview, onDial, onObject, onClose }: SteerCapsuleProps) {
  const hasDial = span.alternatives.length > 0;
  const [mode, setMode] = useState<SteerMode>(hasDial ? 'dial' : 'object');
  const [objection, setObjection] = useState('');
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
    if (event.key !== 'Enter' || objection.trim().length === 0) return;
    event.preventDefault();
    onObject(objection.trim());
    setObjection('');
  };

  return (
    <span ref={capsule} className="steer" data-control="">
      {mode === 'dial' ? (
        <Dial
          stops={[COPY.asWritten, ...span.alternatives.map((a) => a.label)]}
          committed={committed}
          onPreview={onPreview}
          onCommit={onDial}
        />
      ) : (
        <input
          className="objection-input"
          value={objection}
          placeholder={COPY.objectionPlaceholder}
          aria-label={COPY.objectionLabel}
          enterKeyHint="send"
          onChange={(event) => setObjection(event.target.value)}
          onKeyDown={submit}
        />
      )}
      {hasDial && (
        <button type="button" className="quiet-button" onClick={() => setMode(mode === 'dial' ? 'object' : 'dial')}>
          {mode === 'dial' ? COPY.object : COPY.dial}
        </button>
      )}
    </span>
  );
}

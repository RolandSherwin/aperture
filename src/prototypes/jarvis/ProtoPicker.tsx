import { useLayoutEffect, useRef, useState, type CSSProperties } from 'react';
import { PROTOTYPES } from './catalog.ts';
import { PROTO_COPY } from './copy.ts';
import './protoPicker.css';

interface ProtoPickerProps {
  active: number;
  onPick: (variant: number) => void;
  onReplay: () => void;
}

interface Pill {
  left: number;
  width: number;
}

export function ProtoPicker({ active, onPick, onReplay }: ProtoPickerProps) {
  const rail = useRef<HTMLDivElement>(null);
  const [pill, setPill] = useState<Pill | null>(null);
  const [ready, setReady] = useState(false);

  useLayoutEffect(() => {
    const place = () => {
      const button = rail.current?.querySelector<HTMLElement>(`[data-variant="${active}"]`);
      if (button) setPill({ left: button.offsetLeft, width: button.offsetWidth });
    };
    place();
    window.addEventListener('resize', place);
    return () => window.removeEventListener('resize', place);
  }, [active]);

  useLayoutEffect(() => {
    if (!pill || ready) return;
    const frame = requestAnimationFrame(() => setReady(true));
    return () => cancelAnimationFrame(frame);
  }, [pill, ready]);

  const pillStyle = pill ? ({ '--pill-x': `${pill.left}px`, '--pill-w': `${pill.width}px` } as CSSProperties) : undefined;

  return (
    <nav className="proto-picker" aria-label={PROTO_COPY.prototypes} data-ready={ready ? '' : undefined}>
      <div ref={rail} className="proto-rail" style={pillStyle}>
        <span className="proto-pill" aria-hidden />
        {PROTOTYPES.map((prototype, index) => {
          const variant = index + 1;
          return (
            <button
              key={prototype.name}
              type="button"
              className="proto-option"
              data-variant={variant}
              aria-current={variant === active ? 'true' : undefined}
              title={`${variant} · ${prototype.axis}`}
              onClick={() => onPick(variant)}
            >
              <span className="proto-key">{variant}</span>
              <span className="proto-name">{prototype.name}</span>
            </button>
          );
        })}
      </div>
      <button type="button" className="proto-replay" title={PROTO_COPY.replayHint} aria-label={PROTO_COPY.replay} onClick={onReplay}>
        R
      </button>
    </nav>
  );
}

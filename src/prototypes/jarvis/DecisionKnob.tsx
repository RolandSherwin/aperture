import { useRef, useState, type CSSProperties, type KeyboardEvent, type PointerEvent } from 'react';
import { KNOB_OPTIONS, REPLY, type KnobOption } from './reply.ts';
import './decisionKnob.css';

interface DecisionKnobProps {
  option: KnobOption;
  onChange: (option: KnobOption) => void;
}

const STEP_KEYS: Record<string, KnobOption> = {
  ArrowLeft: 'rolling',
  ArrowDown: 'rolling',
  Home: 'rolling',
  ArrowRight: 'blueGreen',
  ArrowUp: 'blueGreen',
  End: 'blueGreen',
};

function positionOf(option: KnobOption): number {
  return KNOB_OPTIONS.indexOf(option);
}

function optionAt(position: number): KnobOption {
  return position < 0.5 ? 'rolling' : 'blueGreen';
}

export function DecisionKnob({ option, onChange }: DecisionKnobProps) {
  const track = useRef<HTMLDivElement>(null);
  const [scrub, setScrub] = useState<number | null>(null);
  const position = scrub ?? positionOf(option);

  const scrubTo = (event: PointerEvent<HTMLDivElement>) => {
    const box = track.current?.getBoundingClientRect();
    if (!box) return;
    const next = Math.min(1, Math.max(0, (event.clientX - box.left) / box.width));
    setScrub(next);
    if (optionAt(next) !== option) onChange(optionAt(next));
  };

  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    const next = STEP_KEYS[event.key];
    if (!next) return;
    event.preventDefault();
    onChange(next);
  };

  return (
    <div className="knob" data-scrubbing={scrub !== null ? '' : undefined}>
      <span className="knob-label">{REPLY.knob.label}</span>
      <div className="knob-body">
        {KNOB_OPTIONS.map((each) => (
          <button
            key={each}
            type="button"
            className="knob-option"
            data-side={each}
            aria-pressed={each === option}
            onClick={() => onChange(each)}
          >
            <span className="knob-name">{REPLY.knob.options[each].name}</span>
            <span className="knob-detail">{REPLY.knob.options[each].detail}</span>
          </button>
        ))}
        <div
          ref={track}
          className="knob-track"
          role="slider"
          tabIndex={0}
          aria-label={REPLY.knob.label}
          aria-valuemin={0}
          aria-valuemax={1}
          aria-valuenow={positionOf(option)}
          aria-valuetext={REPLY.knob.options[option].name}
          style={{ '--knob-at': position } as CSSProperties}
          onKeyDown={onKeyDown}
          onPointerDown={(event) => {
            event.currentTarget.setPointerCapture(event.pointerId);
            scrubTo(event);
          }}
          onPointerMove={(event) => {
            if (scrub !== null) scrubTo(event);
          }}
          onPointerUp={() => setScrub(null)}
          onPointerCancel={() => setScrub(null)}
          onLostPointerCapture={() => setScrub(null)}
        >
          <span className="knob-rail" />
          <span className="knob-thumb" />
        </div>
      </div>
    </div>
  );
}

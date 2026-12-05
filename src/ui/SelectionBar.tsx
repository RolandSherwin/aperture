import { Minus, Plus } from 'lucide-react';
import { useLayoutEffect, useState, type CSSProperties, type RefObject } from 'react';
import type { ZoomDirection } from '../core/zoom.ts';
import { COPY } from './copy.ts';
import type { PlanSelection } from './domSelection.ts';

interface SelectionBarProps {
  selection: PlanSelection;
  containerRef: RefObject<HTMLDivElement | null>;
  onZoom: (direction: ZoomDirection) => void;
  onReconcile: (thought: string) => void;
  onClose: () => void;
}

const GAP_PX = 10;
const EDGE_PX = 12;
const ZOOMS: Record<ZoomDirection, typeof Plus> = { in: Plus, out: Minus };

export function SelectionBar({ selection, containerRef, onZoom, onReconcile, onClose }: SelectionBarProps) {
  const [thought, setThought] = useState('');
  const [place, setPlace] = useState<CSSProperties | null>(null);

  useLayoutEffect(() => {
    const bar = containerRef.current;
    if (!bar) return;
    const { width, height } = bar.getBoundingClientRect();
    const half = width / 2;
    const left = Math.min(Math.max(selection.centre, window.scrollX + half + EDGE_PX), window.scrollX + window.innerWidth - half - EDGE_PX);
    const below = selection.bottom + GAP_PX;
    const fits = below + height < window.scrollY + window.innerHeight - EDGE_PX * 6;
    setPlace({ '--bar-top': `${fits ? below : selection.top - GAP_PX - height}px`, '--bar-left': `${left}px` } as CSSProperties);
  }, [containerRef, selection]);

  return (
    <div
      ref={containerRef}
      className="selection-bar"
      role="group"
      aria-label={COPY.selectionBar}
      style={place ?? { visibility: 'hidden' }}
      onMouseDown={(event) => {
        if (!(event.target instanceof HTMLInputElement)) event.preventDefault();
      }}
    >
      {(['in', 'out'] as const).map((direction) => {
        const Icon = ZOOMS[direction];
        return (
          <button key={direction} type="button" className="bar-button" onClick={() => onZoom(direction)}>
            <Icon size={15} strokeWidth={2} aria-hidden />
            <span>{COPY.zoom[direction]}</span>
          </button>
        );
      })}
      <span className="bar-divider" aria-hidden />
      <form
        className="bar-thought"
        onSubmit={(event) => {
          event.preventDefault();
          const said = thought.trim();
          if (said.length > 0) onReconcile(said);
        }}
      >
        <input
          className="bar-input"
          value={thought}
          placeholder={COPY.thoughtPlaceholder}
          aria-label={COPY.thoughtLabel}
          autoComplete="off"
          enterKeyHint="send"
          onChange={(event) => setThought(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === 'Escape') onClose();
          }}
        />
      </form>
    </div>
  );
}

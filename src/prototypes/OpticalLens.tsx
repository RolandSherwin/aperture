import { useEffect, useRef, type RefObject } from 'react';
import { ApertureStage, type StageView } from '../ui/ApertureStage.tsx';
import './opticalLens.css';

const SENTENCE = '[data-sentence]';
const LENSED = 'lensed';

function useSelectionLens(hostRef: RefObject<HTMLElement | null>): void {
  useEffect(() => {
    let lensed: HTMLElement | null = null;
    const follow = () => {
      const host = hostRef.current;
      const anchor = window.getSelection()?.anchorNode ?? null;
      const element = anchor instanceof Element ? anchor : (anchor?.parentElement ?? null);
      const sentence = host && element && host.contains(element) ? element.closest<HTMLElement>(SENTENCE) : null;
      const focused = window.getSelection()?.isCollapsed === false ? sentence : null;
      if (focused === lensed) return;
      if (lensed) delete lensed.dataset[LENSED];
      if (focused) focused.dataset[LENSED] = '';
      lensed = focused;
    };
    document.addEventListener('selectionchange', follow);
    return () => {
      document.removeEventListener('selectionchange', follow);
      if (lensed) delete lensed.dataset[LENSED];
    };
  }, [hostRef]);
}

function LensAura({ hostRef }: StageView) {
  const aura = useRef<HTMLDivElement>(null);
  useSelectionLens(hostRef);

  useEffect(() => {
    const move = (event: PointerEvent) => {
      aura.current?.style.setProperty('--aura-x', `${event.clientX}px`);
      aura.current?.style.setProperty('--aura-y', `${event.clientY}px`);
    };
    window.addEventListener('pointermove', move, { passive: true });
    return () => window.removeEventListener('pointermove', move);
  }, []);

  return <div ref={aura} className="lens-aura" aria-hidden />;
}

export function OpticalLens() {
  return <ApertureStage variant="optical" decor={(view) => <LensAura {...view} />} />;
}

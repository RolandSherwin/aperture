import { useEffect, useRef } from 'react';

export type PinchDirection = 'expand' | 'condense';

const PINCH_THRESHOLD = 24;
const GESTURE_IDLE_MS = 220;

export function usePinch(onPinch: (direction: PinchDirection, x: number, y: number) => void): void {
  const latest = useRef(onPinch);
  latest.current = onPinch;

  useEffect(() => {
    let travel = 0;
    let fired = false;
    let idle = 0;
    const handleWheel = (event: WheelEvent) => {
      if (!event.ctrlKey) return;
      event.preventDefault();
      window.clearTimeout(idle);
      idle = window.setTimeout(() => {
        travel = 0;
        fired = false;
      }, GESTURE_IDLE_MS);
      if (fired) return;
      travel += event.deltaY;
      if (Math.abs(travel) < PINCH_THRESHOLD) return;
      fired = true;
      latest.current(travel < 0 ? 'expand' : 'condense', event.clientX, event.clientY);
    };
    window.addEventListener('wheel', handleWheel, { passive: false });
    return () => {
      window.removeEventListener('wheel', handleWheel);
      window.clearTimeout(idle);
    };
  }, []);
}

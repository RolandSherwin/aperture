import { useLayoutEffect, useRef, type RefObject } from 'react';

export function useHeightGlide(ref: RefObject<HTMLElement | null>, version: unknown): void {
  const lastHeight = useRef<number | null>(null);

  useLayoutEffect(() => {
    const element = ref.current;
    if (!element) return;
    const height = element.getBoundingClientRect().height;
    const previous = lastHeight.current;
    lastHeight.current = height;
    if (previous === null || previous === height) return;
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const style = getComputedStyle(element);
    element.animate([{ height: `${previous}px` }, { height: `${height}px` }], {
      duration: parseFloat(style.getPropertyValue('--glide-ms')),
      easing: style.getPropertyValue('--ease-out').trim(),
    });
  }, [ref, version]);
}

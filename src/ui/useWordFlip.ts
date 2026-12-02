import { useLayoutEffect, useMemo, useRef, type RefObject } from 'react';
import { alignWords, type KeyedWord, type WordAlignment } from '../core/wordTokens.ts';

type MotionStyle = Partial<Record<'transform' | 'opacity' | 'filter' | 'color' | 'textShadow', string>>;

interface Phase {
  from: MotionStyle;
  to: MotionStyle;
  properties: string[];
  ms: number;
  easing: string;
  step: number;
  cap: number;
}

interface Choreography {
  glide: { ms: number; easing: string; spread: number } | null;
  bloom: Phase;
  ghost: Phase;
}

interface Seen {
  rect: DOMRect;
  struck: boolean;
}

const WORD = '[data-word]';
const KEYED = '[data-word-key]';
const REDUCED_MOTION = '(prefers-reduced-motion: reduce)';
const EASE = 'cubic-bezier(0.22, 1, 0.36, 1)';
const SETTLE_SLACK_MS = 80;
const STILL_PX = 0.5;
const REST: Record<keyof MotionStyle | 'transition', string> = {
  transition: '',
  transform: '',
  opacity: '',
  filter: '',
  color: '',
  textShadow: '',
};

const CHOREOGRAPHY: Record<'full' | 'reduced', Choreography> = {
  full: {
    glide: { ms: 340, easing: EASE, spread: 45 },
    bloom: {
      from: {
        opacity: '0',
        filter: 'blur(4px)',
        transform: 'translate3d(0, 3px, 0) scale(0.96)',
        color: 'var(--amber)',
        textShadow: '0 0 12px var(--bloom-glow)',
      },
      to: { opacity: '1', filter: 'blur(0px)', transform: 'translate3d(0, 0, 0) scale(1)', color: '', textShadow: '' },
      properties: ['transform', 'opacity', 'filter', 'color', 'text-shadow'],
      ms: 260,
      easing: EASE,
      step: 14,
      cap: 180,
    },
    ghost: {
      from: { opacity: '1', filter: 'blur(0px)', transform: 'translate3d(0, 0, 0) scale(1)' },
      to: { opacity: '0', filter: 'blur(4px)', transform: 'translate3d(0, -4px, 0) scale(0.95)' },
      properties: ['transform', 'opacity', 'filter'],
      ms: 200,
      easing: 'ease-out',
      step: 0,
      cap: 0,
    },
  },
  reduced: {
    glide: null,
    bloom: { from: { opacity: '0' }, to: { opacity: '1' }, properties: ['opacity'], ms: 120, easing: 'linear', step: 0, cap: 0 },
    ghost: { from: { opacity: '1' }, to: { opacity: '0' }, properties: ['opacity'], ms: 120, easing: 'linear', step: 0, cap: 0 },
  },
};

function transition(properties: string[], ms: number, easing: string, delay: number): string {
  return properties.map((property) => `${property} ${ms}ms ${easing} ${delay}ms`).join(', ');
}

function settle(element: HTMLElement, after: number, done: () => void): () => void {
  const finish = () => {
    cancel();
    done();
  };
  const onEnd = (event: TransitionEvent) => {
    if (event.target === element) finish();
  };
  const timer = window.setTimeout(finish, after + SETTLE_SLACK_MS);
  const cancel = () => {
    element.removeEventListener('transitionend', onEnd);
    window.clearTimeout(timer);
  };
  element.addEventListener('transitionend', onEnd);
  return cancel;
}

function measure(host: HTMLElement | null): Map<string, Seen> {
  const seen = new Map<string, Seen>();
  host?.querySelectorAll<HTMLElement>(KEYED).forEach((element) => {
    const key = element.dataset.wordKey;
    if (key) seen.set(key, { rect: element.getBoundingClientRect(), struck: element.closest('del') !== null });
  });
  return seen;
}

function centre(rect: DOMRect): { x: number; y: number } {
  return { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 };
}

function editOrigin(alignment: WordAlignment, last: DOMRect[], first: Map<string, Seen>) {
  const entering = alignment.words.findIndex((word) => word.motion === 'entering');
  if (entering >= 0) return centre(last[entering]);
  const exiting = alignment.exiting.map((word) => first.get(word.key)).find((seen) => seen !== undefined);
  return exiting ? centre(exiting.rect) : null;
}

function spawnGhosts(layer: HTMLElement, alignment: WordAlignment, first: Map<string, Seen>, ghost: Phase): void {
  const ground = layer.getBoundingClientRect();
  const ghosts = alignment.exiting.flatMap((word) => {
    const seen = first.get(word.key);
    if (!seen) return [];
    const element = document.createElement('span');
    element.className = seen.struck ? 'ghost is-struck' : 'ghost';
    element.textContent = word.text;
    Object.assign(element.style, { left: `${seen.rect.left - ground.left}px`, top: `${seen.rect.top - ground.top}px` }, ghost.from);
    layer.append(element);
    return [element];
  });
  if (ghosts.length === 0) return;
  void layer.offsetWidth;
  requestAnimationFrame(() =>
    ghosts.forEach((element) => {
      Object.assign(element.style, { transition: transition(ghost.properties, ghost.ms, ghost.easing, 0) }, ghost.to);
      settle(element, ghost.ms, () => element.remove());
    }),
  );
}

function choreograph(host: HTMLElement, layer: HTMLElement, first: Map<string, Seen>, elements: HTMLElement[], alignment: WordAlignment) {
  const motion = window.matchMedia(REDUCED_MOTION).matches ? CHOREOGRAPHY.reduced : CHOREOGRAPHY.full;
  const last = elements.map((element) => element.getBoundingClientRect());
  const origin = editOrigin(alignment, last, first);
  const glides = motion.glide
    ? alignment.words.flatMap((word, index) => {
        const seen = first.get(word.key);
        if (word.motion !== 'staying' || !seen) return [];
        const dx = seen.rect.left - last[index].left;
        const dy = seen.rect.top - last[index].top;
        if (Math.abs(dx) < STILL_PX && Math.abs(dy) < STILL_PX) return [];
        const at = centre(last[index]);
        const distance = origin ? Math.hypot(at.x - origin.x, at.y - origin.y) : 0;
        return [{ element: elements[index], dx, dy, distance }];
      })
    : [];
  const blooms = elements.filter((_, index) => alignment.words[index].motion === 'entering');
  spawnGhosts(layer, alignment, first, motion.ghost);
  if (blooms.length > 0 || alignment.exiting.length > 0) host.dataset.pulse = host.dataset.pulse === 'a' ? 'b' : 'a';

  glides.forEach(({ element, dx, dy }) => {
    Object.assign(element.style, { transition: 'none', transform: `translate3d(${dx}px, ${dy}px, 0)` });
  });
  blooms.forEach((element) => Object.assign(element.style, { transition: 'none' }, motion.bloom.from));
  if (glides.length === 0 && blooms.length === 0) return () => {};
  void host.offsetWidth;

  const farthest = Math.max(1, ...glides.map((glide) => glide.distance));
  const cancels: Array<() => void> = [];
  const frame = requestAnimationFrame(() => {
    const { glide, bloom } = motion;
    if (glide) {
      glides.forEach(({ element, distance }) => {
        const delay = (glide.spread * distance) / farthest;
        Object.assign(element.style, { transition: transition(['transform'], glide.ms, glide.easing, delay), transform: 'translate3d(0, 0, 0)' });
        cancels.push(settle(element, glide.ms + delay, () => Object.assign(element.style, REST)));
      });
    }
    blooms.forEach((element, index) => {
      const delay = Math.min(index * bloom.step, bloom.cap);
      Object.assign(element.style, { transition: transition(bloom.properties, bloom.ms, bloom.easing, delay) }, bloom.to);
      cancels.push(settle(element, bloom.ms + delay, () => Object.assign(element.style, REST)));
    });
  });
  return () => {
    cancelAnimationFrame(frame);
    cancels.forEach((cancel) => cancel());
  };
}

export function useWordFlip(
  hostRef: RefObject<HTMLElement | null>,
  layerRef: RefObject<HTMLElement | null>,
  changes: readonly unknown[],
): void {
  const first = useMemo(() => measure(hostRef.current), changes);
  const keyed = useRef<KeyedWord[] | null>(null);
  const minted = useRef(0);

  useLayoutEffect(() => {
    const host = hostRef.current;
    const layer = layerRef.current;
    if (!host || !layer) return;
    const elements = [...host.querySelectorAll<HTMLElement>(WORD)];
    elements.forEach((element) => Object.assign(element.style, REST));
    const previous = keyed.current;
    const alignment = alignWords(previous ?? [], elements.map((element) => element.textContent ?? ''), minted.current);
    elements.forEach((element, index) => {
      element.dataset.wordKey = alignment.words[index].key;
    });
    keyed.current = alignment.words.map(({ key, text }) => ({ key, text }));
    minted.current = alignment.nextId;
    if (previous === null) return;
    return choreograph(host, layer, first, elements, alignment);
  }, changes);
}

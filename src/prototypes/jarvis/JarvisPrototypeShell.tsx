import { useEffect, useState } from 'react';
import { isTyping } from '../../ui/useParagraphSelection.ts';
import { cycleVariant, PROTOTYPES, variantFrom } from './catalog.ts';
import { ProtoPicker } from './ProtoPicker.tsx';
import './jarvis.css';

const ARROWS: Record<string, number> = { ArrowLeft: -1, ArrowRight: 1 };
const OWNS_KEYS = '[data-control], [role="slider"]';

function ownedElsewhere(event: KeyboardEvent): boolean {
  const target = event.target;
  return (
    event.defaultPrevented ||
    event.metaKey ||
    event.ctrlKey ||
    event.altKey ||
    event.shiftKey ||
    isTyping(target) ||
    (target instanceof Element && target.closest(OWNS_KEYS) !== null)
  );
}

export function JarvisPrototypeShell() {
  const [variant, setVariant] = useState(() => variantFrom(window.location.search));
  const [take, setTake] = useState(0);

  useEffect(() => {
    const url = new URL(window.location.href);
    url.searchParams.set('v', String(variant));
    window.history.replaceState(null, '', url);
  }, [variant]);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (ownedElsewhere(event)) return;
      const digit = Number(event.key);
      if (Number.isInteger(digit) && digit >= 1 && digit <= PROTOTYPES.length) setVariant(digit);
      else if (event.key in ARROWS) setVariant((v) => cycleVariant(v, ARROWS[event.key]));
      else if (event.key.toLowerCase() === 'r') setTake((t) => t + 1);
      else return;
      event.preventDefault();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  const { Component } = PROTOTYPES[variant - 1];
  return (
    <div className="jarvis">
      <Component key={`${variant}:${take}`} />
      <ProtoPicker active={variant} onPick={setVariant} onReplay={() => setTake((t) => t + 1)} />
    </div>
  );
}

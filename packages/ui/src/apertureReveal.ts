import { useState } from "react";

import type { ApertureProjectedEffect } from "@aperture/core";

const REVEAL_CLASS = "animate-aperture-reveal";
const REVEAL_THRESHOLD = 0.25;

interface RevealTracking {
  readonly streaming: ReadonlySet<string>;
  readonly unseen: ReadonlySet<string>;
}

const sameMembers = (left: ReadonlySet<string>, right: ReadonlySet<string>) =>
  left.size === right.size && [...left].every((value) => right.has(value));

export function useApertureUnseenTargets(effects: ReadonlyArray<ApertureProjectedEffect>) {
  const [tracking, setTracking] = useState<RevealTracking>({
    streaming: new Set(),
    unseen: new Set(),
  });
  const streaming = new Set(
    effects.filter((effect) => effect.streaming && !effect.undone).map((effect) => effect.target),
  );
  if (!sameMembers(streaming, tracking.streaming)) {
    const settled = [...tracking.streaming].filter((target) => !streaming.has(target));
    setTracking({ streaming, unseen: new Set([...tracking.unseen, ...settled]) });
  }
  return {
    unseen: tracking.unseen,
    markSeen: (target: string) =>
      setTracking((current) =>
        current.unseen.has(target)
          ? {
              ...current,
              unseen: new Set([...current.unseen].filter((entry) => entry !== target)),
            }
          : current,
      ),
  };
}

export function apertureFirstSightRef(unseen: boolean, onSeen: () => void) {
  return (element: HTMLElement | null) => {
    if (!element || !unseen) return;
    const observer = new IntersectionObserver(
      (entries) => {
        if (!entries.some((entry) => entry.isIntersecting)) return;
        observer.disconnect();
        if (!window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
          const finish = (event: AnimationEvent) => {
            if (event.target !== element) return;
            element.classList.remove(REVEAL_CLASS);
            element.removeEventListener("animationend", finish);
          };
          element.addEventListener("animationend", finish);
          element.classList.add(REVEAL_CLASS);
        }
        onSeen();
      },
      { threshold: REVEAL_THRESHOLD },
    );
    observer.observe(element);
    return () => observer.disconnect();
  };
}

export type ApertureUpdatedCue = {
  readonly direction: "above" | "below";
  readonly index: number;
} | null;

export function resolveApertureUpdatedCue(
  unseenIndices: ReadonlyArray<number>,
  visible: { readonly first: number; readonly last: number } | null,
): ApertureUpdatedCue {
  if (!visible) return null;
  const above = unseenIndices.filter((index) => index < visible.first);
  if (above.length > 0) return { direction: "above", index: Math.max(...above) };
  const below = unseenIndices.filter((index) => index > visible.last);
  if (below.length > 0) return { direction: "below", index: Math.min(...below) };
  return null;
}

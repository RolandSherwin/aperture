import {
  APERTURE_SKIN_IDS,
  APERTURE_RING_CONFIG_KEY,
  type ApertureNoRingWhy,
  type ApertureStorage,
  type ApertureTrailSpot,
  apertureNoRingWhy,
  apertureTrailSpot,
  apertureTrailText,
  endsApertureSelection,
} from "@aperture/core";
import { Component, createContext, type ReactNode, use, useEffect, useState, useSyncExternalStore } from "react";

import { APERTURE_HOST_ATTR } from "./domHost";
import { useGT } from "./i18n";
import { apertureTrail } from "./pageTrail";

export { apertureTrail };

/** The build a page runs, as its host's bundle names it; `dev` when nothing stamped it. */
export const ApertureBuildContext = createContext("dev");
export const useApertureBuild = () => use(ApertureBuildContext);

/** Absent means on: the line that says why no ring opened. */
export const APERTURE_WHY_LINE_KEY = "aperture:why-line:v1";
/** How long after a finished selection the ring is expected; the auto trigger waits 320 ms of it. */
export const APERTURE_WHY_WINDOW_MS = 900;

const readSafely = (storage: ApertureStorage, key: string) => {
  try {
    return storage.get(key);
  } catch {
    return null;
  }
};

export function useApertureWhyLineSetting(storage: ApertureStorage) {
  const on = useSyncExternalStore(storage.subscribe, () => readSafely(storage, APERTURE_WHY_LINE_KEY) !== "off");
  return { on, set: (next: boolean) => storage.set(APERTURE_WHY_LINE_KEY, next ? "on" : "off") };
}

/** Puts text on the clipboard; a window that refuses the clipboard API still copies through a selection. */
export async function copyApertureText(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    const field = document.createElement("textarea");
    field.value = text;
    field.setAttribute("readonly", "");
    field.style.cssText = "position:fixed;opacity:0;pointer-events:none;";
    document.body.append(field);
    field.select();
    try {
      return document.execCommand("copy");
    } catch {
      return false;
    } finally {
      field.remove();
    }
  }
}

export const copyApertureTrail = (build: string) => copyApertureText(apertureTrailText(apertureTrail.events(), build, Date.now()));

function useWhyText() {
  const gt = useGT();
  return (why: ApertureNoRingWhy): string => {
    switch (why.kind) {
      case "ringOff":
        return gt`The ring is off here: this view can't send messages.`;
      case "dropped":
        return why.cause === "short"
          ? gt`Too short to edit. Select a few more letters.`
          : why.cause === "controls"
            ? gt`Buttons and labels in a reply can't be edited. Select the reply's own text.`
            : gt`Only the agent's replies can be edited.`;
      case "closed":
        return {
          blur: gt`The ring closed because the window lost focus.`,
          scrollOut: gt`The ring closed because the selection scrolled out of view.`,
          clickAway: gt`The ring closed on a click elsewhere.`,
          escape: gt`The ring was put away.`,
          gone: gt`The selection was lost before the ring could open.`,
        }[why.cause];
      case "waiting":
        return gt({ context: "{count} is how many times the page moved under the selection" })`The ring kept waiting: the page moved under the selection ${{ count: why.restarts }} times.`;
      case "crash":
        return gt({ context: "{message} is the error, as the code gave it" })`Aperture hit a problem and reset: ${{ message: why.message }}`;
      case "unknown":
        return gt`The ring didn't open, and Aperture couldn't tell why.`;
    }
  };
}

/**
 * One quiet line near the selection when it got no ring, saying why in plain words, with a way to copy
 * what happened. It reads only the trail, so it still speaks when the rest of the overlay has crashed.
 */
export function ApertureWhyLine({ storage }: { storage: ApertureStorage }) {
  const gt = useGT();
  const build = useApertureBuild();
  const whyText = useWhyText();
  const { on } = useApertureWhyLineSetting(storage);
  const [line, setLine] = useState<{ readonly text: string; readonly spot: ApertureTrailSpot | null } | null>(null);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    let check: ReturnType<typeof setTimeout> | undefined;
    const say = () => {
      const events = apertureTrail.events();
      const why = apertureNoRingWhy(events);
      if (!why) return;
      const text = whyText(why);
      apertureTrail.record({ kind: "line", step: "shown", detail: text });
      setCopied(false);
      setLine({ text, spot: apertureTrailSpot(events) });
    };
    const stop = apertureTrail.subscribe((event) => {
      if (event.kind === "line") return;
      if (endsApertureSelection(event) && event.times === 1) {
        setLine(null);
        clearTimeout(check);
        check = setTimeout(say, APERTURE_WHY_WINDOW_MS);
      }
      // A crash says so at once: nothing else of the overlay is left to show for it.
      if (event.kind === "crash") {
        clearTimeout(check);
        say();
      }
    });
    // A press anywhere but on Aperture's own controls puts the line away.
    const press = (event: PointerEvent) => {
      if (!(event.target instanceof Element && event.target.closest(`[${APERTURE_HOST_ATTR}]`))) setLine(null);
    };
    document.addEventListener("pointerdown", press, true);
    return () => {
      stop();
      clearTimeout(check);
      document.removeEventListener("pointerdown", press, true);
    };
  }, []);

  if (!line || !on) return null;
  const skin = lookOf(storage);
  const spot = line.spot ?? { left: 16, top: window.innerHeight - 64 };
  return (
    <div className="aperture-root" data-aperture-look={skin}>
      <div
        role="status"
        data-aperture-why=""
        className="aperture-glass pointer-events-auto fixed z-50 flex max-w-sm items-center gap-2 rounded-full border border-(--aperture-edge) bg-(--aperture-surface) py-1 ps-2.5 pe-1 text-(--aperture-ink-muted) text-xs shadow-aperture-chip"
        style={{
          left: Math.max(12, Math.min(spot.left, window.innerWidth - 12 - 384)),
          top: Math.max(12, Math.min(spot.top + 4, window.innerHeight - 40)),
        }}
      >
        <span data-aperture-why-text="">{line.text}</span>
        <button
          type="button"
          data-aperture-copy-trail=""
          className="cursor-pointer rounded-full border-0 bg-transparent px-2 py-0.5 text-(--aperture-accent) text-xs hover:bg-(--aperture-active)"
          onPointerDown={(event) => event.preventDefault()}
          onClick={() => void copyApertureTrail(build).then(setCopied)}
        >
          {copied ? gt`Copied` : gt`Copy details`}
        </button>
      </div>
    </div>
  );
}

/** The Skin id for the line's look, read without trusting the stored config to parse. */
function lookOf(storage: ApertureStorage): string {
  try {
    const skin: unknown = JSON.parse(readSafely(storage, APERTURE_RING_CONFIG_KEY) ?? "{}")?.skin;
    return typeof skin === "string" && (APERTURE_SKIN_IDS as ReadonlyArray<string>).includes(skin) ? skin : "default";
  } catch {
    return "default";
  }
}

/**
 * Catches a crash anywhere in the overlay: the trail records its message (the line shows it) and the
 * overlay comes back on the reader's next press or key, instead of staying dead for the page's life.
 */
export class ApertureErrorBoundary extends Component<{ children: ReactNode }, { readonly crashed: boolean }> {
  override state = { crashed: false };
  private release: (() => void) | null = null;

  static getDerivedStateFromError() {
    return { crashed: true };
  }

  override componentDidCatch(error: unknown) {
    const message = error instanceof Error ? error.message : String(error);
    apertureTrail.record({ kind: "crash", step: "render", detail: message, why: { kind: "crash", message } });
    const recover = (event: Event) => {
      if (event.target instanceof Element && event.target.closest(`[${APERTURE_HOST_ATTR}]`)) return;
      this.stopListening();
      apertureTrail.record({ kind: "boot", step: "recovered", detail: "overlay started again after a crash" });
      this.setState({ crashed: false });
    };
    this.stopListening();
    document.addEventListener("pointerdown", recover, true);
    document.addEventListener("keydown", recover, true);
    this.release = () => {
      document.removeEventListener("pointerdown", recover, true);
      document.removeEventListener("keydown", recover, true);
    };
  }

  override componentWillUnmount() {
    this.stopListening();
  }

  private stopListening() {
    this.release?.();
    this.release = null;
  }

  override render() {
    return this.state.crashed ? null : this.props.children;
  }
}
